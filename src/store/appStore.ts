import { create } from "zustand";
import {
  apiClient,
  loadStoredTokens,
  type CloudChapter,
  type CloudUserProfile,
  type WordVisualPayload
} from "../adapters/apiClient";
import { storageRepo } from "../adapters/indexedDbRepo";
import { OpenAiCompatLlmProvider } from "../adapters/openaiCompatLlm";
import { parseCustomVocabImport } from "../adapters/vocabImporter";
import { assetResolver } from "../data/assetManifest";
import { TOPIC_CHAPTERS } from "../data/chapters";
import { BUILTIN_EPISODES } from "../data/episodes/builtinEpisodes";
import { BUILTIN_VOCAB } from "../data/vocab/builtinVocab";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_USER_STATS,
  type BackupPayloadV1,
  type EpisodeCompletionRecord,
  type UserPreferences,
  type UserStats
} from "../domain/settings";
import type { EpisodeLootReport, EpisodeScript } from "../domain/story";
import type {
  BookSource,
  StoryGenre,
  TopicChapter,
  UserWordProgress,
  VocabWord
} from "../domain/vocab";
import {
  applyManualOverride,
  createInitialWordProgress,
  pickWordsForEpisode,
  scheduleNextReview
} from "../engine/srsScheduler";
import { AiStoryGenerator } from "../engine/storyGenerator";

const byokStoryGenerator = new AiStoryGenerator(new OpenAiCompatLlmProvider());

export type AppTab = "map" | "lexicon" | "boss" | "settings";

const SYNC_CURSOR_KEY = "lexiquest_sync_cursor_v1";
const RANK_ORDER: Record<"S" | "A" | "B", number> = { S: 3, A: 2, B: 1 };
const SYNC_DEBOUNCE_MS = 3500;

let _debouncedSyncTimer: ReturnType<typeof setTimeout> | null = null;
let _prefsMutationSeq = 0;
let _inFlightNewEpisodeIds = new Set<string>();
let _inFlightWordTouchedIds = new Set<string>();

function cancelDebouncedSync(): void {
  if (_debouncedSyncTimer !== null) {
    clearTimeout(_debouncedSyncTimer);
    _debouncedSyncTimer = null;
  }
}

function isNewerProgress(incoming: UserWordProgress, current?: UserWordProgress): boolean {
  if (!current) return true;
  const inTs = incoming.lastReviewedAt ?? 0;
  const curTs = current.lastReviewedAt ?? 0;
  if (inTs !== curTs) return inTs > curTs;
  return incoming.reps > current.reps;
}

interface AppStoreState {
  initialized: boolean;
  activeTab: AppTab;
  activeBook: BookSource;
  lexiconChapterJump: string | null;
  progressMap: Record<string, UserWordProgress>;
  dirtyWordIds: string[];
  savedEpisodes: EpisodeScript[];
  cloudEpisodes: EpisodeScript[];
  customWords: VocabWord[];
  cloudWordsByChapter: Record<string, VocabWord[]>;
  cloudChapters: CloudChapter[] | null;
  wordVisuals: Record<string, WordVisualPayload>;
  visualLoadingIds: Record<string, boolean>;
  visualErrors: Record<string, string>;
  preferences: UserPreferences;
  stats: UserStats;

  // Cloud auth & sync state
  cloudOnline: boolean;
  registrationMode: "open" | "invite_only";
  cloudUser: CloudUserProfile | null;
  syncing: boolean;
  lastSyncedAt: string | null;
  authModalOpen: boolean;

  bootstrap: () => Promise<void>;
  setActiveTab: (tab: AppTab) => void;
  setActiveBook: (book: BookSource) => void;
  openLexiconForChapter: (book: BookSource, chapterId: string) => void;
  clearLexiconChapterJump: () => void;
  setAuthModalOpen: (open: boolean) => void;

  getChapters: () => Array<TopicChapter & { wordCount: number }>;
  getAllWords: () => VocabWord[];
  getAllWordMap: () => Record<string, VocabWord>;
  getAllEpisodes: () => EpisodeScript[];
  getDueReviewWords: () => VocabWord[];
  loadChapterWords: (chapterId: string) => Promise<VocabWord[]>;
  ensureEpisodeWordsLoaded: (episode: EpisodeScript) => Promise<void>;
  prewarmEpisodeVisuals: (wordIds: string[]) => Promise<void>;
  loadCachedWordVisual: (wordId: string) => Promise<WordVisualPayload | null>;
  generateWordVisual: (wordId: string) => Promise<WordVisualPayload | null>;
  /** @deprecated Read-only cache lookup alias kept for compatibility; use loadCachedWordVisual / generateWordVisual */
  ensureWordVisual: (wordId: string) => Promise<WordVisualPayload | null>;
  generateNextEpisode: (params: {
    chapterId: string;
    genre?: StoryGenre;
    userCustomHook?: string;
  }) => Promise<EpisodeScript>;
  lookupAndAddWordToDb: (
    word: string,
    chapterId?: string
  ) => Promise<{ word: VocabWord; created: boolean }>;

  loginCloud: (identifier: string, password: string) => Promise<void>;
  registerCloud: (params: {
    username: string;
    password: string;
    email?: string;
    inviteCode?: string;
  }) => Promise<void>;
  logoutCloud: () => Promise<void>;
  syncWithCloud: (forceFull?: boolean) => Promise<void>;
  flushDebouncedSync: () => Promise<void>;

  applyEpisodeCompletion: (
    report: EpisodeLootReport,
    updatedProgress: UserWordProgress[]
  ) => Promise<void>;
  manualMarkWord: (wordId: string, override: "slashed" | "hard") => Promise<void>;
  recordBossReviewAnswer: (wordId: string, correct: boolean) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  saveAiEpisode: (script: EpisodeScript) => Promise<void>;
  deleteAiEpisode: (episodeId: string) => Promise<void>;
  importCustomWords: (rawText: string, chapterId: string) => Promise<number>;
  addQuickGlossWord: (
    params: { lemma: string; pos?: string; zh?: string; en?: string; phonetic?: string },
    chapterId: string
  ) => Promise<void>;
  exportBackupJson: () => Promise<string>;
  importBackupJson: (rawJson: string, strategy: "merge" | "overwrite") => Promise<void>;
}

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const scheduleDebouncedSync = (delayMs = SYNC_DEBOUNCE_MS) => {
    if (!get().cloudUser) return;
    cancelDebouncedSync();
    _debouncedSyncTimer = setTimeout(() => {
      _debouncedSyncTimer = null;
      if (get().cloudUser) {
        void get().syncWithCloud(false);
      }
    }, delayMs);
  };

  return {
    initialized: false,
    activeTab: "map",
    activeBook: "ielts_22",
    lexiconChapterJump: null,
    progressMap: {},
    dirtyWordIds: [],
    savedEpisodes: [],
    cloudEpisodes: [],
    customWords: [],
    cloudWordsByChapter: {},
    cloudChapters: null,
    wordVisuals: {},
    visualLoadingIds: {},
    visualErrors: {},
    preferences: { ...DEFAULT_PREFERENCES, llm: { ...DEFAULT_PREFERENCES.llm } },
    stats: { ...DEFAULT_USER_STATS, completedEpisodeIds: [] },

    cloudOnline: false,
    registrationMode: "invite_only",
    cloudUser: null,
    syncing: false,
    lastSyncedAt: null,
    authModalOpen: false,

    bootstrap: async () => {
      // 1. Instant local-first load from IndexedDB
      const [progressMap, savedEpisodes, customWords, preferences, rawStats] = await Promise.all([
        storageRepo.getWordProgressMap(),
        storageRepo.listSavedEpisodes(),
        storageRepo.listCustomWords(),
        storageRepo.getPreferences(),
        storageRepo.getStats()
      ]);

      const today = getTodayKey();
      const stats = { ...rawStats };
      if (stats.lastActiveDate !== today) {
        if (stats.lastActiveDate) {
          const prev = new Date(stats.lastActiveDate).getTime();
          const curr = new Date(today).getTime();
          const diffDays = Math.round((curr - prev) / (24 * 60 * 60 * 1000));
          stats.streakDays =
            diffDays === 1 ? stats.streakDays + 1 : diffDays === 0 ? stats.streakDays : 1;
        } else {
          stats.streakDays = Math.max(1, stats.streakDays);
        }
        stats.dailyWordsReviewed = 0;
        stats.lastActiveDate = today;
        await storageRepo.saveStats(stats);
      }

      set({
        initialized: true,
        progressMap,
        savedEpisodes,
        customWords,
        preferences,
        stats
      });

      // 2. Non-blocking cloud bootstrap (catalog + auth + silent sync)
      try {
        const boot = await apiClient.fetchCatalogBootstrap();
        if (boot.scenes?.length) {
          assetResolver.mergeScenes(boot.scenes);
        }
        const episodes = await apiClient.fetchEpisodes().catch(() => []);
        set({
          cloudOnline: true,
          registrationMode: boot.registrationMode,
          cloudChapters: boot.chapters.length ? boot.chapters : null,
          cloudEpisodes: episodes
        });

        if (loadStoredTokens()) {
          try {
            const me = await apiClient.getMe();
            set({ cloudUser: me });
            await get().syncWithCloud(false);
          } catch {
            // Token expired or invalid; user stays smoothly in local mode
            set({ cloudUser: null });
          }
        }
      } catch {
        set({ cloudOnline: false });
      }
    },

    setActiveTab: (tab) => set({ activeTab: tab }),
    setActiveBook: (book) => set({ activeBook: book }),
    openLexiconForChapter: (book, chapterId) =>
      set({ activeBook: book, lexiconChapterJump: chapterId, activeTab: "lexicon" }),
    clearLexiconChapterJump: () => set({ lexiconChapterJump: null }),
    setAuthModalOpen: (open) => set({ authModalOpen: open }),

    getChapters: () => {
      const { cloudChapters } = get();
      const allWords = get().getAllWords();
      if (cloudChapters && cloudChapters.length > 0) {
        return cloudChapters.map((c) => ({
          id: c.id,
          order: c.order,
          bookSource: c.bookSource ?? "ielts_22",
          titleZh: c.titleZh,
          titleEn: c.titleEn,
          subtitleGenre: c.subtitleGenre,
          coverSceneKey: c.coverSceneKey,
          recommendedGenres: c.recommendedGenres,
          themeAccent: c.themeAccent,
          wordIds: allWords.filter((w) => w.chapterId === c.id).map((w) => w.id),
          playable: c.playable,
          wordCount: c.wordCount
        }));
      }
      return TOPIC_CHAPTERS.map((c) => ({
        ...c,
        bookSource: "ielts_22" as BookSource,
        wordCount: allWords.filter((w) => w.chapterId === c.id).length
      }));
    },

    getAllWords: () => {
      const { customWords, cloudWordsByChapter } = get();
      const map = new Map<string, VocabWord>();
      for (const w of BUILTIN_VOCAB) map.set(w.id, w);
      for (const list of Object.values(cloudWordsByChapter)) {
        for (const w of list) {
          if (!map.has(w.id)) map.set(w.id, w);
        }
      }
      for (const w of customWords) map.set(w.id, w);
      return Array.from(map.values());
    },

    getAllWordMap: () => {
      const words = get().getAllWords();
      return Object.fromEntries(words.map((w) => [w.id, w]));
    },

    getAllEpisodes: () => {
      const { savedEpisodes, cloudEpisodes } = get();
      const map = new Map<string, EpisodeScript>();
      for (const ep of savedEpisodes) map.set(ep.id, ep);
      for (const ep of cloudEpisodes) {
        if (!map.has(ep.id)) map.set(ep.id, ep);
      }
      for (const ep of BUILTIN_EPISODES) {
        if (!map.has(ep.id)) map.set(ep.id, ep);
      }
      return Array.from(map.values());
    },

    getDueReviewWords: () => {
      const { progressMap } = get();
      const allWords = get().getAllWords();
      const ieltsChapterIds = new Set(
        get()
          .getChapters()
          .filter((c) => (c.bookSource ?? "ielts_22") === "ielts_22")
          .map((c) => c.id)
      );
      const now = Date.now();

      const prioritized = allWords.filter((w) => {
        const p = progressMap[w.id];
        if (!p) return false;
        return p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now;
      });

      if (prioritized.length >= 6) return prioritized;

      const seen = allWords.filter(
        (w) => progressMap[w.id] && !prioritized.some((p) => p.id === w.id)
      );
      const unseenIelts = allWords.filter(
        (w) =>
          ieltsChapterIds.has(w.chapterId) &&
          !progressMap[w.id] &&
          !prioritized.some((p) => p.id === w.id)
      );
      return [...prioritized, ...seen, ...unseenIelts];
    },

    loadChapterWords: async (chapterId) => {
      const existing = get().cloudWordsByChapter[chapterId];
      if (existing && existing.length > 0) return existing;
      if (!get().cloudOnline) {
        return get().getAllWords().filter((w) => w.chapterId === chapterId);
      }
      try {
        const remote = await apiClient.fetchChapterWords(chapterId);
        set((s) => ({
          cloudWordsByChapter: { ...s.cloudWordsByChapter, [chapterId]: remote }
        }));
        return remote;
      } catch {
        return get().getAllWords().filter((w) => w.chapterId === chapterId);
      }
    },

    ensureEpisodeWordsLoaded: async (episode) => {
      if (!episode) return;
      const referencedIds = new Set<string>([
        ...(episode.targetWordIds ?? []),
        ...(episode.reviewWordIds ?? [])
      ]);
      const tokenRe = /\{\{v:([a-zA-Z0-9_-]+)(?:\|[^}]+)?\}\}/g;
      const scanText = (t?: { bilingualMixed?: string; englishFull?: string }) => {
        if (!t) return;
        for (const s of [t.bilingualMixed, t.englishFull]) {
          if (!s) continue;
          let m: RegExpExecArray | null;
          tokenRe.lastIndex = 0;
          while ((m = tokenRe.exec(s)) !== null) {
            referencedIds.add(m[1]);
          }
        }
      };
      for (const node of Object.values(episode.nodes ?? {})) {
        if (node.type === "narration") {
          node.beats?.forEach((b) => scanText(b.text));
        } else if (node.type === "choice") {
          scanText(node.prompt);
          node.options?.forEach((opt) => {
            if (opt.linkedWordId) referencedIds.add(opt.linkedWordId);
            scanText(opt.label);
            scanText(opt.feedback);
          });
        } else if (node.type === "ending") {
          scanText(node.epilogue);
        }
      }

      const beforeMap = get().getAllWordMap();
      const initialMissing = Array.from(referencedIds).filter((id) => !beforeMap[id]);
      if (initialMissing.length === 0) return;

      if (episode.chapterId) {
        await get().loadChapterWords(episode.chapterId);
      }

      const afterChapterMap = get().getAllWordMap();
      const stillMissing = Array.from(referencedIds).filter((id) => !afterChapterMap[id]);
      if (stillMissing.length === 0) return;

      try {
        const fetched = await apiClient.fetchWordsByIds(stillMissing);
        if (fetched.length > 0) {
          set((s) => {
            const next = { ...s.cloudWordsByChapter };
            for (const w of fetched) {
              const bucketKey = w.chapterId || "_extra";
              const current = next[bucketKey] ?? [];
              if (!current.some((x) => x.id === w.id)) {
                next[bucketKey] = [...current, w];
              }
            }
            return { cloudWordsByChapter: next, cloudOnline: true };
          });
        }
      } catch {
        // Offline or unreachable — UI falls back gracefully to QuickGlossPopover
      }
    },

    // Read-only batch cache lookup ONLY — never triggers silent Wanx image generation
    prewarmEpisodeVisuals: async (wordIds) => {
      if (!get().cloudOnline) return;
      const { wordVisuals, visualLoadingIds } = get();
      const missing = Array.from(new Set(wordIds.filter(Boolean)))
        .filter((id) => wordVisuals[id]?.status !== "ready" && !visualLoadingIds[id])
        .slice(0, 12);
      if (!missing.length) return;

      try {
        const res = await apiClient.fetchWordVisualsBatch(missing);
        set((s) => ({
          wordVisuals: { ...s.wordVisuals, ...res.visuals }
        }));
      } catch {
        // Non-fatal: individual word cards still show explicit "生成联想配图" CTA
      }
    },

    // Passive read-only cache check when opening a word card (never calls /visual/generate)
    loadCachedWordVisual: async (wordId) => {
      if (!wordId || !get().cloudOnline) return null;
      const existing = get().wordVisuals[wordId];
      if (existing?.status === "ready") return existing;
      if (get().visualLoadingIds[wordId]) return null;

      try {
        const cached = await apiClient.fetchWordVisual(wordId);
        set((s) => ({ wordVisuals: { ...s.wordVisuals, [wordId]: cached } }));
        return cached.status === "ready" ? cached : null;
      } catch {
        return null;
      }
    },

    // Explicit user-triggered AI visual generation (called ONLY on clicking "生成联想配图")
    generateWordVisual: async (wordId) => {
      if (!wordId || !get().cloudOnline) return null;
      const existing = get().wordVisuals[wordId];
      if (existing?.status === "ready") return existing;
      if (get().visualLoadingIds[wordId]) return null;

      if (!get().cloudUser) {
        set((s) => ({
          authModalOpen: true,
          visualErrors: { ...s.visualErrors, [wordId]: "请先登录后再生成 AI 联想配图" }
        }));
        return null;
      }

      set((s) => {
        const nextErrors = { ...s.visualErrors };
        delete nextErrors[wordId];
        return {
          visualLoadingIds: { ...s.visualLoadingIds, [wordId]: true },
          visualErrors: nextErrors
        };
      });

      try {
        const generated = await apiClient.generateWordVisual(wordId);
        set((s) => ({
          wordVisuals: { ...s.wordVisuals, [wordId]: generated }
        }));
        // Reconcile exact dailyVisualUsed from server (avoids false +1 on shared cache hits)
        const refreshedMe = await apiClient.getMe().catch(() => null);
        if (refreshedMe && get().cloudUser) {
          set({ cloudUser: refreshedMe });
        }
        return generated;
      } catch (err) {
        const apiErr = err as Error & { status?: number; code?: string };
        if (apiErr.status === 401) {
          set((s) => ({
            authModalOpen: true,
            visualErrors: { ...s.visualErrors, [wordId]: "登录已失效，请重新登录后再试" }
          }));
        } else if (apiErr.status === 429) {
          const limit = get().cloudUser?.quota?.dailyVisualLimit || 5;
          const msg =
            apiErr.code === "GLOBAL_BUDGET_EXCEEDED"
              ? "今日全站 AI 配图额度已达上限，明日重置"
              : `今日 ${limit} 次 AI 配图额度已用完，明日重置`;
          set((s) => ({
            visualErrors: { ...s.visualErrors, [wordId]: msg }
          }));
        } else {
          set((s) => ({
            visualErrors: {
              ...s.visualErrors,
              [wordId]: apiErr.message || "联想配图生成失败，请稍后重试"
            }
          }));
        }
        return null;
      } finally {
        set((s) => {
          const nextLoading = { ...s.visualLoadingIds };
          delete nextLoading[wordId];
          return { visualLoadingIds: nextLoading };
        });
      }
    },

    ensureWordVisual: async (wordId) => get().loadCachedWordVisual(wordId),

    generateNextEpisode: async ({ chapterId, genre = "mystery", userCustomHook }) => {
      const state = get();
      const { preferences, cloudOnline, cloudUser, progressMap } = state;
      const hasByok = Boolean(preferences.llm.apiKey.trim());

      if (cloudOnline && cloudUser && (cloudUser.quota.serverLlmConfigured || hasByok)) {
        const script = await apiClient.generateAiEpisode({
          chapterId,
          genre,
          userCustomHook: userCustomHook?.trim() || undefined,
          byok: hasByok
            ? {
                baseUrl: preferences.llm.baseUrl,
                apiKey: preferences.llm.apiKey,
                model: preferences.llm.model,
                temperature: preferences.llm.temperature
              }
            : undefined
        });
        await get().ensureEpisodeWordsLoaded(script);
        await get().saveAiEpisode(script);
        void get().prewarmEpisodeVisuals(script.targetWordIds);
        return script;
      }

      if (!hasByok) {
        throw new Error(
          cloudOnline
            ? "请先登录云端账号（直接用服务器百炼模型），或在设置页「高级选项」中填写个人 API Key。"
            : "当前为离线模式，请联网登录后生成，或在设置页填写个人 API Key。"
        );
      }

      await get().loadChapterWords(chapterId);
      const allWords = get().getAllWords();
      const chapters = get().getChapters();
      const chapter = chapters.find((c) => c.id === chapterId) ?? chapters[0];
      const chapterWords = allWords.filter((w) => w.chapterId === chapter.id);
      const sourceWords = chapterWords.length >= 4 ? chapterWords : allWords;

      const { newWords, reviewWords } = pickWordsForEpisode({
        chapterWords: sourceWords,
        allWords,
        progressMap,
        newWordCount: 6,
        maxReviewCount: 2
      });

      const script = await byokStoryGenerator.generateEpisode(
        {
          chapterId: chapter.id,
          chapterTitle: `${chapter.titleZh} (${chapter.titleEn})`,
          genre,
          newWords,
          reviewWords,
          sceneCatalog: assetResolver.listPromptSceneCatalog(chapter.id),
          userCustomHook
        },
        preferences.llm
      );
      await get().saveAiEpisode(script);
      return script;
    },

    lookupAndAddWordToDb: async (rawWord, chapterId) => {
      const cleaned = rawWord.trim();
      if (!cleaned) throw new Error("请输入英文单词");
      const { cloudOnline, cloudUser } = get();
      if (!cloudOnline || !cloudUser) {
        throw new Error("请先登录云端账号，即可自动检索词义并写入后端词库。");
      }
      const res = await apiClient.lookupAndAddWord(cleaned, chapterId);
      const w = res.word;
      await storageRepo.upsertCustomWords([w]);
      const customWords = await storageRepo.listCustomWords();
      set((s) => {
        const nextByChapter = { ...s.cloudWordsByChapter };
        const bucket = nextByChapter[w.chapterId] ?? [];
        if (!bucket.some((x) => x.id === w.id)) {
          nextByChapter[w.chapterId] = [w, ...bucket];
        }
        return { customWords, cloudWordsByChapter: nextByChapter };
      });
      return { word: w, created: res.created };
    },

    loginCloud: async (identifier, password) => {
      const res = await apiClient.login(identifier, password);
      set({ cloudUser: res.user, cloudOnline: true });
      await get().syncWithCloud(true);
    },

    registerCloud: async (params) => {
      const res = await apiClient.register(params);
      set({ cloudUser: res.user, cloudOnline: true });
      await get().syncWithCloud(true);
    },

    logoutCloud: async () => {
      cancelDebouncedSync();
      await apiClient.logout();
      try {
        localStorage.removeItem(SYNC_CURSOR_KEY);
      } catch {
        // ignore
      }
      await storageRepo.clearUserData();
      _inFlightNewEpisodeIds.clear();
      _inFlightWordTouchedIds.clear();
      set((s) => ({
        cloudUser: null,
        lastSyncedAt: null,
        progressMap: {},
        dirtyWordIds: [],
        savedEpisodes: [],
        cloudEpisodes: s.cloudEpisodes.filter((ep) => ep.source === "builtin"),
        customWords: [],
        wordVisuals: {},
        visualLoadingIds: {},
        visualErrors: {},
        preferences: { ...DEFAULT_PREFERENCES, llm: { ...DEFAULT_PREFERENCES.llm } },
        stats: { ...DEFAULT_USER_STATS, completedEpisodeIds: [] }
      }));
    },

    flushDebouncedSync: async () => {
      const hadTimer = _debouncedSyncTimer !== null;
      cancelDebouncedSync();
      if (get().cloudUser && (hadTimer || get().dirtyWordIds.length > 0)) {
        await get().syncWithCloud(false);
      }
    },

    syncWithCloud: async (forceFull = false) => {
      const startState = get();
      if (!startState.cloudUser || startState.syncing) return;

      cancelDebouncedSync();
      set({ syncing: true });

      const sinceCursor = forceFull ? null : localStorage.getItem(SYNC_CURSOR_KEY);
      const isFullUpload = forceFull || !sinceCursor;
      const dirtySnapshot = Array.from(new Set(startState.dirtyWordIds));
      const wordProgressChanges = isFullUpload
        ? Object.values(startState.progressMap)
        : dirtySnapshot
            .map((id) => startState.progressMap[id])
            .filter((wp): wp is UserWordProgress => Boolean(wp));

      const completionsMap = startState.stats.episodeCompletions ?? {};
      const completedEpisodesPayload = startState.stats.completedEpisodeIds.map((id) => {
        const rec = completionsMap[id];
        return {
          episodeId: id,
          bestRank: rec?.bestRank ?? "A",
          bestAccuracy: rec?.bestAccuracy ?? 100,
          playCount: rec?.playCount ?? 1
        };
      });

      const prefsSeqAtStart = _prefsMutationSeq;
      _inFlightNewEpisodeIds = new Set<string>();
      _inFlightWordTouchedIds = new Set<string>();
      let needsFollowUpSync = false;

      try {
        const res = await apiClient.syncDelta({
          sinceCursor,
          wordProgressChanges,
          completedEpisodes: completedEpisodesPayload,
          customWords: startState.customWords,
          stats: startState.stats,
          preferences: startState.preferences
        });

        // Re-read LATEST store state after network round-trip to prevent overwriting in-flight actions
        const latest = get();
        if (!latest.cloudUser) {
          // User logged out while sync was in flight — discard response!
          return;
        }

        // 1. Merge wordProgress by newer timestamp (never clobber in-flight answers)
        const mergedProgress: Record<string, UserWordProgress> = { ...latest.progressMap };
        for (const serverWp of res.wordProgress) {
          const localWp = mergedProgress[serverWp.wordId];
          if (isNewerProgress(serverWp, localWp)) {
            mergedProgress[serverWp.wordId] = serverWp;
          }
        }

        // 2. Merge custom words & purge obsolete legacy w_custom_* records (and migrate progress keys)
        const serverCustomByLemma = new Map<string, VocabWord>();
        for (const w of res.customWords) {
          serverCustomByLemma.set(w.lemma.trim().toLowerCase(), w);
        }
        const obsoleteCustomWordIds: string[] = [];
        const obsoleteProgressIds: string[] = [];
        const legacyIdRemap = new Map<string, string>();

        const mergedCustomMap = new Map<string, VocabWord>();
        for (const w of res.customWords) mergedCustomMap.set(w.id, w);
        for (const w of latest.customWords) {
          if (mergedCustomMap.has(w.id)) continue;
          const canonical = serverCustomByLemma.get(w.lemma.trim().toLowerCase());
          if (w.id.startsWith("w_custom_") && canonical && canonical.id !== w.id) {
            obsoleteCustomWordIds.push(w.id);
            legacyIdRemap.set(w.id, canonical.id);
            continue;
          }
          mergedCustomMap.set(w.id, w);
        }
        const mergedCustom = Array.from(mergedCustomMap.values());

        // Migrate any local wordProgress stored under legacy w_custom_* onto canonical server ID
        for (const [legacyId, canonicalId] of legacyIdRemap.entries()) {
          const legacyProg = mergedProgress[legacyId];
          if (legacyProg) {
            const migrated: UserWordProgress = { ...legacyProg, wordId: canonicalId };
            if (isNewerProgress(migrated, mergedProgress[canonicalId])) {
              mergedProgress[canonicalId] = migrated;
            }
            delete mergedProgress[legacyId];
            obsoleteProgressIds.push(legacyId);
          }
        }

        // 3. Sync savedEpisodes & prune server-deleted AI episodes (preserving newly created in-flight episodes)
        const serverAiIds = new Set(res.savedEpisodes.map((ep) => ep.id));
        const deletedAiIds: string[] = [];
        const mergedSavedMap = new Map<string, EpisodeScript>();
        for (const ep of res.savedEpisodes) {
          mergedSavedMap.set(ep.id, ep);
        }
        for (const localEp of latest.savedEpisodes) {
          if (mergedSavedMap.has(localEp.id)) continue;
          if (localEp.source === "ai" && !_inFlightNewEpisodeIds.has(localEp.id) && !serverAiIds.has(localEp.id)) {
            deletedAiIds.push(localEp.id);
            continue;
          }
          mergedSavedMap.set(localEp.id, localEp);
        }
        const mergedSaved = Array.from(mergedSavedMap.values());

        // 4. Preserve in-flight preference edits if user tweaked settings during sync
        const prefsChangedInFlight = _prefsMutationSeq > prefsSeqAtStart;
        const mergedPrefs: UserPreferences = prefsChangedInFlight
          ? latest.preferences
          : {
              ...latest.preferences,
              ...res.preferences,
              llm: {
                ...latest.preferences.llm,
                ...(res.preferences.llm ?? {}),
                apiKey: latest.preferences.llm.apiKey
              }
            };

        // 5. Merge stats without regressing in-flight XP / review count / completion details
        const nextStats: UserStats = {
          ...latest.stats,
          ...res.stats,
          xp: Math.max(latest.stats.xp, res.stats.xp),
          streakDays: Math.max(latest.stats.streakDays, res.stats.streakDays),
          dailyWordsReviewed:
            latest.stats.lastActiveDate === res.stats.lastActiveDate
              ? Math.max(latest.stats.dailyWordsReviewed, res.stats.dailyWordsReviewed)
              : latest.stats.dailyWordsReviewed,
          completedEpisodeIds: Array.from(
            new Set([...latest.stats.completedEpisodeIds, ...res.completedEpisodeIds])
          ),
          episodeCompletions: latest.stats.episodeCompletions
        };

        // Compute remaining dirty word IDs: drop uploaded IDs unless modified again during flight
        const uploadedSet = new Set(wordProgressChanges.map((wp) => wp.wordId));
        const remainingDirty = Array.from(
          new Set(
            [
              ...latest.dirtyWordIds.filter((id) => !uploadedSet.has(id)),
              ...Array.from(_inFlightWordTouchedIds)
            ].map((id) => legacyIdRemap.get(id) ?? id)
          )
        );
        needsFollowUpSync = remainingDirty.length > 0 || prefsChangedInFlight;

        await Promise.all([
          storageRepo.deleteWordProgress(obsoleteProgressIds),
          storageRepo.deleteCustomWords(obsoleteCustomWordIds),
          storageRepo.upsertWordProgress(Object.values(mergedProgress)),
          storageRepo.upsertCustomWords(mergedCustom),
          storageRepo.saveStats(nextStats),
          storageRepo.savePreferences(mergedPrefs),
          ...res.savedEpisodes.map((ep) => storageRepo.saveGeneratedEpisode(ep)),
          ...deletedAiIds.map((id) => storageRepo.deleteSavedEpisode(id))
        ]);

        try {
          localStorage.setItem(SYNC_CURSOR_KEY, res.nextCursor);
        } catch {
          // ignore
        }

        const me = await apiClient.getMe().catch(() => latest.cloudUser);
        if (!get().cloudUser) return;

        const deletedAiSet = new Set(deletedAiIds);
        set((s) => ({
          progressMap: mergedProgress,
          dirtyWordIds: remainingDirty,
          customWords: mergedCustom,
          savedEpisodes: mergedSaved,
          cloudEpisodes: s.cloudEpisodes.filter((ep) => !deletedAiSet.has(ep.id)),
          stats: nextStats,
          preferences: mergedPrefs,
          cloudUser: me,
          lastSyncedAt: res.nextCursor
        }));
      } catch {
        // Offline or transient failure: keep dirtyWordIds intact for next sync attempt
      } finally {
        set({ syncing: false });
        if (needsFollowUpSync && get().cloudUser) {
          scheduleDebouncedSync(300);
        }
      }
    },

    applyEpisodeCompletion: async (report, updatedProgress) => {
      const state = get();
      const nextMap = { ...state.progressMap };
      const touchedIds: string[] = [];
      for (const rec of updatedProgress) {
        nextMap[rec.wordId] = rec;
        touchedIds.push(rec.wordId);
        if (state.syncing) _inFlightWordTouchedIds.add(rec.wordId);
      }

      const completedSet = new Set(state.stats.completedEpisodeIds);
      completedSet.add(report.episodeId);

      const prevCompletions = state.stats.episodeCompletions ?? {};
      const prevRec = prevCompletions[report.episodeId];
      const nextRec: EpisodeCompletionRecord = {
        bestRank:
          prevRec && RANK_ORDER[prevRec.bestRank] > RANK_ORDER[report.endingRank]
            ? prevRec.bestRank
            : report.endingRank,
        bestAccuracy: Math.max(prevRec?.bestAccuracy ?? 0, report.accuracyPercent),
        playCount: (prevRec?.playCount ?? 0) + 1
      };

      const nextStats: UserStats = {
        ...state.stats,
        xp: state.stats.xp + report.xpEarned,
        dailyWordsReviewed: state.stats.dailyWordsReviewed + report.wordsEncountered.length,
        lastActiveDate: getTodayKey(),
        completedEpisodeIds: Array.from(completedSet),
        episodeCompletions: {
          ...prevCompletions,
          [report.episodeId]: nextRec
        }
      };

      const nextDirty = Array.from(new Set([...state.dirtyWordIds, ...touchedIds]));
      set({ progressMap: nextMap, dirtyWordIds: nextDirty, stats: nextStats });
      await Promise.all([
        storageRepo.upsertWordProgress(updatedProgress),
        storageRepo.saveStats(nextStats)
      ]);
      if (get().cloudUser) void get().syncWithCloud(false);
    },

    manualMarkWord: async (wordId, override) => {
      const state = get();
      const existing = state.progressMap[wordId] ?? createInitialWordProgress(wordId);
      const updated = applyManualOverride(existing, override);
      const nextMap = { ...state.progressMap, [wordId]: updated };
      if (state.syncing) _inFlightWordTouchedIds.add(wordId);
      const nextDirty = Array.from(new Set([...state.dirtyWordIds, wordId]));
      set({ progressMap: nextMap, dirtyWordIds: nextDirty });
      await storageRepo.upsertWordProgress([updated]);
      if (get().cloudUser) {
        void apiClient.overrideWordStatus(wordId, override).catch(() => {});
      }
    },

    recordBossReviewAnswer: async (wordId, correct) => {
      const state = get();
      const existing = state.progressMap[wordId] ?? createInitialWordProgress(wordId);
      const updated = scheduleNextReview(existing, correct ? 3 : 1);
      const nextMap = { ...state.progressMap, [wordId]: updated };
      if (state.syncing) _inFlightWordTouchedIds.add(wordId);
      const nextDirty = Array.from(new Set([...state.dirtyWordIds, wordId]));
      const nextStats: UserStats = {
        ...state.stats,
        xp: state.stats.xp + (correct ? 15 : 3),
        dailyWordsReviewed: state.stats.dailyWordsReviewed + 1,
        lastActiveDate: getTodayKey()
      };
      set({ progressMap: nextMap, dirtyWordIds: nextDirty, stats: nextStats });
      await Promise.all([
        storageRepo.upsertWordProgress([updated]),
        storageRepo.saveStats(nextStats)
      ]);
      // Debounce rapid boss-battle answers into batched cloud syncs (3.5s)
      scheduleDebouncedSync(SYNC_DEBOUNCE_MS);
    },

    updatePreferences: async (patch) => {
      const current = get().preferences;
      const next: UserPreferences = {
        ...current,
        ...patch,
        llm: {
          ...current.llm,
          ...(patch.llm ?? {})
        }
      };
      _prefsMutationSeq += 1;
      set({ preferences: next });
      await storageRepo.savePreferences(next);
      // Debounce rapid slider / toggle adjustments (3.5s)
      scheduleDebouncedSync(SYNC_DEBOUNCE_MS);
    },

    saveAiEpisode: async (script) => {
      if (get().syncing) _inFlightNewEpisodeIds.add(script.id);
      await storageRepo.saveGeneratedEpisode(script);
      const savedEpisodes = await storageRepo.listSavedEpisodes();
      set({ savedEpisodes });
    },

    deleteAiEpisode: async (episodeId) => {
      await storageRepo.deleteSavedEpisode(episodeId);
      if (get().cloudUser) {
        void apiClient.deleteEpisode(episodeId).catch(() => {});
      }
      const savedEpisodes = await storageRepo.listSavedEpisodes();
      set((s) => ({
        savedEpisodes,
        cloudEpisodes: s.cloudEpisodes.filter((e) => e.id !== episodeId)
      }));
    },

    importCustomWords: async (rawText, chapterId) => {
      const parsed = parseCustomVocabImport(rawText, chapterId);
      if (!parsed.length) return 0;
      await storageRepo.upsertCustomWords(parsed);
      const customWords = await storageRepo.listCustomWords();
      set({ customWords });
      if (get().cloudUser) void get().syncWithCloud(false);
      return parsed.length;
    },

    addQuickGlossWord: async (params, chapterId) => {
      const cleanLemma = params.lemma.trim();
      if (!cleanLemma) return;
      const slug = cleanLemma
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      const rawPos = (params.pos ?? "n.").trim();
      const validPos: VocabWord["pos"] =
        rawPos === "v." || rawPos === "adj." || rawPos === "adv." || rawPos === "phr."
          ? rawPos
          : "n.";
      const word: VocabWord = {
        id: `w_custom_${slug}`,
        lemma: cleanLemma,
        phoneticUK: params.phonetic ?? "",
        pos: validPos,
        coreMeaningZh: params.zh?.trim() || params.en?.trim() || cleanLemma,
        englishCue: params.en?.trim() || `Collected from story reading (${cleanLemma})`,
        ieltsSynonyms: [],
        collocations: [],
        bandLevel: 6.5,
        chapterId
      };
      await storageRepo.upsertCustomWords([word]);
      const customWords = await storageRepo.listCustomWords();
      set({ customWords });
      if (get().cloudUser) void get().syncWithCloud(false);
    },

    exportBackupJson: async () => {
      const payload = await storageRepo.exportBackup();
      return JSON.stringify(payload, null, 2);
    },

    importBackupJson: async (rawJson, strategy) => {
      const payload = JSON.parse(rawJson) as BackupPayloadV1;
      await storageRepo.importBackup(payload, strategy);
      await get().bootstrap();
    }
  };
});
