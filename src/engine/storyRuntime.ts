import type {
  ChoiceOption,
  EpisodeLootReport,
  EpisodeLootWordItem,
  EpisodeScript,
  EpisodeSessionSnapshot,
  ReadingMode,
  StoryNode,
  WordInteractionSignal
} from "../domain/story";
import type { UserWordProgress } from "../domain/vocab";
import {
  createInitialWordProgress,
  deriveRatingFromSignal,
  scheduleNextReview
} from "./srsScheduler";

/**
 * Pure TypeScript story state machine for mobile chat-bubble micro-fiction & RPG choices.
 * Zero React/DOM dependencies for deterministic unit testing.
 */
export class StoryRuntimeEngine {
  private script: EpisodeScript | null = null;
  private snapshot: EpisodeSessionSnapshot | null = null;
  private feedCounter = 0;

  startEpisode(script: EpisodeScript, readingMode: ReadingMode): EpisodeSessionSnapshot {
    const entryNode = script.nodes[script.entryNodeId];
    if (!entryNode) {
      throw new Error(`Invalid episode entryNodeId: ${script.entryNodeId}`);
    }

    this.script = script;
    this.feedCounter = 0;

    const allTrackedWords = Array.from(
      new Set([...script.targetWordIds, ...script.reviewWordIds])
    );
    const signals: Record<string, WordInteractionSignal> = {};
    for (const wordId of allTrackedWords) {
      signals[wordId] = {
        wordId,
        maxHintStageUsed: 0,
        audioPlayed: false,
        choiceResults: []
      };
    }

    const totalChoiceCount = Object.values(script.nodes).filter(
      (n) => n.type === "choice"
    ).length;

    const baseSnapshot: EpisodeSessionSnapshot = {
      episodeId: script.id,
      readingMode,
      currentNodeId: entryNode.id,
      visibleBeatIndex: 0,
      activeSceneKey: undefined,
      activeMood: "neutral",
      flags: { ...(script.initialFlags ?? {}) },
      historyTrail: [entryNode.id],
      feed: [],
      signals,
      status: "playing",
      completedChoiceCount: 0,
      totalChoiceCount
    };

    this.snapshot = baseSnapshot;
    this.enterNode(entryNode);
    return this.getSnapshot();
  }

  getSnapshot(): EpisodeSessionSnapshot {
    if (!this.snapshot) {
      throw new Error("No active episode session.");
    }
    return {
      ...this.snapshot,
      flags: { ...this.snapshot.flags },
      historyTrail: [...this.snapshot.historyTrail],
      feed: [...this.snapshot.feed],
      signals: Object.fromEntries(
        Object.entries(this.snapshot.signals).map(([k, v]) => [
          k,
          { ...v, choiceResults: [...v.choiceResults] }
        ])
      )
    };
  }

  setReadingMode(mode: ReadingMode): EpisodeSessionSnapshot {
    if (!this.snapshot) throw new Error("No active episode session.");
    this.snapshot.readingMode = mode;
    return this.getSnapshot();
  }

  getCurrentNode(): StoryNode {
    if (!this.script || !this.snapshot) {
      throw new Error("No active episode session.");
    }
    return this.script.nodes[this.snapshot.currentNodeId];
  }

  advanceBeat(): EpisodeSessionSnapshot {
    if (!this.script || !this.snapshot) {
      throw new Error("No active episode session.");
    }
    if (this.snapshot.status !== "playing") {
      return this.getSnapshot();
    }

    const currentNode = this.script.nodes[this.snapshot.currentNodeId];
    if (currentNode.type !== "narration") {
      return this.getSnapshot();
    }

    const nextIndex = this.snapshot.visibleBeatIndex + 1;
    if (nextIndex < currentNode.beats.length) {
      this.snapshot.visibleBeatIndex = nextIndex;
      const beat = currentNode.beats[nextIndex];
      if (beat.sceneKey) this.snapshot.activeSceneKey = beat.sceneKey;
      if (beat.mood) this.snapshot.activeMood = beat.mood;
      this.snapshot.feed.push({
        key: `feed_${++this.feedCounter}`,
        kind: "beat",
        speaker: beat.speaker,
        text: beat.text,
        mood: beat.mood
      });
      return this.getSnapshot();
    }

    const nextNode = this.script.nodes[currentNode.nextNodeId];
    if (!nextNode) {
      this.snapshot.status = "completed";
      return this.getSnapshot();
    }

    this.enterNode(nextNode);
    return this.getSnapshot();
  }

  recordWordInspect(wordId: string, stage: 1 | 2, audioPlayed: boolean): EpisodeSessionSnapshot {
    if (!this.snapshot) throw new Error("No active episode session.");
    const existing = this.snapshot.signals[wordId] ?? {
      wordId,
      maxHintStageUsed: 0,
      audioPlayed: false,
      choiceResults: []
    };
    existing.maxHintStageUsed = Math.max(existing.maxHintStageUsed, stage) as 0 | 1 | 2;
    if (audioPlayed) existing.audioPlayed = true;
    this.snapshot.signals[wordId] = existing;
    return this.getSnapshot();
  }

  submitChoice(optionId: string): {
    snapshot: EpisodeSessionSnapshot;
    selectedOption: ChoiceOption;
  } {
    if (!this.script || !this.snapshot) {
      throw new Error("No active episode session.");
    }
    const currentNode = this.script.nodes[this.snapshot.currentNodeId];
    if (currentNode.type !== "choice" || this.snapshot.status !== "awaiting_choice") {
      throw new Error("Session is not currently awaiting a choice.");
    }

    const option = currentNode.options.find((o) => o.id === optionId);
    if (!option) {
      throw new Error(`Unknown optionId: ${optionId}`);
    }

    // Record implicit choice performance for SRS
    if (option.linkedWordId) {
      const sig = this.snapshot.signals[option.linkedWordId] ?? {
        wordId: option.linkedWordId,
        maxHintStageUsed: 0,
        audioPlayed: false,
        choiceResults: []
      };
      sig.choiceResults.push(option.outcome);
      this.snapshot.signals[option.linkedWordId] = sig;
    }

    // Apply lightweight state effects
    if (option.stateEffects) {
      for (const [k, v] of Object.entries(option.stateEffects)) {
        if (typeof v === "number" && typeof this.snapshot.flags[k] === "number") {
          this.snapshot.flags[k] = (this.snapshot.flags[k] as number) + v;
        } else {
          this.snapshot.flags[k] = v;
        }
      }
    }

    this.snapshot.completedChoiceCount += 1;
    this.snapshot.lastChoiceOption = option;

    // Push player choice & immediate feedback into chat feed
    this.snapshot.feed.push({
      key: `feed_${++this.feedCounter}`,
      kind: "choice_answer",
      speaker: { name: "你", role: "player" },
      text: option.label,
      outcome: option.outcome,
      linkedWordId: option.linkedWordId
    });
    this.snapshot.feed.push({
      key: `feed_${++this.feedCounter}`,
      kind: "feedback",
      speaker: { name: "战局解析", role: "system" },
      text: option.feedback,
      outcome: option.outcome,
      linkedWordId: option.linkedWordId
    });

    this.snapshot.status = "showing_feedback";
    return {
      snapshot: this.getSnapshot(),
      selectedOption: option
    };
  }

  continueAfterFeedback(): EpisodeSessionSnapshot {
    if (!this.script || !this.snapshot) {
      throw new Error("No active episode session.");
    }
    if (this.snapshot.status !== "showing_feedback" || !this.snapshot.lastChoiceOption) {
      return this.getSnapshot();
    }

    const nextNode = this.script.nodes[this.snapshot.lastChoiceOption.nextNodeId];
    this.snapshot.lastChoiceOption = undefined;

    if (!nextNode) {
      this.snapshot.status = "completed";
      return this.getSnapshot();
    }

    this.enterNode(nextNode);
    return this.getSnapshot();
  }

  finalizeSession(
    existingProgressMap: Record<string, UserWordProgress>,
    nowMs = Date.now()
  ): {
    report: EpisodeLootReport;
    updatedProgress: UserWordProgress[];
  } {
    if (!this.script || !this.snapshot) {
      throw new Error("No active episode session.");
    }

    const currentNode = this.script.nodes[this.snapshot.currentNodeId];
    const endingTitle =
      currentNode.type === "ending" ? currentNode.endingTitle : `${this.script.title} · 章节通关`;
    const epilogue =
      currentNode.type === "ending"
        ? currentNode.epilogue
        : {
            bilingualMixed: "你完成了这一幕的核心词群探索。",
            englishFull: "You completed this episode's vocabulary adventure."
          };

    const wordsEncountered: EpisodeLootWordItem[] = [];
    const updatedProgress: UserWordProgress[] = [];
    let newlyUnlockedCount = 0;

    let totalChoiceAttempts = 0;
    let positiveChoiceAttempts = 0;
    let optimalChoiceAttempts = 0;

    for (const signal of Object.values(this.snapshot.signals)) {
      const rating = deriveRatingFromSignal(signal);
      const existing = existingProgressMap[signal.wordId];
      if (!existing || existing.status === "new") {
        newlyUnlockedCount += 1;
      }
      const nextProg = scheduleNextReview(
        existing ?? createInitialWordProgress(signal.wordId, nowMs),
        rating,
        nowMs,
        this.script.id
      );
      updatedProgress.push(nextProg);

      for (const r of signal.choiceResults) {
        totalChoiceAttempts += 1;
        if (r === "optimal") {
          positiveChoiceAttempts += 1;
          optimalChoiceAttempts += 1;
        } else if (r === "acceptable") {
          positiveChoiceAttempts += 1;
        }
      }

      wordsEncountered.push({
        wordId: signal.wordId,
        derivedRating: rating,
        weakSpot: rating <= 2,
        maxHintStageUsed: signal.maxHintStageUsed,
        choiceResults: [...signal.choiceResults]
      });
    }

    const accuracyPercent =
      totalChoiceAttempts > 0
        ? Math.round((positiveChoiceAttempts / totalChoiceAttempts) * 100)
        : 100;

    const endingRank: "S" | "A" | "B" =
      currentNode.type === "ending" && totalChoiceAttempts === 0
        ? currentNode.endingRank
        : optimalChoiceAttempts === totalChoiceAttempts && totalChoiceAttempts > 0
          ? "S"
          : accuracyPercent >= 60
            ? "A"
            : "B";

    const xpEarned =
      40 +
      wordsEncountered.length * 12 +
      optimalChoiceAttempts * 20 +
      (endingRank === "S" ? 30 : endingRank === "A" ? 15 : 5);

    return {
      report: {
        episodeId: this.script.id,
        chapterId: this.script.chapterId,
        endingTitle,
        endingRank,
        epilogue,
        xpEarned,
        accuracyPercent,
        wordsEncountered,
        newlyUnlockedCount
      },
      updatedProgress
    };
  }

  private enterNode(node: StoryNode): void {
    if (!this.snapshot) return;

    this.snapshot.currentNodeId = node.id;
    this.snapshot.historyTrail.push(node.id);
    this.snapshot.visibleBeatIndex = 0;

    if (node.type === "narration") {
      this.snapshot.status = "playing";
      const firstBeat = node.beats[0];
      if (firstBeat) {
        if (firstBeat.sceneKey) this.snapshot.activeSceneKey = firstBeat.sceneKey;
        if (firstBeat.mood) this.snapshot.activeMood = firstBeat.mood;
        this.snapshot.feed.push({
          key: `feed_${++this.feedCounter}`,
          kind: "beat",
          speaker: firstBeat.speaker,
          text: firstBeat.text,
          mood: firstBeat.mood
        });
      }
    } else if (node.type === "choice") {
      this.snapshot.status = "awaiting_choice";
      if (node.sceneKey) this.snapshot.activeSceneKey = node.sceneKey;
      if (node.mood) this.snapshot.activeMood = node.mood;
      this.snapshot.feed.push({
        key: `feed_${++this.feedCounter}`,
        kind: "beat",
        speaker: { name: "关键抉择", role: "system" },
        text: node.prompt,
        mood: node.mood ?? "tense"
      });
    } else if (node.type === "ending") {
      this.snapshot.status = "completed";
      if (node.sceneKey) this.snapshot.activeSceneKey = node.sceneKey;
      this.snapshot.activeMood = node.mood ?? "relief";
      this.snapshot.feed.push({
        key: `feed_${++this.feedCounter}`,
        kind: "beat",
        speaker: { name: node.endingTitle, role: "narrator" },
        text: node.epilogue,
        mood: node.mood ?? "relief"
      });
    }
  }
}
