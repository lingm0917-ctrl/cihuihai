import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient, loadStoredTokens, saveStoredTokens, type SyncDeltaPayload } from "../apiClient";
import { IndexedDbRepository, storageRepo } from "../indexedDbRepo";
import { HybridSpeechSynthesizer } from "../webSpeechTts";
import { BUILTIN_EPISODES } from "../../data/episodes/builtinEpisodes";
import { DEFAULT_PREFERENCES, DEFAULT_USER_STATS, type BackupPayloadV1 } from "../../domain/settings";
import { useAppStore } from "../../store/appStore";
import { verifyCapDist } from "../../../scripts/verify-cap-dist.mjs";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    }
  };
}

describe("Frontend security, sync consistency & packaging hardening", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "localStorage", {
      value: originalLocalStorage,
      configurable: true,
      writable: true
    });
    vi.restoreAllMocks();
  });

  it("apiClient concurrent 401 refresh does not replay stale refreshToken or clear new tokens", async () => {
    saveStoredTokens({ accessToken: "old_access", refreshToken: "old_refresh" });

    let refreshCalls = 0;
    let resolveSlow401!: () => void;
    const slow401Gate = new Promise<void>((resolve) => {
      resolveSlow401 = resolve;
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const auth = headers.get("Authorization");

      if (url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}")) as { refreshToken?: string };
        if (body.refreshToken === "old_refresh" && refreshCalls === 1) {
          return new Response(
            JSON.stringify({
              accessToken: "new_access",
              refreshToken: "new_refresh",
              tokenType: "bearer",
              expiresInSeconds: 900,
              user: {}
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ error: { code: "INVALID_REFRESH", message: "stale" } }), {
          status: 401
        });
      }

      if (url.endsWith("/auth/me")) {
        if (auth === "Bearer old_access") {
          return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "expired" } }), {
            status: 401
          });
        }
        if (auth === "Bearer new_access") {
          return new Response(JSON.stringify({ id: "u1", username: "alice" }), { status: 200 });
        }
      }

      if (url.endsWith("/episodes")) {
        if (auth === "Bearer old_access") {
          // Return 401 AFTER request #1 has already finished rotating tokens
          await slow401Gate;
          return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "expired" } }), {
            status: 401
          });
        }
        if (auth === "Bearer new_access") {
          return new Response(JSON.stringify([]), { status: 200 });
        }
      }

      return new Response("not found", { status: 404 });
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Launch both requests concurrently while both capture old_access/old_refresh
    const p1 = apiClient.getMe();
    const p2 = apiClient.fetchEpisodes();

    // Let p1 finish refreshing tokens first, then let p2 receive its delayed 401
    const me = await p1;
    expect(me.username).toBe("alice");
    expect(loadStoredTokens()).toEqual({ accessToken: "new_access", refreshToken: "new_refresh" });

    resolveSlow401();
    const eps = await p2;
    expect(eps).toEqual([]);

    // Refresh must have been called ONLY ONCE, and fresh tokens must remain intact!
    expect(refreshCalls).toBe(1);
    expect(loadStoredTokens()).toEqual({ accessToken: "new_access", refreshToken: "new_refresh" });
  });

  it("syncWithCloud preserves newer in-flight answers and cleans up server-deleted AI episodes", async () => {
    const staleAiEp = {
      ...BUILTIN_EPISODES[0],
      id: "ai_deleted_on_server",
      source: "ai" as const
    };
    const keptAiEp = {
      ...BUILTIN_EPISODES[0],
      id: "ai_kept_on_server",
      source: "ai" as const
    };
    await storageRepo.clearUserData();
    await storageRepo.saveGeneratedEpisode(staleAiEp);
    await storageRepo.saveGeneratedEpisode(keptAiEp);

    useAppStore.setState({
      cloudOnline: true,
      syncing: false,
      cloudUser: {
        id: "u1",
        username: "alice",
        email: null,
        role: "user",
        stats: { ...DEFAULT_USER_STATS },
        preferences: {},
        quota: {
          unlimited: false,
          dailyUsed: 0,
          dailyLimit: 5,
          monthlyUsed: 0,
          monthlyLimit: 60,
          dailyVisualUsed: 0,
          dailyVisualLimit: 5,
          defaultModel: "qwen-plus",
          serverLlmConfigured: true
        }
      },
      progressMap: {
        w_deplete: {
          wordId: "w_deplete",
          status: "learning",
          stability: 0.4,
          difficulty: 5.0,
          reps: 1,
          lapses: 0,
          dueAt: 1000,
          lastReviewedAt: 1000
        }
      },
      dirtyWordIds: ["w_deplete"],
      savedEpisodes: [staleAiEp, keptAiEp],
      stats: {
        ...DEFAULT_USER_STATS,
        completedEpisodeIds: ["ep_ch01_polar_survival"],
        episodeCompletions: {
          ep_ch01_polar_survival: { bestRank: "S", bestAccuracy: 96, playCount: 3 }
        }
      },
      preferences: { ...DEFAULT_PREFERENCES, speechRate: 0.95 }
    });

    let releaseSync!: () => void;
    const syncGate = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });

    const capturedPayloads: SyncDeltaPayload[] = [];
    vi.spyOn(apiClient, "syncDelta").mockImplementation(async (payload) => {
      capturedPayloads.push(payload);
      await syncGate;
      return {
        nextCursor: "2026-12-30T12:00:00+00:00",
        // Server echoes back the OLDER progress (lastReviewedAt: 1000)
        wordProgress: [
          {
            wordId: "w_deplete",
            status: "learning",
            stability: 0.4,
            difficulty: 5.0,
            reps: 1,
            lapses: 0,
            dueAt: 1000,
            lastReviewedAt: 1000
          }
        ],
        completedEpisodeIds: ["ep_ch01_polar_survival"],
        customWords: [],
        // Server deleted ai_deleted_on_server
        savedEpisodes: [keptAiEp],
        stats: { ...DEFAULT_USER_STATS, xp: 10, completedEpisodeIds: ["ep_ch01_polar_survival"] },
        preferences: { speechRate: 0.95 }
      };
    });
    vi.spyOn(apiClient, "getMe").mockResolvedValue(useAppStore.getState().cloudUser!);

    // Start sync
    const syncPromise = useAppStore.getState().syncWithCloud(true);

    // Wait a microtask so syncDelta is in flight, then record a NEWER answer and preference edit locally
    await Promise.resolve();
    const newerTs = Date.now() + 50_000;
    await useAppStore.getState().recordBossReviewAnswer("w_deplete", true);
    useAppStore.setState((s) => ({
      progressMap: {
        ...s.progressMap,
        w_deplete: { ...s.progressMap.w_deplete, lastReviewedAt: newerTs, reps: 5, status: "mastered" }
      }
    }));
    await useAppStore.getState().updatePreferences({ speechRate: 1.15 });

    releaseSync();
    await syncPromise;

    // 1. Real completion record was sent instead of hardcoded A/100/1
    expect(capturedPayloads[0]?.completedEpisodes).toEqual([
      { episodeId: "ep_ch01_polar_survival", bestRank: "S", bestAccuracy: 96, playCount: 3 }
    ]);

    // 2. Newer in-flight progress & preference edit MUST NOT be overwritten by stale server response
    const after = useAppStore.getState();
    expect(after.progressMap.w_deplete.reps).toBe(5);
    expect(after.progressMap.w_deplete.status).toBe("mastered");
    expect(after.preferences.speechRate).toBe(1.15);

    // 3. Server-deleted AI episode was pruned from store & storage
    expect(after.savedEpisodes.map((e) => e.id)).toEqual(["ai_kept_on_server"]);
    const storedEps = await storageRepo.listSavedEpisodes();
    expect(storedEps.map((e) => e.id)).toEqual(["ai_kept_on_server"]);

    // 4. Logout clears user state & storage cleanly
    vi.spyOn(apiClient, "logout").mockResolvedValue(undefined);
    await useAppStore.getState().logoutCloud();
    expect(useAppStore.getState().progressMap).toEqual({});
    expect(useAppStore.getState().savedEpisodes).toEqual([]);
    expect(await storageRepo.listSavedEpisodes()).toEqual([]);
  });

  it("importBackup rejects non-HTTPS llm.baseUrl and filters out invalid episodes", async () => {
    const repo = new IndexedDbRepository();

    // 1. Non-HTTPS baseUrl must be rejected
    const badUrlBackup: BackupPayloadV1 = {
      version: 1,
      exportedAt: Date.now(),
      wordProgress: [],
      savedEpisodes: [],
      customWords: [],
      stats: { ...DEFAULT_USER_STATS },
      settings: {
        ...DEFAULT_PREFERENCES,
        llm: { ...DEFAULT_PREFERENCES.llm, baseUrl: "http://127.0.0.1:8100/v1" }
      }
    };
    await expect(repo.importBackup(badUrlBackup, "overwrite")).rejects.toThrow(/https:\/\//i);

    // 2. Invalid episode scripts are filtered out while valid episodes and HTTPS settings import cleanly
    const brokenEp = {
      ...BUILTIN_EPISODES[0],
      id: "ep_broken_cycle",
      nodes: {
        n1: {
          id: "n1",
          type: "narration" as const,
          beats: [{ id: "b1", text: { bilingualMixed: "x", englishFull: "x" } }],
          nextNodeId: "n1"
        }
      },
      entryNodeId: "n1"
    };
    const validEp = { ...BUILTIN_EPISODES[0], id: "ep_valid_imported" };

    const mixedBackup: BackupPayloadV1 = {
      version: 1,
      exportedAt: Date.now(),
      wordProgress: [],
      savedEpisodes: [brokenEp, validEp],
      customWords: [],
      stats: { ...DEFAULT_USER_STATS, xp: 42 },
      settings: {
        ...DEFAULT_PREFERENCES,
        llm: { ...DEFAULT_PREFERENCES.llm, baseUrl: "https://api.deepseek.com/v1" }
      }
    };
    await repo.importBackup(mixedBackup, "overwrite");
    const saved = await repo.listSavedEpisodes();
    expect(saved.map((e) => e.id)).toEqual(["ep_valid_imported"]);
    const prefs = await repo.getPreferences();
    expect(prefs.llm.baseUrl).toBe("https://api.deepseek.com/v1");
  });

  it("verify-cap-dist.mjs blocks Workbox SW / missing API URL and passes valid Capacitor dist", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lexiquest_cap_verify_"));
    const distDir = path.join(tmpRoot, "dist");
    const assetsDir = path.join(distDir, "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><html></html>");

    try {
      // 1. Workbox SW must be rejected
      fs.writeFileSync(
        path.join(distDir, "sw.js"),
        "importScripts('workbox-abc123.js'); workbox.precaching.precacheAndRoute([]);"
      );
      fs.writeFileSync(
        path.join(assetsDir, "index-abc.js"),
        'const API="https://lexi.lifemuseum.xyz/api/v1";'
      );
      const badSw = verifyCapDist(distDir, { expectedApiBase: "https://lexi.lifemuseum.xyz/api/v1" });
      expect(badSw.ok).toBe(false);
      expect(badSw.errors.some((e) => /workbox/i.test(e))).toBe(true);

      // 2. Kill-switch SW without production API base must be rejected
      fs.writeFileSync(
        path.join(distDir, "sw.js"),
        'self.addEventListener("activate", () => self.registration.unregister());'
      );
      fs.writeFileSync(path.join(assetsDir, "index-abc.js"), 'const API="/api/v1";');
      const badApi = verifyCapDist(distDir, { expectedApiBase: "https://lexi.lifemuseum.xyz/api/v1" });
      expect(badApi.ok).toBe(false);

      // 3. Clean kill-switch SW + production HTTPS API base must pass
      fs.writeFileSync(
        path.join(assetsDir, "index-abc.js"),
        'const API="https://lexi.lifemuseum.xyz/api/v1";'
      );
      const good = verifyCapDist(distDir, { expectedApiBase: "https://lexi.lifemuseum.xyz/api/v1" });
      expect(good.ok).toBe(true);
      expect(good.errors).toEqual([]);
      expect(good.apiBaseFound).toBe("https://lexi.lifemuseum.xyz/api/v1");
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("logged-in TTS playback sends Bearer auth, refreshes on 401, and caches static media URL", async () => {
    saveStoredTokens({ accessToken: "expired_tts_tok", refreshToken: "valid_tts_ref" });

    class FakeAudio {
      preload = "";
      src = "";
      currentTime = 0;
      onplaying: (() => void) | null = null;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      loadCalls = 0;
      playCalls = 0;
      load() {
        this.loadCalls += 1;
      }
      pause() {}
      play() {
        this.playCalls += 1;
        this.onplaying?.();
        return Promise.resolve();
      }
    }

    const createdAudios: FakeAudio[] = [];
    const origWindow = (globalThis as Record<string, unknown>).window;
    const origAudio = (globalThis as Record<string, unknown>).Audio;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    (globalThis as Record<string, unknown>).window = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis)
    };
    (globalThis as Record<string, unknown>).Audio = class extends FakeAudio {
      constructor() {
        super();
        createdAudios.push(this);
      }
    };
    URL.createObjectURL = vi.fn(() => "blob:mock-tts-audio-1");
    URL.revokeObjectURL = vi.fn();

    let ttsFetchCount = 0;
    let refreshCount = 0;
    const authHeadersSeen: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.endsWith("/auth/refresh")) {
        refreshCount += 1;
        return new Response(
          JSON.stringify({
            accessToken: "fresh_tts_tok",
            refreshToken: "fresh_tts_ref",
            tokenType: "bearer",
            expiresInSeconds: 900,
            user: {}
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/tts/audio?")) {
        ttsFetchCount += 1;
        const auth = headers.get("Authorization") ?? "";
        authHeadersSeen.push(auth);
        if (auth === "Bearer expired_tts_tok") {
          return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "exp" } }), {
            status: 401
          });
        }
        if (auth === "Bearer fresh_tts_tok") {
          return new Response(new Uint8Array([73, 68, 51, 0, 1, 2, 3, 4]), {
            status: 200,
            headers: {
              "Content-Type": "audio/mpeg",
              "X-Lexi-Audio-Url": "/media/audio/sentences/en-GB_female/private123.mp3"
            }
          });
        }
      }
      return new Response("unexpected", { status: 404 });
    }) as unknown as typeof fetch;

    try {
      const synth = new HybridSpeechSynthesizer();
      synth.speakSentence(
        "Private AI episode dialogue line.",
        "en-GB",
        0.95,
        undefined,
        "female",
        "beat:private1"
      );

      // Wait for async 401 refresh -> retry -> Blob playback
      await vi.waitFor(() => {
        expect(synth.getState().status).toBe("playing");
      });
      expect(refreshCount).toBe(1);
      expect(ttsFetchCount).toBe(2);
      expect(authHeadersSeen).toEqual(["Bearer expired_tts_tok", "Bearer fresh_tts_tok"]);
      expect(createdAudios[0].src).toBe("blob:mock-tts-audio-1");
      expect(createdAudios[0].loadCalls).toBe(1);

      // End playback, then replay the SAME sentence -> must hit cached static URL synchronously with 0 fetches!
      createdAudios[0].onended?.();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-tts-audio-1");

      synth.speakSentence(
        "Private AI episode dialogue line.",
        "en-GB",
        0.95,
        undefined,
        "female",
        "beat:private1"
      );
      expect(ttsFetchCount).toBe(2);
      expect(createdAudios[0].src).toContain("/media/audio/sentences/en-GB_female/private123.mp3");
      expect(synth.getState().status).toBe("playing");
    } finally {
      (globalThis as Record<string, unknown>).window = origWindow;
      (globalThis as Record<string, unknown>).Audio = origAudio;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it("syncWithCloud deletes superseded w_custom_* from storage so cold bootstrap never resurrects duplicates", async () => {
    await storageRepo.clearUserData();

    const legacyWord = {
      id: "w_custom_ephemeral",
      lemma: "ephemeral",
      phoneticUK: "",
      pos: "adj." as const,
      coreMeaningZh: "短暂的",
      englishCue: "Lasting briefly",
      ieltsSynonyms: [],
      collocations: [],
      bandLevel: 7.0 as const,
      chapterId: "ch01_nature_geography"
    };
    const canonicalWord = {
      ...legacyWord,
      id: "w_u_u1_ephemeral"
    };
    const legacyProg = {
      wordId: "w_custom_ephemeral",
      status: "review" as const,
      stability: 3.0,
      difficulty: 4.5,
      reps: 2,
      lapses: 0,
      dueAt: 1900000000000,
      lastReviewedAt: 1760000000000
    };

    await storageRepo.upsertCustomWords([legacyWord]);
    await storageRepo.upsertWordProgress([legacyProg]);

    useAppStore.setState({
      cloudOnline: true,
      syncing: false,
      cloudUser: {
        id: "u1",
        username: "alice",
        email: null,
        role: "user",
        stats: { ...DEFAULT_USER_STATS },
        preferences: {},
        quota: {
          unlimited: false,
          dailyUsed: 0,
          dailyLimit: 5,
          monthlyUsed: 0,
          monthlyLimit: 60,
          dailyVisualUsed: 0,
          dailyVisualLimit: 5,
          defaultModel: "qwen-plus",
          serverLlmConfigured: true
        }
      },
      customWords: [legacyWord],
      progressMap: { [legacyWord.id]: legacyProg },
      dirtyWordIds: [legacyWord.id],
      savedEpisodes: [],
      stats: { ...DEFAULT_USER_STATS },
      preferences: { ...DEFAULT_PREFERENCES }
    });

    vi.spyOn(apiClient, "syncDelta").mockResolvedValue({
      nextCursor: "2026-12-30T12:10:00+00:00",
      wordProgress: [],
      completedEpisodeIds: [],
      customWords: [canonicalWord],
      savedEpisodes: [],
      stats: { ...DEFAULT_USER_STATS },
      preferences: {}
    });
    vi.spyOn(apiClient, "getMe").mockResolvedValue(useAppStore.getState().cloudUser!);

    await useAppStore.getState().syncWithCloud(true);

    // 1. Storage must contain ONLY canonical w_u_u1_ephemeral and migrated progress (no legacy w_custom_ephemeral)
    const storedWords = await storageRepo.listCustomWords();
    expect(storedWords.map((w) => w.id)).toEqual(["w_u_u1_ephemeral"]);
    const storedProg = await storageRepo.getWordProgressMap();
    expect(storedProg["w_custom_ephemeral"]).toBeUndefined();
    expect(storedProg["w_u_u1_ephemeral"]?.reps).toBe(2);

    // 2. Simulate cold start bootstrap() offline -> legacy w_custom_ephemeral MUST NOT resurrect
    vi.spyOn(apiClient, "fetchCatalogBootstrap").mockRejectedValue(new Error("offline"));
    useAppStore.setState({ initialized: false, customWords: [], progressMap: {} });
    await useAppStore.getState().bootstrap();

    expect(useAppStore.getState().customWords.map((w) => w.id)).toEqual(["w_u_u1_ephemeral"]);
    expect(useAppStore.getState().progressMap["w_custom_ephemeral"]).toBeUndefined();
    expect(useAppStore.getState().progressMap["w_u_u1_ephemeral"]?.reps).toBe(2);
  });

  it("generateWordVisual reconciles exact dailyVisualUsed via getMe instead of blind +1", async () => {
    const baseUser = {
      id: "u1",
      username: "alice",
      email: null,
      role: "user",
      stats: { ...DEFAULT_USER_STATS },
      preferences: {},
      quota: {
        unlimited: false,
        dailyUsed: 0,
        dailyLimit: 5,
        monthlyUsed: 0,
        monthlyLimit: 60,
        dailyVisualUsed: 0,
        dailyVisualLimit: 5,
        defaultModel: "qwen-plus",
        serverLlmConfigured: true
      }
    };
    useAppStore.setState({
      cloudOnline: true,
      cloudUser: baseUser,
      wordVisuals: {},
      visualLoadingIds: {},
      visualErrors: {}
    });

    vi.spyOn(apiClient, "generateWordVisual").mockResolvedValue({
      wordId: "w_deplete",
      status: "ready",
      kind: "wanx_dk",
      imageUrl: "/media/words/w_deplete.webp"
    });
    // Server reports dailyVisualUsed is still 0 (e.g. hit shared cache generated by another user)
    vi.spyOn(apiClient, "getMe").mockResolvedValue(baseUser);

    await useAppStore.getState().generateWordVisual("w_deplete");
    expect(useAppStore.getState().wordVisuals["w_deplete"]?.status).toBe("ready");
    expect(useAppStore.getState().cloudUser?.quota.dailyVisualUsed).toBe(0);
  });
});
