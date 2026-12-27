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

interface AppStoreState {
  initialized: boolean;
  activeTab: AppTab;
  activeBook: BookSource;
  lexiconChapterJump: string | null;
  progressMap: Record<string, UserWordProgress>;
  savedEpisodes: EpisodeScript[];
  cloudEpisodes: EpisodeScript[];
  customWords: VocabWord[];
  cloudWordsByChapter: Record<string, VocabWord[]>;
  cloudChapters: CloudChapter[] | null;
  wordVisuals: Record<string, WordVisualPayload>;
  visualLoadingIds: Record<string, boolean>;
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

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  activeTab: "map",
  activeBook: "ielts_22",
  lexiconChapterJump: null,
  progressMap: {},
  savedEpisodes: [],
  cloudEpisodes: [],
  customWords: [],
  cloudWordsByChapter: {},
  cloudChapters: null,
  wordVisuals: {},
  visualLoadingIds: {},
  preferences: { ...DEFAULT_PREFERENCES },
  stats: { ...DEFAULT_USER_STATS },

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
    // Collect every wordId referenced by this episode (target, review, and inline {{v:id|...}} tokens)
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

    // 1. Load this episode's chapter words from cloud
    if (episode.chapterId) {
      await get().loadChapterWords(episode.chapterId);
    }

    // 2. Fetch any remaining cross-chapter review words by exact IDs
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

  prewarmEpisodeVisuals: async (wordIds) => {
    if (!get().cloudOnline) return;
    const { wordVisuals, visualLoadingIds } = get();
    const missing = Array.from(new Set(wordIds.filter(Boolean)))
      .filter((id) => wordVisuals[id]?.status !== "ready" && !visualLoadingIds[id])
      .slice(0, 10);
    if (!missing.length) return;

    set((s) => {
      const nextLoading = { ...s.visualLoadingIds };
      for (const id of missing) nextLoading[id] = true;
      return { visualLoadingIds: nextLoading };
    });

    try {
      const res = await apiClient.prewarmWordVisuals(missing);
      set((s) => ({
        wordVisuals: { ...s.wordVisuals, ...res.visuals }
      }));
    } catch {
      // Non-fatal: individual word taps can retry on demand
    } finally {
      set((s) => {
        const nextLoading = { ...s.visualLoadingIds };
        for (const id of missing) delete nextLoading[id];
        return { visualLoadingIds: nextLoading };
      });
    }
  },

  ensureWordVisual: async (wordId) => {
    if (!wordId || !get().cloudOnline) return null;
    const existing = get().wordVisuals[wordId];
    if (existing?.status === "ready") return existing;
    if (get().visualLoadingIds[wordId]) return null;

    set((s) => ({ visualLoadingIds: { ...s.visualLoadingIds, [wordId]: true } }));
    try {
      const cached = await apiClient.fetchWordVisual(wordId);
      if (cached.status === "ready") {
        set((s) => ({ wordVisuals: { ...s.wordVisuals, [wordId]: cached } }));
        return cached;
      }
      const generated = await apiClient.generateWordVisual(wordId);
      set((s) => ({ wordVisuals: { ...s.wordVisuals, [wordId]: generated } }));
      return generated;
    } catch {
      return null;
    } finally {
      set((s) => {
        const nextLoading = { ...s.visualLoadingIds };
        delete nextLoading[wordId];
        return { visualLoadingIds: nextLoading };
      });
    }
  },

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
    await apiClient.logout();
    try {
      localStorage.removeItem(SYNC_CURSOR_KEY);
    } catch {
      // ignore
    }
    set({ cloudUser: null, lastSyncedAt: null });
  },

  syncWithCloud: async (forceFull = false) => {
    const state = get();
    if (!state.cloudUser || state.syncing) return;
    set({ syncing: true });
    try {
      const sinceCursor = forceFull ? null : localStorage.getItem(SYNC_CURSOR_KEY);
      const res = await apiClient.syncDelta({
        sinceCursor,
        wordProgressChanges: Object.values(state.progressMap),
        completedEpisodes: state.stats.completedEpisodeIds.map((id) => ({
          episodeId: id,
          bestRank: "A",
          bestAccuracy: 100,
          playCount: 1
        })),
        customWords: state.customWords,
        stats: state.stats,
        preferences: state.preferences
      });

      const mergedProgress = { ...state.progressMap };
      for (const wp of res.wordProgress) {
        mergedProgress[wp.wordId] = wp;
      }

      const mergedCustomMap = new Map<string, VocabWord>();
      for (const w of state.customWords) mergedCustomMap.set(w.id, w);
      for (const w of res.customWords) mergedCustomMap.set(w.id, w);
      const mergedCustom = Array.from(mergedCustomMap.values());

      const mergedSavedMap = new Map<string, EpisodeScript>();
      for (const ep of state.savedEpisodes) mergedSavedMap.set(ep.id, ep);
      for (const ep of res.savedEpisodes) mergedSavedMap.set(ep.id, ep);
      const mergedSaved = Array.from(mergedSavedMap.values());

      const mergedPrefs: UserPreferences = {
        ...state.preferences,
        ...res.preferences,
        llm: {
          ...state.preferences.llm,
          ...(res.preferences.llm ?? {}),
          // Always keep local BYOK key intact
          apiKey: state.preferences.llm.apiKey
        }
      };

      const nextStats: UserStats = {
        ...state.stats,
        ...res.stats,
        completedEpisodeIds: Array.from(
          new Set([...state.stats.completedEpisodeIds, ...res.completedEpisodeIds])
        )
      };

      await Promise.all([
        storageRepo.upsertWordProgress(Object.values(mergedProgress)),
        storageRepo.upsertCustomWords(mergedCustom),
        storageRepo.saveStats(nextStats),
        storageRepo.savePreferences(mergedPrefs),
        ...res.savedEpisodes.map((ep) => storageRepo.saveGeneratedEpisode(ep))
      ]);

      try {
        localStorage.setItem(SYNC_CURSOR_KEY, res.nextCursor);
      } catch {
        // ignore
      }

      const me = await apiClient.getMe().catch(() => state.cloudUser);
      set({
        progressMap: mergedProgress,
        customWords: mergedCustom,
        savedEpisodes: mergedSaved,
        stats: nextStats,
        preferences: mergedPrefs,
        cloudUser: me,
        lastSyncedAt: res.nextCursor
      });
    } catch {
      // Offline or transient failure: stay resilient locally
    } finally {
      set({ syncing: false });
    }
  },

  applyEpisodeCompletion: async (report, updatedProgress) => {
    const state = get();
    const nextMap = { ...state.progressMap };
    for (const rec of updatedProgress) {
      nextMap[rec.wordId] = rec;
    }

    const completedSet = new Set(state.stats.completedEpisodeIds);
    completedSet.add(report.episodeId);

    const nextStats: UserStats = {
      ...state.stats,
      xp: state.stats.xp + report.xpEarned,
      dailyWordsReviewed: state.stats.dailyWordsReviewed + report.wordsEncountered.length,
      lastActiveDate: getTodayKey(),
      completedEpisodeIds: Array.from(completedSet)
    };

    set({ progressMap: nextMap, stats: nextStats });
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
    set({ progressMap: nextMap });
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
    const nextStats: UserStats = {
      ...state.stats,
      xp: state.stats.xp + (correct ? 15 : 3),
      dailyWordsReviewed: state.stats.dailyWordsReviewed + 1,
      lastActiveDate: getTodayKey()
    };
    set({ progressMap: nextMap, stats: nextStats });
    await Promise.all([
      storageRepo.upsertWordProgress([updated]),
      storageRepo.saveStats(nextStats)
    ]);
    if (get().cloudUser) void get().syncWithCloud(false);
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
    set({ preferences: next });
    await storageRepo.savePreferences(next);
    if (get().cloudUser) void get().syncWithCloud(false);
  },

  saveAiEpisode: async (script) => {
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
}));
