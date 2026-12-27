import type { StoryMood } from "../domain/story";
import { resolveMediaUrl } from "./mediaUrl";

export interface SceneAssetEntry {
  key: string;
  chapterId: string;
  url: string;
  promptSummary: string;
  moodAffinity: StoryMood;
  fallbackGradient: string;
}

export interface ResolvedScene {
  key: string;
  url?: string;
  fallbackGradient: string;
  moodAffinity: StoryMood;
}

export interface IAssetResolver {
  resolveScene(sceneKey?: string, chapterId?: string): ResolvedScene;
  preloadScenes(sceneKeys: string[]): void;
  listPromptSceneCatalog(chapterId?: string): Array<{ key: string; description: string }>;
  getValidSceneKeys(): Set<string>;
  mergeScenes(entries: SceneAssetEntry[]): void;
}

const DEFAULT_FALLBACK_GRADIENT =
  "radial-gradient(circle at 70% 25%, rgba(245,158,11,0.22), transparent 55%), linear-gradient(160deg, #162033 0%, #0B1020 100%)";

export class ManifestAssetResolver implements IAssetResolver {
  private readonly byKey: Map<string, SceneAssetEntry>;
  private readonly byChapter: Map<string, SceneAssetEntry[]>;
  private readonly preloaded = new Set<string>();

  constructor(private readonly entries: SceneAssetEntry[]) {
    this.byKey = new Map(entries.map((e) => [e.key, e]));
    this.byChapter = new Map();
    for (const entry of entries) {
      const list = this.byChapter.get(entry.chapterId) ?? [];
      list.push(entry);
      this.byChapter.set(entry.chapterId, list);
    }
  }

  resolveScene(sceneKey?: string, chapterId?: string): ResolvedScene {
    if (sceneKey) {
      const exact = this.byKey.get(sceneKey);
      if (exact) {
        return {
          key: exact.key,
          url: resolveMediaUrl(exact.url),
          fallbackGradient: exact.fallbackGradient,
          moodAffinity: exact.moodAffinity
        };
      }
    }

    if (chapterId) {
      const chapterDefault = this.byChapter.get(chapterId)?.[0];
      if (chapterDefault) {
        return {
          key: chapterDefault.key,
          url: resolveMediaUrl(chapterDefault.url),
          fallbackGradient: chapterDefault.fallbackGradient,
          moodAffinity: chapterDefault.moodAffinity
        };
      }
    }

    return {
      key: sceneKey ?? "fallback_midnight",
      url: undefined,
      fallbackGradient: DEFAULT_FALLBACK_GRADIENT,
      moodAffinity: "neutral"
    };
  }

  preloadScenes(sceneKeys: string[]): void {
    if (typeof window === "undefined") return;
    for (const key of sceneKeys) {
      const entry = this.byKey.get(key);
      const resolved = resolveMediaUrl(entry?.url);
      if (!resolved || this.preloaded.has(resolved)) continue;
      this.preloaded.add(resolved);
      const img = new Image();
      img.src = resolved;
    }
  }

  listPromptSceneCatalog(chapterId?: string): Array<{ key: string; description: string }> {
    const preferred = chapterId ? this.byChapter.get(chapterId) ?? [] : [];
    const list = preferred.length > 0 ? preferred : this.entries;
    return list.map((e) => ({ key: e.key, description: e.promptSummary }));
  }

  getValidSceneKeys(): Set<string> {
    return new Set(this.byKey.keys());
  }

  mergeScenes(entries: SceneAssetEntry[]): void {
    for (const entry of entries) {
      this.byKey.set(entry.key, entry);
      const list = this.byChapter.get(entry.chapterId) ?? [];
      const idx = list.findIndex((e) => e.key === entry.key);
      if (idx >= 0) {
        list[idx] = entry;
      } else {
        list.push(entry);
      }
      this.byChapter.set(entry.chapterId, list);
    }
  }
}
