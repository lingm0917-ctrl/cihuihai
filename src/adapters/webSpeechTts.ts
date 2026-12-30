import { useSyncExternalStore } from "react";
import type { Accent, VoiceGender } from "../domain/settings";
import type { VocabWord } from "../domain/vocab";
import { stripVocabMarkup } from "../engine/markupParser";
import { apiClient, loadStoredTokens } from "./apiClient";
import { API_BASE, resolveMediaUrl } from "./mediaUrl";

export interface AudioPlaybackState {
  status: "idle" | "loading" | "playing" | "error";
  activeKey: string | null;
  engine: "cloud" | "browser" | null;
  errorMessage?: string;
}

export interface ISpeechSynthesizer {
  isSupported(): boolean;
  getState(): AudioPlaybackState;
  subscribe(listener: () => void): () => void;
  speakWord(
    word: string,
    accent: Accent,
    rate?: number,
    voice?: VoiceGender,
    key?: string
  ): void;
  speakSentence(
    rawEnglishText: string,
    accent: Accent,
    rate?: number,
    wordMap?: Record<string, VocabWord>,
    voice?: VoiceGender,
    key?: string
  ): void;
  prewarmWords(words: string[], accent: Accent, voice?: VoiceGender, rate?: number): Promise<void>;
  stop(): void;
}

/**
 * Cloud-first Hybrid Speech Synthesizer:
 * 1. Primary path:
 *    - Prewarmed / already-resolved static `/media/audio/*.mp3` URL -> instant synchronous playback.
 *    - Logged-in user on cache miss -> authenticated `apiClient.fetchTtsAudio` (carries Bearer token
 *      with automatic singleflight 401 token refresh) -> plays Blob URL & caches static media URL.
 *    - Anonymous guest -> direct `/api/v1/tts/audio` URL (works for cached audio, official bank,
 *      public episodes, and whitelisted audition sentence).
 * 2. Offline fallback: browser `window.speechSynthesis` when offline or unreachable.
 */
export class HybridSpeechSynthesizer implements ISpeechSynthesizer {
  private state: AudioPlaybackState = {
    status: "idle",
    activeKey: null,
    engine: null
  };
  private listeners = new Set<() => void>();
  private audioEl: HTMLAudioElement | null = null;
  private prewarmedUrls = new Map<string, string>();
  private activeBlobUrl: string | null = null;
  private playSeq = 0;
  private errorTimer: number | null = null;

  isSupported(): boolean {
    return typeof window !== "undefined";
  }

  getState = (): AudioPlaybackState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(next: AudioPlaybackState): void {
    this.state = next;
    for (const fn of this.listeners) fn();
  }

  private clearErrorTimer(): void {
    if (this.errorTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.errorTimer);
      this.errorTimer = null;
    }
  }

  private revokeActiveBlobUrl(): void {
    if (this.activeBlobUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      try {
        URL.revokeObjectURL(this.activeBlobUrl);
      } catch {
        // ignore
      }
    }
    this.activeBlobUrl = null;
  }

  private getAudioElement(): HTMLAudioElement | null {
    if (typeof window === "undefined" || typeof Audio === "undefined") return null;
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = "auto";
    }
    return this.audioEl;
  }

  private cacheMapKey(
    kind: "word" | "sentence",
    text: string,
    accent: Accent,
    voice: VoiceGender,
    rate = 0.95
  ): string {
    const qRate = Math.round(Math.max(0.75, Math.min(1.25, rate)) * 20) / 20;
    const rateTag =
      kind === "word" && (qRate === 0.9 || qRate === 0.95 || qRate === 1.0)
        ? "std"
        : `r${Math.round(qRate * 100)}`;
    return `${kind}|${accent}|${voice}|${rateTag}|${text.trim().toLowerCase()}`;
  }

  speakWord(
    word: string,
    accent: Accent,
    rate = 0.95,
    voice: VoiceGender = "female",
    key?: string
  ): void {
    const clean = word.trim();
    if (!clean) return;
    const itemKey = key ?? `word:${clean.toLowerCase()}`;
    this.playHybrid(clean, "word", accent, voice, rate, itemKey);
  }

  speakSentence(
    rawEnglishText: string,
    accent: Accent,
    rate = 0.95,
    wordMap?: Record<string, VocabWord>,
    voice: VoiceGender = "female",
    key?: string
  ): void {
    const clean = stripVocabMarkup(rawEnglishText, wordMap).trim();
    if (!clean) return;
    const itemKey = key ?? `sent:${clean.slice(0, 32)}`;
    this.playHybrid(clean, "sentence", accent, voice, rate, itemKey);
  }

  async prewarmWords(
    words: string[],
    accent: Accent,
    voice: VoiceGender = "female",
    rate = 0.95
  ): Promise<void> {
    if (typeof window === "undefined" || !words.length) return;
    const tokens = loadStoredTokens();
    if (!tokens?.accessToken) return;

    const uncached = words
      .map((w) => w.trim())
      .filter((w) => w && !this.prewarmedUrls.has(this.cacheMapKey("word", w, accent, voice, rate)))
      .slice(0, 12);
    if (!uncached.length) return;

    try {
      const body = await apiClient.prewarmTts({
        items: uncached.map((text) => ({ text, kind: "word" })),
        accent,
        voice,
        rate
      });
      for (const [text, url] of Object.entries(body.urls ?? {})) {
        this.prewarmedUrls.set(
          this.cacheMapKey("word", text, accent, voice, rate),
          resolveMediaUrl(url)
        );
      }
    } catch {
      // Non-fatal; playback will synthesize on demand or fallback cleanly
    }
  }

  stop(): void {
    this.playSeq += 1;
    this.clearErrorTimer();
    if (this.audioEl) {
      this.audioEl.onplaying = null;
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      this.audioEl.pause();
      try {
        this.audioEl.currentTime = 0;
      } catch {
        // ignore uninitialized media seek
      }
    }
    this.revokeActiveBlobUrl();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.emit({ status: "idle", activeKey: null, engine: null });
  }

  private playUrlOnAudio(
    audio: HTMLAudioElement,
    url: string,
    cleanText: string,
    accent: Accent,
    rate: number,
    itemKey: string,
    seq: number
  ): void {
    if (seq !== this.playSeq) return;
    audio.onplaying = () => {
      if (seq !== this.playSeq) return;
      this.emit({ status: "playing", activeKey: itemKey, engine: "cloud" });
    };
    audio.onended = () => {
      if (seq !== this.playSeq) return;
      this.revokeActiveBlobUrl();
      this.emit({ status: "idle", activeKey: null, engine: null });
    };
    audio.onerror = () => {
      if (seq !== this.playSeq) return;
      this.revokeActiveBlobUrl();
      this.fallbackBrowserSpeech(cleanText, accent, rate, itemKey, seq);
    };

    audio.src = url;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (seq !== this.playSeq) return;
        this.revokeActiveBlobUrl();
        this.fallbackBrowserSpeech(cleanText, accent, rate, itemKey, seq);
      });
    }
  }

  private playHybrid(
    cleanText: string,
    kind: "word" | "sentence",
    accent: Accent,
    voice: VoiceGender,
    rate: number,
    itemKey: string
  ): void {
    if (!this.isSupported()) return;

    // Toggle stop if tapping the currently playing/loading item
    if (
      (this.state.status === "playing" || this.state.status === "loading") &&
      this.state.activeKey === itemKey
    ) {
      this.stop();
      return;
    }

    this.stop();
    const seq = ++this.playSeq;
    const audio = this.getAudioElement();

    // Offline shortcut: go straight to browser speechSynthesis
    if (!audio || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      this.fallbackBrowserSpeech(cleanText, accent, rate, itemKey, seq);
      return;
    }

    const cacheKey = this.cacheMapKey(kind, cleanText, accent, voice, rate);
    const prewarmed = this.prewarmedUrls.get(cacheKey);
    this.emit({ status: "loading", activeKey: itemKey, engine: "cloud" });

    // Fast synchronous path when static URL is already known
    if (prewarmed) {
      this.playUrlOnAudio(audio, prewarmed, cleanText, accent, rate, itemKey, seq);
      return;
    }

    // Logged-in path: fetch via apiClient (sends Authorization Bearer + auto-refreshes 401!)
    // so private AI episodes & custom words never 401 on raw <audio src="...">
    const tokens = loadStoredTokens();
    if (tokens?.accessToken) {
      try {
        // Unlock media element synchronously inside user click gesture for mobile Safari/WebView
        audio.load();
      } catch {
        // ignore in non-browser test environments
      }
      void apiClient
        .fetchTtsAudio({ text: cleanText, kind, accent, voice, rate })
        .then(({ blob, mediaUrl }) => {
          if (seq !== this.playSeq) return;
          const resolvedStatic = mediaUrl ? resolveMediaUrl(mediaUrl) : null;
          if (resolvedStatic) {
            this.prewarmedUrls.set(cacheKey, resolvedStatic);
          }

          let playSrc: string | null = null;
          if (
            typeof URL !== "undefined" &&
            typeof URL.createObjectURL === "function" &&
            blob &&
            blob.size > 0
          ) {
            this.revokeActiveBlobUrl();
            playSrc = URL.createObjectURL(blob);
            this.activeBlobUrl = playSrc;
          } else if (resolvedStatic) {
            playSrc = resolvedStatic;
          }

          if (!playSrc) {
            this.fallbackBrowserSpeech(cleanText, accent, rate, itemKey, seq);
            return;
          }
          this.playUrlOnAudio(audio, playSrc, cleanText, accent, rate, itemKey, seq);
        })
        .catch(() => {
          if (seq !== this.playSeq) return;
          this.fallbackBrowserSpeech(cleanText, accent, rate, itemKey, seq);
        });
      return;
    }

    // Anonymous guest path: synchronous play for cached audio / official bank / public episodes / audition
    const directUrl = `${API_BASE}/tts/audio?text=${encodeURIComponent(cleanText)}&kind=${kind}&accent=${encodeURIComponent(accent)}&voice=${encodeURIComponent(voice)}&rate=${rate.toFixed(2)}`;
    this.playUrlOnAudio(audio, directUrl, cleanText, accent, rate, itemKey, seq);
  }

  private fallbackBrowserSpeech(
    text: string,
    accent: Accent,
    rate: number,
    itemKey: string,
    seq: number
  ): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.showTransientError("当前设备不支持语音播放，请检查网络连接");
      return;
    }

    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const voices = synth.getVoices();
      const voice = pickPreferredVoice(voices, accent);

      // Many China Android / WeChat browsers expose speechSynthesis with 0 voices (silent no-op)
      if (!voices.length && typeof navigator !== "undefined" && navigator.onLine === false) {
        this.showTransientError("当前离线且设备缺少本地英文语音包，联网即可使用云端真人发音");
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = Math.max(0.65, Math.min(1.3, rate));
      if (voice) utterance.voice = voice;

      utterance.onstart = () => {
        if (seq !== this.playSeq) return;
        this.emit({ status: "playing", activeKey: itemKey, engine: "browser" });
      };
      utterance.onend = () => {
        if (seq !== this.playSeq) return;
        this.emit({ status: "idle", activeKey: null, engine: null });
      };
      utterance.onerror = () => {
        if (seq !== this.playSeq) return;
        this.showTransientError("语音播放失败，请确认设备未静音或网络正常");
      };

      synth.speak(utterance);
    } catch {
      this.showTransientError("语音播放暂不可用，请稍后重试");
    }
  }

  private showTransientError(msg: string): void {
    this.clearErrorTimer();
    this.emit({ status: "error", activeKey: null, engine: null, errorMessage: msg });
    if (typeof window !== "undefined") {
      this.errorTimer = window.setTimeout(() => {
        if (this.state.status === "error") {
          this.emit({ status: "idle", activeKey: null, engine: null });
        }
      }, 3800);
    }
  }
}

function pickPreferredVoice(
  voices: SpeechSynthesisVoice[],
  accent: Accent
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const exact = voices.find((v) => v.lang.toLowerCase() === accent.toLowerCase());
  if (exact) return exact;
  const prefix = voices.find((v) =>
    v.lang.toLowerCase().startsWith(accent.toLowerCase().slice(0, 5))
  );
  if (prefix) return prefix;
  return voices.find((v) => v.lang.toLowerCase().startsWith("en"));
}

export const speechSynthesizer: ISpeechSynthesizer = new HybridSpeechSynthesizer();

export function useAudioState(): AudioPlaybackState {
  return useSyncExternalStore(
    speechSynthesizer.subscribe,
    speechSynthesizer.getState,
    speechSynthesizer.getState
  );
}
