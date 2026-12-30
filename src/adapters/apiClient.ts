import type { UserPreferences, UserStats } from "../domain/settings";
import type { EpisodeScript } from "../domain/story";
import type { BookSource, StoryGenre, UserWordProgress, VocabWord } from "../domain/vocab";
import { API_BASE } from "./mediaUrl";

const AUTH_STORAGE_KEY = "lexiquest_auth_tokens_v1";

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AiQuotaInfo {
  unlimited: boolean;
  dailyUsed: number;
  dailyLimit: number;
  monthlyUsed: number;
  monthlyLimit: number;
  dailyVisualUsed?: number;
  dailyVisualLimit?: number;
  defaultModel: string;
  serverLlmConfigured: boolean;
}

export interface CloudUserProfile {
  id: string;
  username: string;
  email: string | null;
  role: string;
  stats: UserStats;
  preferences: Partial<UserPreferences>;
  quota: AiQuotaInfo;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresInSeconds: number;
  user: CloudUserProfile;
}

export interface CloudChapter {
  id: string;
  order: number;
  bookSource?: BookSource;
  titleZh: string;
  titleEn: string;
  subtitleGenre: string;
  coverSceneKey: string;
  recommendedGenres: StoryGenre[];
  themeAccent: string;
  wordCount: number;
  playable: boolean;
}

export interface CloudSceneAsset {
  key: string;
  chapterId: string;
  url: string;
  promptSummary: string;
  moodAffinity: "neutral" | "tense" | "clue" | "relief";
  fallbackGradient: string;
}

export interface WordVisualPayload {
  wordId: string;
  status: "ready" | "missing";
  kind?: "dk_spot" | "dk_plate" | "wanx_dk" | "text_only" | null;
  imageUrl?: string | null;
  plateUrl?: string | null;
  dkTitle?: string | null;
  mnemonicCaption?: string | null;
  sceneConcept?: string | null;
}

export interface WordLookupAndAddResult {
  word: VocabWord;
  created: boolean;
  source: string;
}

export interface WordGraphPayload {
  wordId: string;
  synonyms: string[];
  antonyms: string[];
  wordFamily: string[];
  collocations: string[];
  dkSceneTitle?: string | null;
  dkScenePeers: VocabWord[];
  hydratedWords: VocabWord[];
}

export interface CatalogBootstrapPayload {
  catalogVersion: string;
  registrationMode: "open" | "invite_only";
  chapters: CloudChapter[];
  scenes: CloudSceneAsset[];
}

export interface SyncDeltaPayload {
  sinceCursor: string | null;
  wordProgressChanges: UserWordProgress[];
  completedEpisodes: Array<{
    episodeId: string;
    bestRank: "S" | "A" | "B";
    bestAccuracy: number;
    playCount: number;
  }>;
  customWords: VocabWord[];
  stats?: UserStats;
  preferences?: UserPreferences;
}

export interface SyncDeltaResult {
  nextCursor: string;
  wordProgress: UserWordProgress[];
  completedEpisodeIds: string[];
  customWords: VocabWord[];
  savedEpisodes: EpisodeScript[];
  stats: UserStats;
  preferences: Partial<UserPreferences>;
}

export function loadStoredTokens(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthTokens;
    return parsed.accessToken && parsed.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStoredTokens(tokens: AuthTokens | null): void {
  try {
    if (!tokens) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(tokens));
    }
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

class ApiClient {
  private refreshPromise: Promise<AuthTokens | null> | null = null;

  private async fetchWithAuthRetry(
    path: string,
    options: RequestInit & { auth?: boolean; retryOn401?: boolean; jsonContentType?: boolean } = {}
  ): Promise<Response> {
    const {
      auth = false,
      retryOn401 = true,
      jsonContentType = true,
      headers: extraHeaders,
      ...rest
    } = options;
    const headers = new Headers(extraHeaders);
    if (jsonContentType && !(rest.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const tokens = loadStoredTokens();
    if (auth && tokens?.accessToken) {
      headers.set("Authorization", `Bearer ${tokens.accessToken}`);
    } else if (!auth && tokens?.accessToken) {
      // Optional auth endpoints (catalog/episodes) benefit from merging user's custom items
      headers.set("Authorization", `Bearer ${tokens.accessToken}`);
    }

    const res = await fetch(`${API_BASE}${path}`, { ...rest, headers });

    if (res.status === 401 && retryOn401 && tokens?.refreshToken) {
      // Check if another concurrent request already rotated tokens in storage
      const latestTokens = loadStoredTokens();
      if (latestTokens?.accessToken && latestTokens.accessToken !== tokens.accessToken) {
        return this.fetchWithAuthRetry(path, { ...options, retryOn401: false });
      }
      const nextTokens = await this.refreshTokens(
        latestTokens?.refreshToken || tokens.refreshToken
      );
      if (nextTokens) {
        return this.fetchWithAuthRetry(path, { ...options, retryOn401: false });
      }
      // Only clear storage if tokens were NOT concurrently updated to a newer pair
      const afterFailTokens = loadStoredTokens();
      if (!afterFailTokens || afterFailTokens.refreshToken === tokens.refreshToken) {
        saveStoredTokens(null);
      }
    }

    return res;
  }

  private async request<T>(
    path: string,
    options: RequestInit & { auth?: boolean; retryOn401?: boolean } = {}
  ): Promise<T> {
    const res = await this.fetchWithAuthRetry(path, { ...options, jsonContentType: true });

    if (!res.ok) {
      let message = `请求失败 (${res.status})`;
      let code = `HTTP_${res.status}`;
      try {
        const body = (await res.json()) as { error?: { code?: string; message?: string } };
        if (body.error?.message) message = body.error.message;
        if (body.error?.code) code = body.error.code;
      } catch {
        // fallback message
      }
      const err = new Error(message) as Error & { code?: string; status?: number };
      err.code = code;
      err.status = res.status;
      throw err;
    }

    return (await res.json()) as T;
  }

  private async refreshTokens(refreshToken: string): Promise<AuthTokens | null> {
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        try {
          const res = await fetch(`${API_BASE}/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken })
          });
          if (!res.ok) return null;
          const data = (await res.json()) as AuthResponse;
          const next = { accessToken: data.accessToken, refreshToken: data.refreshToken };
          saveStoredTokens(next);
          return next;
        } catch {
          return null;
        } finally {
          this.refreshPromise = null;
        }
      })();
    }
    return this.refreshPromise;
  }

  async checkHealth(): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/health`);
      return res.ok;
    } catch {
      return false;
    }
  }

  async register(params: {
    username: string;
    password: string;
    email?: string;
    inviteCode?: string;
  }): Promise<AuthResponse> {
    const data = await this.request<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        ...params,
        deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 80) : "web"
      }),
      retryOn401: false
    });
    saveStoredTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return data;
  }

  async login(identifier: string, password: string): Promise<AuthResponse> {
    const data = await this.request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        identifier,
        password,
        deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 80) : "web"
      }),
      retryOn401: false
    });
    saveStoredTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    return data;
  }

  async logout(): Promise<void> {
    const tokens = loadStoredTokens();
    try {
      if (tokens) {
        await this.request("/auth/logout", {
          method: "POST",
          auth: true,
          retryOn401: false,
          body: JSON.stringify({ refreshToken: tokens.refreshToken })
        });
      }
    } catch {
      // Ignore network failure during logout
    } finally {
      saveStoredTokens(null);
    }
  }

  getMe(): Promise<CloudUserProfile> {
    return this.request<CloudUserProfile>("/auth/me", { auth: true });
  }

  fetchCatalogBootstrap(): Promise<CatalogBootstrapPayload> {
    return this.request<CatalogBootstrapPayload>("/catalog/bootstrap");
  }

  fetchChapterWords(chapterId: string): Promise<VocabWord[]> {
    return this.request<VocabWord[]>(`/chapters/${encodeURIComponent(chapterId)}/words?limit=1000`);
  }

  fetchAllWords(limit = 500, offset = 0): Promise<VocabWord[]> {
    return this.request<VocabWord[]>(`/words?limit=${limit}&offset=${offset}`);
  }

  searchWords(params: {
    book?: BookSource;
    chapterId?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }): Promise<VocabWord[]> {
    const sp = new URLSearchParams();
    if (params.book) sp.set("book", params.book);
    if (params.chapterId) sp.set("chapterId", params.chapterId);
    if (params.q?.trim()) sp.set("q", params.q.trim());
    sp.set("limit", String(params.limit ?? 50));
    sp.set("offset", String(params.offset ?? 0));
    return this.request<VocabWord[]>(`/words?${sp.toString()}`);
  }

  fetchWordsByIds(ids: string[]): Promise<VocabWord[]> {
    const unique = Array.from(new Set(ids.map((x) => x.trim()).filter(Boolean))).slice(0, 100);
    if (!unique.length) return Promise.resolve([]);
    return this.request<VocabWord[]>(
      `/words?ids=${encodeURIComponent(unique.join(","))}&limit=${unique.length}`
    );
  }

  fetchWordGraph(wordId: string): Promise<WordGraphPayload> {
    return this.request<WordGraphPayload>(`/words/${encodeURIComponent(wordId)}/graph`);
  }

  fetchEpisodes(chapterId?: string): Promise<EpisodeScript[]> {
    const q = chapterId ? `?chapterId=${encodeURIComponent(chapterId)}` : "";
    return this.request<EpisodeScript[]>(`/episodes${q}`);
  }

  syncDelta(payload: SyncDeltaPayload): Promise<SyncDeltaResult> {
    return this.request<SyncDeltaResult>("/sync/delta", {
      method: "POST",
      auth: true,
      body: JSON.stringify(payload)
    });
  }

  overrideWordStatus(wordId: string, override: "slashed" | "hard"): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/words/${encodeURIComponent(wordId)}/override`, {
      method: "PUT",
      auth: true,
      body: JSON.stringify({ override })
    });
  }

  generateAiEpisode(params: {
    chapterId: string;
    genre: StoryGenre;
    userCustomHook?: string;
    byok?: { baseUrl: string; apiKey: string; model: string; temperature?: number };
  }): Promise<EpisodeScript> {
    return this.request<EpisodeScript>("/ai/generate-episode", {
      method: "POST",
      auth: true,
      body: JSON.stringify(params)
    });
  }

  deleteEpisode(episodeId: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/episodes/${encodeURIComponent(episodeId)}`, {
      method: "DELETE",
      auth: true
    });
  }

  fetchServerGloss(word: string): Promise<{
    surface: string;
    lemma: string;
    pos: string;
    zh?: string;
    en?: string;
    phonetic?: string;
    source: string;
    ieltsSynonyms: string[];
    visual?: WordVisualPayload | null;
  }> {
    return this.request(`/gloss/${encodeURIComponent(word)}`);
  }

  lookupAndAddWord(word: string, chapterId?: string): Promise<WordLookupAndAddResult> {
    return this.request<WordLookupAndAddResult>("/words/lookup-and-add", {
      method: "POST",
      auth: true,
      body: JSON.stringify({ word, chapterId })
    });
  }

  fetchWordVisual(wordId: string): Promise<WordVisualPayload> {
    return this.request<WordVisualPayload>(`/words/${encodeURIComponent(wordId)}/visual`);
  }

  generateWordVisual(wordId: string): Promise<WordVisualPayload> {
    return this.request<WordVisualPayload>(`/words/${encodeURIComponent(wordId)}/visual/generate`, {
      method: "POST",
      auth: true
    });
  }

  fetchWordVisualsBatch(
    wordIds: string[]
  ): Promise<{ visuals: Record<string, WordVisualPayload> }> {
    return this.request<{ visuals: Record<string, WordVisualPayload> }>("/words/visuals/batch", {
      method: "POST",
      body: JSON.stringify({ wordIds: wordIds.slice(0, 12) })
    });
  }

  prewarmWordVisuals(
    wordIds: string[],
    generate = false
  ): Promise<{ visuals: Record<string, WordVisualPayload> }> {
    return this.request<{ visuals: Record<string, WordVisualPayload> }>("/words/visuals/prewarm", {
      method: "POST",
      auth: generate,
      body: JSON.stringify({ wordIds: wordIds.slice(0, 12), generate })
    });
  }

  prewarmTts(params: {
    items: Array<{ text: string; kind: "word" | "sentence" }>;
    accent: "en-GB" | "en-US";
    voice: "female" | "male";
    rate: number;
  }): Promise<{ urls: Record<string, string> }> {
    return this.request<{ urls: Record<string, string> }>("/tts/prewarm", {
      method: "POST",
      auth: true,
      body: JSON.stringify(params)
    });
  }

  async fetchTtsAudio(params: {
    text: string;
    kind: "word" | "sentence";
    accent: "en-GB" | "en-US";
    voice: "female" | "male";
    rate: number;
  }): Promise<{ blob: Blob; mediaUrl: string | null }> {
    const query =
      `/tts/audio?text=${encodeURIComponent(params.text)}` +
      `&kind=${params.kind}` +
      `&accent=${encodeURIComponent(params.accent)}` +
      `&voice=${encodeURIComponent(params.voice)}` +
      `&rate=${params.rate.toFixed(2)}`;
    const res = await this.fetchWithAuthRetry(query, {
      method: "GET",
      auth: true,
      jsonContentType: false
    });
    if (!res.ok) {
      const err = new Error(`TTS 请求失败 (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const mediaUrl = res.headers.get("X-Lexi-Audio-Url");
    const blob = await res.blob();
    return { blob, mediaUrl };
  }
}

export const apiClient = new ApiClient();
