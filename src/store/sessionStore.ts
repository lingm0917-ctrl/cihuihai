import { create } from "zustand";
import { speechSynthesizer } from "../adapters/webSpeechTts";
import { assetResolver } from "../data/assetManifest";
import type {
  EpisodeLootReport,
  EpisodeScript,
  EpisodeSessionSnapshot,
  ReadingMode,
  StoryNode
} from "../domain/story";
import { StoryRuntimeEngine } from "../engine/storyRuntime";
import { useAppStore } from "./appStore";

export interface InspectedWordState {
  wordId: string;
  surface: string;
  stage: 1 | 2;
}

interface SessionStoreState {
  activeEpisode: EpisodeScript | null;
  snapshot: EpisodeSessionSnapshot | null;
  lootReport: EpisodeLootReport | null;
  inspectedWord: InspectedWordState | null;

  launchEpisode: (episode: EpisodeScript) => void;
  getCurrentNode: () => StoryNode | null;
  toggleReadingMode: () => void;
  advanceBeat: () => void;
  openWordInspector: (wordId: string, surface: string) => void;
  revealWordChinese: () => void;
  closeWordInspector: () => void;
  submitChoice: (optionId: string) => void;
  continueAfterFeedback: () => void;
  collectLoot: () => Promise<void>;
  exitStage: () => void;
}

const runtimeEngine = new StoryRuntimeEngine();

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  activeEpisode: null,
  snapshot: null,
  lootReport: null,
  inspectedWord: null,

  launchEpisode: (episode) => {
    const app = useAppStore.getState();
    const mode: ReadingMode = app.preferences.readingMode;

    // Ensure all chapter & cross-chapter target/review words for this episode are loaded
    void app.ensureEpisodeWordsLoaded(episode);

    // Preload all scene keys referenced in this episode
    const sceneKeys = new Set<string>();
    for (const node of Object.values(episode.nodes)) {
      if (node.type === "narration") {
        node.beats.forEach((b) => b.sceneKey && sceneKeys.add(b.sceneKey));
      } else if (node.sceneKey) {
        sceneKeys.add(node.sceneKey);
      }
    }
    assetResolver.preloadScenes(Array.from(sceneKeys));

    const snap = runtimeEngine.startEpisode(episode, mode);
    set({
      activeEpisode: episode,
      snapshot: snap,
      lootReport: null,
      inspectedWord: null
    });
  },

  getCurrentNode: () => {
    if (!get().activeEpisode || !get().snapshot) return null;
    try {
      return runtimeEngine.getCurrentNode();
    } catch {
      return null;
    }
  },

  toggleReadingMode: () => {
    const snap = get().snapshot;
    if (!snap) return;
    const nextMode: ReadingMode =
      snap.readingMode === "bilingual_mixed" ? "english_full" : "bilingual_mixed";
    const nextSnap = runtimeEngine.setReadingMode(nextMode);
    set({ snapshot: nextSnap });
    void useAppStore.getState().updatePreferences({ readingMode: nextMode });
  },

  advanceBeat: () => {
    if (!get().snapshot) return;
    const nextSnap = runtimeEngine.advanceBeat();
    set({ snapshot: nextSnap, inspectedWord: null });
  },

  openWordInspector: (wordId, surface) => {
    const app = useAppStore.getState();
    const word = app.getAllWordMap()[wordId];
    const spokenText = word?.lemma || surface.trim();
    const shouldSpeak = app.preferences.autoSpeakOnInspect && Boolean(spokenText);
    if (shouldSpeak && spokenText) {
      // Synchronous call inside click handler for iOS Safari & WeChat compatibility
      speechSynthesizer.speakWord(
        spokenText,
        app.preferences.accent,
        app.preferences.speechRate,
        app.preferences.voiceGender,
        word ? `popover:${word.id}` : `popover:${spokenText.toLowerCase()}`
      );
    }

    const nextSnap = get().snapshot
      ? runtimeEngine.recordWordInspect(wordId, 1, shouldSpeak)
      : null;

    set({
      snapshot: nextSnap,
      inspectedWord: { wordId, surface, stage: 1 }
    });
  },

  revealWordChinese: () => {
    const inspected = get().inspectedWord;
    if (!inspected) return;
    const nextSnap = get().snapshot
      ? runtimeEngine.recordWordInspect(inspected.wordId, 2, false)
      : null;
    set({
      snapshot: nextSnap,
      inspectedWord: { ...inspected, stage: 2 }
    });
  },

  closeWordInspector: () => set({ inspectedWord: null }),

  submitChoice: (optionId) => {
    if (!get().snapshot) return;
    const { snapshot } = runtimeEngine.submitChoice(optionId);
    set({ snapshot, inspectedWord: null });
  },

  continueAfterFeedback: () => {
    if (!get().snapshot) return;
    const nextSnap = runtimeEngine.continueAfterFeedback();
    set({ snapshot: nextSnap, inspectedWord: null });
  },

  collectLoot: async () => {
    const app = useAppStore.getState();
    const { report, updatedProgress } = runtimeEngine.finalizeSession(app.progressMap);
    await app.applyEpisodeCompletion(report, updatedProgress);
    set({ lootReport: report, inspectedWord: null });
  },

  exitStage: () => {
    speechSynthesizer.stop();
    set({
      activeEpisode: null,
      snapshot: null,
      lootReport: null,
      inspectedWord: null
    });
  }
}));
