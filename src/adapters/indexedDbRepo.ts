import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_USER_STATS,
  type BackupPayloadV1,
  type UserPreferences,
  type UserStats
} from "../domain/settings";
import type { EpisodeScript } from "../domain/story";
import type { UserWordProgress, VocabWord } from "../domain/vocab";

export interface IStorageRepository {
  getWordProgressMap(): Promise<Record<string, UserWordProgress>>;
  upsertWordProgress(records: UserWordProgress[]): Promise<void>;
  listSavedEpisodes(): Promise<EpisodeScript[]>;
  saveGeneratedEpisode(script: EpisodeScript): Promise<void>;
  deleteSavedEpisode(episodeId: string): Promise<void>;
  listCustomWords(): Promise<VocabWord[]>;
  upsertCustomWords(words: VocabWord[]): Promise<void>;
  getPreferences(): Promise<UserPreferences>;
  savePreferences(prefs: UserPreferences): Promise<void>;
  getStats(): Promise<UserStats>;
  saveStats(stats: UserStats): Promise<void>;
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
    if (!payload || payload.version !== 1) {
      throw new Error("无效的备份文件格式（仅支持 BackupPayloadV1）。");
    }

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

    if (Array.isArray(payload.wordProgress)) {
      await this.upsertWordProgress(payload.wordProgress);
    }
    if (Array.isArray(payload.savedEpisodes)) {
      for (const ep of payload.savedEpisodes) {
        await this.saveGeneratedEpisode(ep);
      }
    }
    if (Array.isArray(payload.customWords)) {
      await this.upsertCustomWords(payload.customWords);
    }
    if (payload.stats) {
      await this.saveStats(payload.stats);
    }
    if (payload.settings) {
      const current = await this.getPreferences();
      await this.savePreferences({
        ...payload.settings,
        llm: {
          ...payload.settings.llm,
          // Preserve existing local API key if backup scrubbed it
          apiKey: payload.settings.llm.apiKey || current.llm.apiKey
        }
      });
    }
  }
}

export const storageRepo: IStorageRepository = new IndexedDbRepository();
