import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_USER_STATS,
  type BackupPayloadV1,
  type UserPreferences,
  type UserStats
} from "../domain/settings";
import type { EpisodeScript } from "../domain/story";
import type { MasteryStatus, UserWordProgress, VocabWord } from "../domain/vocab";
import { validateEpisodeScript } from "../engine/scriptValidator";

const VALID_MASTERY_STATUS = new Set<MasteryStatus>(["new", "learning", "review", "mastered"]);
const VALID_POS = new Set<VocabWord["pos"]>(["n.", "v.", "adj.", "adv.", "phr."]);
const VALID_APPEARANCE = new Set(["light", "dark", "system"]);

function assertHttpsBaseUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") {
    throw new Error("无效的 LLM Base URL：必须是字符串且仅允许 https:// 地址。");
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_PREFERENCES.llm.baseUrl;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("无效的 LLM Base URL：URL 格式不正确，仅允许 https:// 地址。");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("无效的 LLM Base URL：仅允许不含凭据的 https:// 地址。");
  }
  return trimmed;
}

function sanitizeWordProgress(raw: unknown): UserWordProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.wordId !== "string" || !r.wordId.trim() || r.wordId.length > 96) return null;
  const status = VALID_MASTERY_STATUS.has(r.status as MasteryStatus)
    ? (r.status as MasteryStatus)
    : "new";
  const stability = typeof r.stability === "number" && Number.isFinite(r.stability) ? Math.max(0, r.stability) : 0.4;
  const difficulty = typeof r.difficulty === "number" && Number.isFinite(r.difficulty) ? Math.min(10, Math.max(1, r.difficulty)) : 5.0;
  const reps = typeof r.reps === "number" && Number.isFinite(r.reps) ? Math.max(0, Math.floor(r.reps)) : 0;
  const lapses = typeof r.lapses === "number" && Number.isFinite(r.lapses) ? Math.max(0, Math.floor(r.lapses)) : 0;
  const dueAt = typeof r.dueAt === "number" && Number.isFinite(r.dueAt) ? Math.max(0, Math.floor(r.dueAt)) : 0;
  const lastReviewedAt =
    typeof r.lastReviewedAt === "number" && Number.isFinite(r.lastReviewedAt)
      ? Math.max(0, Math.floor(r.lastReviewedAt))
      : undefined;
  const lastEpisodeId =
    typeof r.lastEpisodeId === "string" && r.lastEpisodeId.trim()
      ? r.lastEpisodeId.trim().slice(0, 96)
      : undefined;
  const manualOverride =
    r.manualOverride === "slashed" || r.manualOverride === "hard" ? r.manualOverride : undefined;
  return {
    wordId: r.wordId.trim(),
    status,
    stability,
    difficulty,
    reps,
    lapses,
    dueAt,
    ...(lastReviewedAt !== undefined ? { lastReviewedAt } : {}),
    ...(lastEpisodeId !== undefined ? { lastEpisodeId } : {}),
    ...(manualOverride !== undefined ? { manualOverride } : {})
  };
}

function sanitizeCustomWord(raw: unknown): VocabWord | null {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  if (
    typeof w.id !== "string" ||
    !w.id.trim() ||
    typeof w.lemma !== "string" ||
    !w.lemma.trim() ||
    typeof w.coreMeaningZh !== "string" ||
    !w.coreMeaningZh.trim() ||
    typeof w.chapterId !== "string" ||
    !w.chapterId.trim()
  ) {
    return null;
  }
  const pos: VocabWord["pos"] = VALID_POS.has(w.pos as VocabWord["pos"])
    ? (w.pos as VocabWord["pos"])
    : "n.";
  const rawBand = typeof w.bandLevel === "number" && Number.isFinite(w.bandLevel) ? w.bandLevel : 6.5;
  const clampedBand = Math.min(9.0, Math.max(5.5, Math.round(rawBand * 2) / 2)) as VocabWord["bandLevel"];
  return {
    id: w.id.trim().slice(0, 96),
    lemma: w.lemma.trim().slice(0, 96),
    phoneticUK: typeof w.phoneticUK === "string" ? w.phoneticUK.slice(0, 96) : "",
    ...(typeof w.phoneticUS === "string" ? { phoneticUS: w.phoneticUS.slice(0, 96) } : {}),
    pos,
    coreMeaningZh: w.coreMeaningZh.trim().slice(0, 255),
    englishCue: typeof w.englishCue === "string" ? w.englishCue.slice(0, 500) : "",
    ...(typeof w.etymologyHint === "string" ? { etymologyHint: w.etymologyHint.slice(0, 255) } : {}),
    ieltsSynonyms: Array.isArray(w.ieltsSynonyms)
      ? w.ieltsSynonyms.filter((s): s is string => typeof s === "string" && Boolean(s.trim())).slice(0, 10)
      : [],
    collocations: Array.isArray(w.collocations)
      ? w.collocations.filter((s): s is string => typeof s === "string" && Boolean(s.trim())).slice(0, 10)
      : [],
    bandLevel: clampedBand,
    chapterId: w.chapterId.trim().slice(0, 64)
  };
}

function sanitizeStats(raw: unknown): UserStats {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_USER_STATS };
  const s = raw as Record<string, unknown>;
  const completedEpisodeIds = Array.isArray(s.completedEpisodeIds)
    ? Array.from(
        new Set(
          s.completedEpisodeIds
            .filter((x): x is string => typeof x === "string" && Boolean(x.trim()))
            .map((x) => x.trim().slice(0, 96))
        )
      )
    : [];
  const episodeCompletions: UserStats["episodeCompletions"] = {};
  if (s.episodeCompletions && typeof s.episodeCompletions === "object") {
    for (const [epId, rec] of Object.entries(s.episodeCompletions as Record<string, unknown>)) {
      if (!rec || typeof rec !== "object") continue;
      const r = rec as Record<string, unknown>;
      const rank = r.bestRank === "S" || r.bestRank === "A" || r.bestRank === "B" ? r.bestRank : "A";
      const acc =
        typeof r.bestAccuracy === "number" && Number.isFinite(r.bestAccuracy)
          ? Math.min(100, Math.max(0, Math.round(r.bestAccuracy)))
          : 100;
      const cnt =
        typeof r.playCount === "number" && Number.isFinite(r.playCount)
          ? Math.max(1, Math.floor(r.playCount))
          : 1;
      episodeCompletions[epId.slice(0, 96)] = { bestRank: rank, bestAccuracy: acc, playCount: cnt };
    }
  }
  return {
    xp: typeof s.xp === "number" && Number.isFinite(s.xp) ? Math.max(0, Math.floor(s.xp)) : 0,
    streakDays:
      typeof s.streakDays === "number" && Number.isFinite(s.streakDays)
        ? Math.max(1, Math.floor(s.streakDays))
        : 1,
    ...(typeof s.lastActiveDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.lastActiveDate)
      ? { lastActiveDate: s.lastActiveDate }
      : {}),
    dailyWordsReviewed:
      typeof s.dailyWordsReviewed === "number" && Number.isFinite(s.dailyWordsReviewed)
        ? Math.max(0, Math.floor(s.dailyWordsReviewed))
        : 0,
    dailyGoalWords:
      typeof s.dailyGoalWords === "number" && Number.isFinite(s.dailyGoalWords)
        ? Math.min(200, Math.max(1, Math.floor(s.dailyGoalWords)))
        : 8,
    completedEpisodeIds,
    ...(Object.keys(episodeCompletions).length > 0 ? { episodeCompletions } : {})
  };
}

export interface IStorageRepository {
  getWordProgressMap(): Promise<Record<string, UserWordProgress>>;
  upsertWordProgress(records: UserWordProgress[]): Promise<void>;
  deleteWordProgress(wordIds: string[]): Promise<void>;
  listSavedEpisodes(): Promise<EpisodeScript[]>;
  saveGeneratedEpisode(script: EpisodeScript): Promise<void>;
  deleteSavedEpisode(episodeId: string): Promise<void>;
  listCustomWords(): Promise<VocabWord[]>;
  upsertCustomWords(words: VocabWord[]): Promise<void>;
  deleteCustomWords(wordIds: string[]): Promise<void>;
  getPreferences(): Promise<UserPreferences>;
  savePreferences(prefs: UserPreferences): Promise<void>;
  getStats(): Promise<UserStats>;
  saveStats(stats: UserStats): Promise<void>;
  clearUserData(): Promise<void>;
  exportBackup(): Promise<BackupPayloadV1>;
  importBackup(payload: BackupPayloadV1, strategy: "merge" | "overwrite"): Promise<void>;
}

/** Reserved Phase 3 cloud sync port (zero coupling to business logic) */
export interface ISyncAdapter {
  pushSnapshot(payload: BackupPayloadV1): Promise<void>;
  pullSnapshot(): Promise<BackupPayloadV1 | null>;
}

interface LexiQuestDbSchema extends DBSchema {
  wordProgress: {
    key: string;
    value: UserWordProgress;
    indexes: { "by-due": number };
  };
  savedEpisodes: {
    key: string;
    value: EpisodeScript;
    indexes: { "by-chapter": string };
  };
  customWords: {
    key: string;
    value: VocabWord;
    indexes: { "by-chapter": string };
  };
  meta: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = "ielts-lexiquest-db";
const DB_VERSION = 1;

export class IndexedDbRepository implements IStorageRepository {
  private dbPromise: Promise<IDBPDatabase<LexiQuestDbSchema>> | null = null;
  private memoryFallback = {
    wordProgress: new Map<string, UserWordProgress>(),
    savedEpisodes: new Map<string, EpisodeScript>(),
    customWords: new Map<string, VocabWord>(),
    preferences: { ...DEFAULT_PREFERENCES },
    stats: { ...DEFAULT_USER_STATS }
  };

  private hasIndexedDb(): boolean {
    return typeof indexedDB !== "undefined";
  }

  private async getDb(): Promise<IDBPDatabase<LexiQuestDbSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<LexiQuestDbSchema>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains("wordProgress")) {
            const wp = db.createObjectStore("wordProgress", { keyPath: "wordId" });
            wp.createIndex("by-due", "dueAt");
          }
          if (!db.objectStoreNames.contains("savedEpisodes")) {
            const ep = db.createObjectStore("savedEpisodes", { keyPath: "id" });
            ep.createIndex("by-chapter", "chapterId");
          }
          if (!db.objectStoreNames.contains("customWords")) {
            const cw = db.createObjectStore("customWords", { keyPath: "id" });
            cw.createIndex("by-chapter", "chapterId");
          }
          if (!db.objectStoreNames.contains("meta")) {
            db.createObjectStore("meta", { keyPath: "key" });
          }
        }
      });
    }
    return this.dbPromise;
  }

  async getWordProgressMap(): Promise<Record<string, UserWordProgress>> {
    if (!this.hasIndexedDb()) {
      return Object.fromEntries(this.memoryFallback.wordProgress.entries());
    }
    const db = await this.getDb();
    const all = await db.getAll("wordProgress");
    return Object.fromEntries(all.map((item) => [item.wordId, item]));
  }

  async upsertWordProgress(records: UserWordProgress[]): Promise<void> {
    if (!records.length) return;
    if (!this.hasIndexedDb()) {
      for (const r of records) this.memoryFallback.wordProgress.set(r.wordId, r);
      return;
    }
    const db = await this.getDb();
    const tx = db.transaction("wordProgress", "readwrite");
    await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
  }

  async deleteWordProgress(wordIds: string[]): Promise<void> {
    if (!wordIds.length) return;
    if (!this.hasIndexedDb()) {
      for (const id of wordIds) this.memoryFallback.wordProgress.delete(id);
      return;
    }
    const db = await this.getDb();
    const tx = db.transaction("wordProgress", "readwrite");
    await Promise.all([...wordIds.map((id) => tx.store.delete(id)), tx.done]);
  }

  async listSavedEpisodes(): Promise<EpisodeScript[]> {
    if (!this.hasIndexedDb()) {
      return Array.from(this.memoryFallback.savedEpisodes.values());
    }
    const db = await this.getDb();
    return db.getAll("savedEpisodes");
  }

  async saveGeneratedEpisode(script: EpisodeScript): Promise<void> {
    if (!this.hasIndexedDb()) {
      this.memoryFallback.savedEpisodes.set(script.id, script);
      return;
    }
    const db = await this.getDb();
    await db.put("savedEpisodes", script);
  }

  async deleteSavedEpisode(episodeId: string): Promise<void> {
    if (!this.hasIndexedDb()) {
      this.memoryFallback.savedEpisodes.delete(episodeId);
      return;
    }
    const db = await this.getDb();
    await db.delete("savedEpisodes", episodeId);
  }

  async listCustomWords(): Promise<VocabWord[]> {
    if (!this.hasIndexedDb()) {
      return Array.from(this.memoryFallback.customWords.values());
    }
    const db = await this.getDb();
    return db.getAll("customWords");
  }

  async upsertCustomWords(words: VocabWord[]): Promise<void> {
    if (!words.length) return;
    if (!this.hasIndexedDb()) {
      for (const w of words) this.memoryFallback.customWords.set(w.id, w);
      return;
    }
    const db = await this.getDb();
    const tx = db.transaction("customWords", "readwrite");
    await Promise.all([...words.map((w) => tx.store.put(w)), tx.done]);
  }

  async deleteCustomWords(wordIds: string[]): Promise<void> {
    if (!wordIds.length) return;
    if (!this.hasIndexedDb()) {
      for (const id of wordIds) this.memoryFallback.customWords.delete(id);
      return;
    }
    const db = await this.getDb();
    const tx = db.transaction("customWords", "readwrite");
    await Promise.all([...wordIds.map((id) => tx.store.delete(id)), tx.done]);
  }

  async getPreferences(): Promise<UserPreferences> {
    if (!this.hasIndexedDb()) return { ...this.memoryFallback.preferences };
    const db = await this.getDb();
    const entry = await db.get("meta", "preferences");
    if (!entry?.value) return { ...DEFAULT_PREFERENCES };
    const saved = entry.value as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...saved,
      llm: {
        ...DEFAULT_PREFERENCES.llm,
        ...(saved.llm ?? {})
      }
    };
  }

  async savePreferences(prefs: UserPreferences): Promise<void> {
    if (!this.hasIndexedDb()) {
      this.memoryFallback.preferences = { ...prefs };
      return;
    }
    const db = await this.getDb();
    await db.put("meta", { key: "preferences", value: prefs });
  }

  async getStats(): Promise<UserStats> {
    if (!this.hasIndexedDb()) return { ...this.memoryFallback.stats };
    const db = await this.getDb();
    const entry = await db.get("meta", "stats");
    if (!entry?.value) return { ...DEFAULT_USER_STATS };
    return {
      ...DEFAULT_USER_STATS,
      ...(entry.value as Partial<UserStats>)
    };
  }

  async saveStats(stats: UserStats): Promise<void> {
    if (!this.hasIndexedDb()) {
      this.memoryFallback.stats = { ...stats };
      return;
    }
    const db = await this.getDb();
    await db.put("meta", { key: "stats", value: stats });
  }

  async clearUserData(): Promise<void> {
    this.memoryFallback.wordProgress.clear();
    this.memoryFallback.savedEpisodes.clear();
    this.memoryFallback.customWords.clear();
    this.memoryFallback.preferences = { ...DEFAULT_PREFERENCES, llm: { ...DEFAULT_PREFERENCES.llm } };
    this.memoryFallback.stats = { ...DEFAULT_USER_STATS, completedEpisodeIds: [] };
    if (!this.hasIndexedDb()) return;
    const db = await this.getDb();
    await Promise.all([
      db.clear("wordProgress"),
      db.clear("savedEpisodes"),
      db.clear("customWords"),
      db.delete("meta", "stats"),
      db.delete("meta", "preferences")
    ]);
  }

  async exportBackup(): Promise<BackupPayloadV1> {
    const [progressMap, savedEpisodes, customWords, stats, settings] = await Promise.all([
      this.getWordProgressMap(),
      this.listSavedEpisodes(),
      this.listCustomWords(),
      this.getStats(),
      this.getPreferences()
    ]);

    // Never export raw API keys unless explicitly inside same user's device; keep sanitized by default
    return {
      version: 1,
      exportedAt: Date.now(),
      wordProgress: Object.values(progressMap),
      savedEpisodes,
      customWords,
      stats,
      settings: {
        ...settings,
        llm: { ...settings.llm, apiKey: "" }
      }
    };
  }

  async importBackup(
    payload: BackupPayloadV1,
    strategy: "merge" | "overwrite"
  ): Promise<void> {
    if (!payload || typeof payload !== "object" || payload.version !== 1) {
      throw new Error("无效的备份文件格式（仅支持 BackupPayloadV1）。");
    }

    // Validate settings.llm.baseUrl strictly BEFORE touching local DB (fail closed on non-HTTPS)
    let sanitizedPrefs: UserPreferences | null = null;
    if (payload.settings !== undefined) {
      if (!payload.settings || typeof payload.settings !== "object") {
        throw new Error("备份文件中的 settings 字段格式无效。");
      }
      const rawSettings = payload.settings as Partial<UserPreferences>;
      const rawLlm = (rawSettings.llm ?? {}) as Partial<UserPreferences["llm"]>;
      const safeBaseUrl =
        rawLlm.baseUrl !== undefined
          ? assertHttpsBaseUrl(rawLlm.baseUrl)
          : DEFAULT_PREFERENCES.llm.baseUrl;

      const current = await this.getPreferences();
      sanitizedPrefs = {
        appearance: VALID_APPEARANCE.has(String(rawSettings.appearance))
          ? rawSettings.appearance
          : current.appearance,
        readingMode:
          rawSettings.readingMode === "english_full" ||
          rawSettings.readingMode === "bilingual_mixed"
            ? rawSettings.readingMode
            : current.readingMode,
        accent:
          rawSettings.accent === "en-US" || rawSettings.accent === "en-GB"
            ? rawSettings.accent
            : current.accent,
        voiceGender:
          rawSettings.voiceGender === "male" || rawSettings.voiceGender === "female"
            ? rawSettings.voiceGender
            : current.voiceGender,
        speechRate:
          typeof rawSettings.speechRate === "number" && Number.isFinite(rawSettings.speechRate)
            ? Math.min(1.25, Math.max(0.75, rawSettings.speechRate))
            : current.speechRate,
        autoSpeakOnInspect:
          typeof rawSettings.autoSpeakOnInspect === "boolean"
            ? rawSettings.autoSpeakOnInspect
            : current.autoSpeakOnInspect,
        autoSpeakBeatOnAdvance:
          typeof rawSettings.autoSpeakBeatOnAdvance === "boolean"
            ? rawSettings.autoSpeakBeatOnAdvance
            : current.autoSpeakBeatOnAdvance,
        llm: {
          enabled: typeof rawLlm.enabled === "boolean" ? rawLlm.enabled : current.llm.enabled,
          providerLabel:
            typeof rawLlm.providerLabel === "string"
              ? rawLlm.providerLabel.slice(0, 64)
              : current.llm.providerLabel,
          baseUrl: safeBaseUrl,
          apiKey:
            typeof rawLlm.apiKey === "string" && rawLlm.apiKey.trim()
              ? rawLlm.apiKey.trim()
              : current.llm.apiKey,
          model:
            typeof rawLlm.model === "string" && rawLlm.model.trim()
              ? rawLlm.model.trim().slice(0, 96)
              : current.llm.model,
          temperature:
            typeof rawLlm.temperature === "number" && Number.isFinite(rawLlm.temperature)
              ? Math.min(1.5, Math.max(0, rawLlm.temperature))
              : current.llm.temperature,
          timeoutMs:
            typeof rawLlm.timeoutMs === "number" && Number.isFinite(rawLlm.timeoutMs)
              ? Math.min(60000, Math.max(5000, Math.floor(rawLlm.timeoutMs)))
              : current.llm.timeoutMs
        }
      };
    }

    const validProgress = Array.isArray(payload.wordProgress)
      ? payload.wordProgress
          .map(sanitizeWordProgress)
          .filter((x): x is UserWordProgress => x !== null)
      : [];

    const validEpisodes = Array.isArray(payload.savedEpisodes)
      ? payload.savedEpisodes.filter((ep) => {
          try {
            return validateEpisodeScript(ep).valid;
          } catch {
            return false;
          }
        })
      : [];

    const validCustomWords = Array.isArray(payload.customWords)
      ? payload.customWords.map(sanitizeCustomWord).filter((x): x is VocabWord => x !== null)
      : [];

    if (strategy === "overwrite" && this.hasIndexedDb()) {
      const db = await this.getDb();
      await Promise.all([
        db.clear("wordProgress"),
        db.clear("savedEpisodes"),
        db.clear("customWords")
      ]);
    } else if (strategy === "overwrite") {
      this.memoryFallback.wordProgress.clear();
      this.memoryFallback.savedEpisodes.clear();
      this.memoryFallback.customWords.clear();
    }

    if (validProgress.length > 0) {
      await this.upsertWordProgress(validProgress);
    }
    for (const ep of validEpisodes) {
      await this.saveGeneratedEpisode(ep);
    }
    if (validCustomWords.length > 0) {
      await this.upsertCustomWords(validCustomWords);
    }
    if (payload.stats) {
      await this.saveStats(sanitizeStats(payload.stats));
    }
    if (sanitizedPrefs) {
      await this.savePreferences(sanitizedPrefs);
    }
  }
}

export const storageRepo: IStorageRepository = new IndexedDbRepository();
