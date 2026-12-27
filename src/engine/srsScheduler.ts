import type { WordInteractionSignal } from "../domain/story";
import type { SrsRating, UserWordProgress, VocabWord } from "../domain/vocab";

const DAY_MS = 24 * 60 * 60 * 1000;

export function createInitialWordProgress(
  wordId: string,
  nowMs = Date.now()
): UserWordProgress {
  return {
    wordId,
    status: "new",
    stability: 0.4,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    dueAt: nowMs,
    manualOverride: null
  };
}

/**
 * Deterministically converts implicit RPG story interactions into an FSRS rating (1..4)
 * without interrupting narrative immersion.
 */
export function deriveRatingFromSignal(signal: WordInteractionSignal): SrsRating {
  const hasTrap = signal.choiceResults.includes("trap");
  if (hasTrap) {
    return 1; // Again
  }

  const hasOptimal = signal.choiceResults.includes("optimal");
  const hasAcceptable = signal.choiceResults.includes("acceptable");

  if (signal.maxHintStageUsed === 2) {
    return 2; // Hard (needed Chinese reveal)
  }

  if (hasOptimal) {
    return signal.maxHintStageUsed === 0 ? 4 : 3;
  }

  if (hasAcceptable) {
    return 3;
  }

  // Encountered only in narration beats (no direct choice test on this word)
  return signal.maxHintStageUsed === 0 ? 3 : 3;
}

/**
 * Lightweight FSRS-inspired stability/difficulty scheduler.
 */
export function scheduleNextReview(
  current: UserWordProgress,
  rating: SrsRating,
  nowMs = Date.now(),
  episodeId?: string
): UserWordProgress {
  const prevDifficulty = current.difficulty;
  const prevStability = Math.max(0.25, current.stability);

  let nextDifficulty = prevDifficulty;
  let nextStability = prevStability;
  let nextReps = current.reps;
  let nextLapses = current.lapses;
  let nextStatus = current.status;
  let intervalDays = 1;

  if (rating === 1) {
    // Again: reset short-term memory interval, raise difficulty
    nextLapses += 1;
    nextDifficulty = clamp(prevDifficulty + 0.85, 1, 10);
    nextStability = Math.max(0.25, prevStability * 0.4);
    nextStatus = "learning";
    intervalDays = 0.25; // 6 hours
  } else {
    nextReps += 1;
    const difficultyDelta = rating === 2 ? 0.35 : rating === 3 ? -0.15 : -0.55;
    nextDifficulty = clamp(prevDifficulty + difficultyDelta, 1, 10);

    const growthBase = rating === 2 ? 1.35 : rating === 3 ? 2.15 : 3.0;
    const difficultyFactor = (11 - nextDifficulty) / 6;
    if (current.reps === 0) {
      nextStability = rating === 2 ? 0.8 : rating === 3 ? 2.0 : 4.5;
    } else {
      nextStability = Math.min(365, prevStability * growthBase * Math.max(0.75, difficultyFactor));
    }

    intervalDays = Math.max(0.5, nextStability);
    if (nextStability >= 14 && nextReps >= 3) {
      nextStatus = "mastered";
    } else if (nextReps >= 1 && rating >= 3) {
      nextStatus = "review";
    } else {
      nextStatus = "learning";
    }
  }

  return {
    ...current,
    status: nextStatus,
    stability: Number(nextStability.toFixed(2)),
    difficulty: Number(nextDifficulty.toFixed(2)),
    reps: nextReps,
    lapses: nextLapses,
    dueAt: Math.round(nowMs + intervalDays * DAY_MS),
    lastReviewedAt: nowMs,
    lastEpisodeId: episodeId ?? current.lastEpisodeId,
    manualOverride: null
  };
}

/**
 * Manual quick override from Loot Card or Glossary:
 * - "slashed" (斩词): mark mastered immediately with 180-day stability.
 * - "hard" (标难): mark learning & due immediately for Boss Review and future AI episodes.
 */
export function applyManualOverride(
  current: UserWordProgress,
  override: "slashed" | "hard",
  nowMs = Date.now()
): UserWordProgress {
  if (override === "slashed") {
    return {
      ...current,
      status: "mastered",
      stability: 180,
      difficulty: Math.max(1, current.difficulty - 1.5),
      reps: Math.max(3, current.reps + 1),
      dueAt: nowMs + 180 * DAY_MS,
      lastReviewedAt: nowMs,
      manualOverride: "slashed"
    };
  }
  return {
    ...current,
    status: "learning",
    stability: 0.3,
    difficulty: Math.min(10, Math.max(7, current.difficulty + 1)),
    lapses: current.lapses + 1,
    dueAt: nowMs,
    lastReviewedAt: nowMs,
    manualOverride: "hard"
  };
}

/**
 * Pick due review words + fresh chapter words for the next AI-generated episode.
 */
export function pickWordsForEpisode(params: {
  chapterWords: VocabWord[];
  allWords: VocabWord[];
  progressMap: Record<string, UserWordProgress>;
  newWordCount: number;
  maxReviewCount: number;
  nowMs?: number;
}): { newWords: VocabWord[]; reviewWords: VocabWord[] } {
  const nowMs = params.nowMs ?? Date.now();

  const dueCandidates = params.allWords
    .filter((w) => {
      const p = params.progressMap[w.id];
      if (!p || p.status === "new") return false;
      return p.dueAt <= nowMs || p.manualOverride === "hard" || p.status === "learning";
    })
    .sort((a, b) => {
      const pa = params.progressMap[a.id];
      const pb = params.progressMap[b.id];
      const hardScoreA = pa.manualOverride === "hard" ? -1 : 0;
      const hardScoreB = pb.manualOverride === "hard" ? -1 : 0;
      if (hardScoreA !== hardScoreB) return hardScoreA - hardScoreB;
      return pa.dueAt - pb.dueAt;
    });

  const reviewWords = dueCandidates.slice(0, params.maxReviewCount);
  const reviewSet = new Set(reviewWords.map((w) => w.id));

  const unseenInChapter = params.chapterWords.filter((w) => {
    const p = params.progressMap[w.id];
    return (!p || p.status === "new") && !reviewSet.has(w.id);
  });

  const fallbackInChapter = params.chapterWords.filter(
    (w) => !unseenInChapter.some((u) => u.id === w.id) && !reviewSet.has(w.id)
  );

  const newWords = [...unseenInChapter, ...fallbackInChapter].slice(0, params.newWordCount);

  return { newWords, reviewWords };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
