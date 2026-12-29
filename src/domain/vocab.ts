export type BookSource = "ielts_22" | "dk_10000";

export type StoryGenre =
  | "mystery"
  | "survival"
  | "scifi"
  | "sitcom"
  | "business";

export type WordPos = "n." | "v." | "adj." | "adv." | "phr.";

export type SrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export type MasteryStatus = "new" | "learning" | "review" | "mastered";

export interface TopicChapter {
  id: string;
  order: number;
  bookSource?: BookSource;
  titleZh: string;
  titleEn: string;
  subtitleGenre: string;
  coverSceneKey: string;
  recommendedGenres: StoryGenre[];
  themeAccent: string;
  wordIds: string[];
  /** True when full playable episode & curated word pack are bundled */
  playable: boolean;
}

export interface VocabWord {
  id: string;
  lemma: string;
  phoneticUK: string;
  phoneticUS?: string;
  pos: WordPos;
  coreMeaningZh: string;
  /** First-stage hint: concise English contextual clue without giving away Chinese */
  englishCue: string;
  etymologyHint?: string;
  /** High-frequency IELTS paraphrase / synonym bank */
  ieltsSynonyms: string[];
  antonyms?: string[];
  wordFamily?: string[];
  collocations: string[];
  bandLevel: 5.5 | 6.0 | 6.5 | 7.0 | 7.5;
  chapterId: string;
}

export interface UserWordProgress {
  wordId: string;
  status: MasteryStatus;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt?: number;
  lastEpisodeId?: string;
  manualOverride?: "slashed" | "hard" | null;
}
