import type { SrsRating, StoryGenre } from "./vocab";

export type ReadingMode = "bilingual_mixed" | "english_full";

export type StoryMood = "neutral" | "tense" | "clue" | "relief";

export interface ScriptText {
  /** Chinese narrative frame + {{v:wordId|surface}} English target words */
  bilingualMixed: string;
  /** Full idiomatic English micro-fiction with {{v:wordId|surface}} anchors */
  englishFull: string;
  /** Optional full Chinese translation revealed on explicit sentence help */
  zhTranslation?: string;
}

export interface SpeakerMeta {
  name: string;
  role: "narrator" | "npc" | "player" | "system";
  avatarKey?: string;
}

export interface StoryBeat {
  id: string;
  speaker?: SpeakerMeta;
  text: ScriptText;
  sceneKey?: string;
  mood?: StoryMood;
}

export interface NarrationNode {
  id: string;
  type: "narration";
  beats: StoryBeat[];
  nextNodeId: string;
}

export type ChoiceOutcome = "optimal" | "acceptable" | "trap";

export interface ChoiceOption {
  id: string;
  linkedWordId: string;
  /** Displayed on the anti-spoiler choice card (word / short action, never Chinese answer or XP hint) */
  label: ScriptText;
  outcome: ChoiceOutcome;
  feedback: ScriptText;
  stateEffects?: Record<string, number | boolean | string>;
  nextNodeId: string;
}

export interface ChoiceNode {
  id: string;
  type: "choice";
  challengeKind: "decision" | "synonym_puzzle" | "context_cloze";
  prompt: ScriptText;
  /** Plain-English cue to paraphrase into an IELTS target word */
  synonymTargetCue?: string;
  sceneKey?: string;
  mood?: StoryMood;
  options: ChoiceOption[];
}

export interface EndingNode {
  id: string;
  type: "ending";
  endingTitle: string;
  endingRank: "S" | "A" | "B";
  sceneKey?: string;
  mood?: StoryMood;
  epilogue: ScriptText;
}

export type StoryNode = NarrationNode | ChoiceNode | EndingNode;

export interface EpisodeScript {
  schemaVersion: "1.0";
  id: string;
  chapterId: string;
  source: "builtin" | "ai" | "imported";
  genre: StoryGenre;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  targetWordIds: string[];
  reviewWordIds: string[];
  initialFlags?: Record<string, number | boolean | string>;
  entryNodeId: string;
  nodes: Record<string, StoryNode>;
}

export interface WordInteractionSignal {
  wordId: string;
  /** 0 = untouched, 1 = stage-1 cue/audio, 2 = stage-2 Chinese reveal */
  maxHintStageUsed: 0 | 1 | 2;
  audioPlayed: boolean;
  choiceResults: ChoiceOutcome[];
}

export interface FeedEntry {
  key: string;
  kind: "beat" | "choice_answer" | "feedback";
  speaker?: SpeakerMeta;
  text: ScriptText;
  mood?: StoryMood;
  outcome?: ChoiceOutcome;
  linkedWordId?: string;
}

export interface EpisodeSessionSnapshot {
  episodeId: string;
  readingMode: ReadingMode;
  currentNodeId: string;
  visibleBeatIndex: number;
  activeSceneKey?: string;
  activeMood: StoryMood;
  flags: Record<string, number | boolean | string>;
  historyTrail: string[];
  feed: FeedEntry[];
  signals: Record<string, WordInteractionSignal>;
  lastChoiceOption?: ChoiceOption;
  status: "playing" | "awaiting_choice" | "showing_feedback" | "completed";
  completedChoiceCount: number;
  totalChoiceCount: number;
}

export interface EpisodeLootWordItem {
  wordId: string;
  derivedRating: SrsRating;
  weakSpot: boolean;
  maxHintStageUsed: 0 | 1 | 2;
  choiceResults: ChoiceOutcome[];
}

export interface EpisodeLootReport {
  episodeId: string;
  chapterId: string;
  endingTitle: string;
  endingRank: "S" | "A" | "B";
  epilogue: ScriptText;
  xpEarned: number;
  accuracyPercent: number;
  wordsEncountered: EpisodeLootWordItem[];
  newlyUnlockedCount: number;
}
