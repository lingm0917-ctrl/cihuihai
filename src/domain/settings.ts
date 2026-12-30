import type { EpisodeScript, ReadingMode } from "./story";
import type { UserWordProgress, VocabWord } from "./vocab";

export type Accent = "en-GB" | "en-US";
export type VoiceGender = "female" | "male";
export type AppearanceMode = "light" | "dark" | "system";

export interface LlmConfig {
  enabled: boolean;
  providerLabel: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  timeoutMs: number;
}

export interface UserPreferences {
  appearance?: AppearanceMode;
  readingMode: ReadingMode;
  accent: Accent;
  voiceGender: VoiceGender;
  speechRate: number;
  autoSpeakOnInspect: boolean;
  autoSpeakBeatOnAdvance: boolean;
  llm: LlmConfig;
}

export interface EpisodeCompletionRecord {
  bestRank: "S" | "A" | "B";
  bestAccuracy: number;
  playCount: number;
}

export interface UserStats {
  xp: number;
  streakDays: number;
  lastActiveDate?: string; // YYYY-MM-DD
  dailyWordsReviewed: number;
  dailyGoalWords: number;
  completedEpisodeIds: string[];
  episodeCompletions?: Record<string, EpisodeCompletionRecord>;
}

export interface BackupPayloadV1 {
  version: 1;
  exportedAt: number;
  wordProgress: UserWordProgress[];
  savedEpisodes: EpisodeScript[];
  customWords: VocabWord[];
  stats: UserStats;
  settings: UserPreferences;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  appearance: "light",
  readingMode: "bilingual_mixed",
  accent: "en-GB",
  voiceGender: "female",
  speechRate: 0.95,
  autoSpeakOnInspect: true,
  autoSpeakBeatOnAdvance: false,
  llm: {
    enabled: false,
    providerLabel: "阿里云百炼 (Qwen)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: "",
    model: "qwen-plus",
    temperature: 0.7,
    timeoutMs: 60000
  }
};

export const DEFAULT_USER_STATS: UserStats = {
  xp: 0,
  streakDays: 1,
  dailyWordsReviewed: 0,
  dailyGoalWords: 8,
  completedEpisodeIds: []
};
