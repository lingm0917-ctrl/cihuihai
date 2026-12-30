import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Languages,
  Loader2,
  Volume2
} from "lucide-react";
import {
  lookupQuickGlossOnline,
  lookupQuickGlossSync,
  type QuickGlossResult
} from "../../adapters/quickGlossLookup";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import { AVATAR_PROFILES } from "../../data/assetManifest";
import type { ChoiceNode, ReadingMode } from "../../domain/story";
import { useAppStore } from "../../store/appStore";
import { useSessionStore } from "../../store/sessionStore";
import { ChoiceHand } from "../components/ChoiceHand";
import { LootSummaryView } from "../components/LootSummaryView";
import { QuickGlossPopover } from "../components/QuickGlossPopover";
import { SceneHeader } from "../components/SceneHeader";
import { TwoStagePopover } from "../components/TwoStagePopover";
import { WordTokenText } from "../components/WordTokenText";

export function StagePage() {
  const {
    preferences,
    progressMap,
    cloudOnline,
    cloudUser,
    wordVisuals,
    visualLoadingIds,
    visualErrors,
    getAllWords,
    getAllWordMap,
    ensureEpisodeWordsLoaded,
    prewarmEpisodeVisuals,
    loadCachedWordVisual,
    generateWordVisual,
    generateNextEpisode,
    lookupAndAddWordToDb,
    manualMarkWord,
    addQuickGlossWord,
    setActiveTab,
    setAuthModalOpen
  } = useAppStore();
  const {
    activeEpisode,
    snapshot,
    lootReport,
    inspectedWord,
    launchEpisode,
    getCurrentNode,
    toggleReadingMode,
    advanceBeat,
    openWordInspector,
    revealWordChinese,
    closeWordInspector,
    submitChoice,
    continueAfterFeedback,
    collectLoot,
    exitStage
  } = useSessionStore();

  const [revealedTranslations, setRevealedTranslations] = useState<Record<string, boolean>>({});
  const [continuingNext, setContinuingNext] = useState(false);
  const [continueError, setContinueError] = useState<string | null>(null);
  const [quickGloss, setQuickGloss] = useState<{
    surface: string;
    result: QuickGlossResult | null;
    loading: boolean;
    added: boolean;
  } | null>(null);
  const glossAbortRef = useRef<AbortController | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const audioState = useAudioState();
  const allWords = getAllWords();
  const wordMap = getAllWordMap();

  // Ensure full chapter + cross-chapter review words for this episode are loaded from server
  useEffect(() => {
    if (!activeEpisode) return;
    void ensureEpisodeWordsLoaded(activeEpisode).then(() => {
      void prewarmEpisodeVisuals(activeEpisode.targetWordIds);
    });
  }, [activeEpisode, cloudOnline, ensureEpisodeWordsLoaded, prewarmEpisodeVisuals]);

  // Load ALREADY-CACHED visual only when user inspects a target word (never auto-generate!)
  const inspectedWordId = inspectedWord?.wordId ?? null;
  useEffect(() => {
    if (!inspectedWordId || !cloudOnline) return;
    if (useAppStore.getState().wordVisuals[inspectedWordId]?.status === "ready") return;
    void loadCachedWordVisual(inspectedWordId);
  }, [inspectedWordId, cloudOnline, loadCachedWordVisual]);

  // Silently prewarm target words for this episode once lemmas are resolved
  const targetLemmasKey = activeEpisode
    ? activeEpisode.targetWordIds
        .map((id) => wordMap[id]?.lemma)
        .filter((x): x is string => Boolean(x))
        .join("|")
    : "";

  useEffect(() => {
    if (!activeEpisode || !targetLemmasKey) return;
    const lemmas = targetLemmasKey.split("|").filter(Boolean);
    if (lemmas.length > 0) {
      void speechSynthesizer.prewarmWords(
        lemmas,
        preferences.accent,
        preferences.voiceGender,
        preferences.speechRate
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEpisode?.id, targetLemmasKey, preferences.accent, preferences.voiceGender]);

  const handleInspectWord = (wordId: string, surface: string) => {
    const direct = wordMap[wordId];
    if (direct) {
      setQuickGloss(null);
      openWordInspector(direct.id, surface);
      return;
    }

    // Secondary lookup by exact lemma (or article-stripped surface) in case an AI script tweaked wordId
    const normalizedSurface = surface.trim().toLowerCase();
    const strippedSurface = normalizedSurface.replace(/^(the|a|an|one)\s+/i, "");
    const byLemma = allWords.find((w) => {
      const lem = w.lemma.toLowerCase();
      return lem === normalizedSurface || lem === strippedSurface;
    });
    if (byLemma) {
      setQuickGloss(null);
      openWordInspector(byLemma.id, surface);
      return;
    }

    // Still loading or offline: trigger background load and immediately show QuickGloss so tap is never dead
    if (activeEpisode) {
      void ensureEpisodeWordsLoaded(activeEpisode);
    }
    handleQuickGloss(surface);
  };

  const handleAdvanceBeat = () => {
    advanceBeat();
    if (preferences.autoSpeakBeatOnAdvance) {
      const nextFeed = useSessionStore.getState().snapshot?.feed;
      const latest = nextFeed?.[nextFeed.length - 1];
      if (latest?.text?.englishFull) {
        speechSynthesizer.speakSentence(
          latest.text.englishFull,
          preferences.accent,
          preferences.speechRate,
          wordMap,
          preferences.voiceGender,
          `beat:${latest.key}`
        );
      }
    }
  };

  const handleQuickGloss = (surface: string) => {
    glossAbortRef.current?.abort();
    closeWordInspector();

    const syncHit = lookupQuickGlossSync(surface, allWords);
    const speakWord = syncHit?.lemma || surface;
    if (preferences.autoSpeakOnInspect) {
      speechSynthesizer.speakWord(
        speakWord,
        preferences.accent,
        preferences.speechRate,
        preferences.voiceGender,
        `gloss:${speakWord.toLowerCase()}`
      );
    }

    if (syncHit) {
      const cachedVis = syncHit.ieltsWord ? wordVisuals[syncHit.ieltsWord.id] : undefined;
      const initialResult: QuickGlossResult = cachedVis
        ? { ...syncHit, visual: cachedVis }
        : syncHit;
      setQuickGloss({ surface, result: initialResult, loading: false, added: false });
      // Silently enrich with DK / Wanx visual from server gloss if online and no visual yet
      if (cloudOnline && !initialResult.visual) {
        const controller = new AbortController();
        glossAbortRef.current = controller;
        void lookupQuickGlossOnline(surface, controller.signal).then((onlineHit) => {
          if (controller.signal.aborted || !onlineHit.visual) return;
          setQuickGloss((prev) => {
            if (!prev || prev.surface !== surface || !prev.result) return prev;
            return {
              ...prev,
              result: {
                ...prev.result,
                zh: prev.result.zh || onlineHit.zh,
                source: onlineHit.source === "dk_bank" ? "dk_bank" : prev.result.source,
                visual: onlineHit.visual
              }
            };
          });
        });
      }
      return;
    }

    const controller = new AbortController();
    glossAbortRef.current = controller;
    setQuickGloss({ surface, result: null, loading: true, added: false });

    void lookupQuickGlossOnline(surface, controller.signal).then((onlineHit) => {
      if (controller.signal.aborted) return;
      setQuickGloss({ surface, result: onlineHit, loading: false, added: false });
    });
  };

  useEffect(() => {
    return () => glossAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [snapshot?.feed.length, snapshot?.status]);

  if (!activeEpisode || !snapshot) {
    return null;
  }

  if (lootReport) {
    const handleContinueNextEpisode = async () => {
      setContinuingNext(true);
      setContinueError(null);
      try {
        const nextEp = await generateNextEpisode({
          chapterId: lootReport.chapterId,
          genre: activeEpisode.genre
        });
        launchEpisode(nextEp);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "续写下一集失败，请重试";
        setContinueError(msg);
        if (cloudOnline && !cloudUser && !preferences.llm.apiKey.trim()) {
          setAuthModalOpen(true);
        }
      } finally {
        setContinuingNext(false);
      }
    };

    return (
      <LootSummaryView
        report={lootReport}
        readingMode={snapshot.readingMode}
        accent={preferences.accent}
        voiceGender={preferences.voiceGender}
        speechRate={preferences.speechRate}
        wordMap={wordMap}
        wordVisuals={wordVisuals}
        progressMap={progressMap}
        continuingNext={continuingNext}
        continueError={continueError}
        onContinueNextEpisode={() => void handleContinueNextEpisode()}
        onManualMark={(wordId, override) => void manualMarkWord(wordId, override)}
        onStartBossReview={() => {
          exitStage();
          setActiveTab("boss");
        }}
        onReturnToMap={() => {
          exitStage();
          setActiveTab("map");
        }}
      />
    );
  }

  const currentNode = getCurrentNode();
  const totalNodes = Object.keys(activeEpisode.nodes).length;
  const uniqueVisited = new Set(snapshot.historyTrail).size;
  const progressPercent =
    snapshot.status === "completed"
      ? 100
      : Math.min(95, (uniqueVisited / Math.max(1, totalNodes)) * 100);

  const inspectedWordRecord = inspectedWord ? wordMap[inspectedWord.wordId] ?? null : null;

  // Latest narrative entry for the top-right header audio droplet
  const latestSpeakable = [...snapshot.feed]
    .reverse()
    .find((entry) => entry.kind !== "choice_answer" && Boolean(entry.text?.englishFull));
  const latestAudioKey = latestSpeakable ? `beat:${latestSpeakable.key}` : "";
  const headerAudioPlaying =
    Boolean(latestAudioKey) &&
    audioState.status === "playing" &&
    audioState.activeKey === latestAudioKey;
  const headerAudioLoading =
    Boolean(latestAudioKey) &&
    audioState.status === "loading" &&
    audioState.activeKey === latestAudioKey;

  const handleSetReadingMode = (mode: ReadingMode) => {
    if (mode !== snapshot.readingMode) {
      toggleReadingMode();
    }
  };

  const handleSpeakLatest = () => {
    if (!latestSpeakable?.text?.englishFull) return;
    speechSynthesizer.speakSentence(
      latestSpeakable.text.englishFull,
      preferences.accent,
      preferences.speechRate,
      wordMap,
      preferences.voiceGender,
      latestAudioKey
    );
  };

  const isEnglishFull = snapshot.readingMode === "english_full";

  return (
    <div className="flex h-dvh flex-col bg-[#FAFAFC] dark:bg-[#141416]">
      <SceneHeader
        title={activeEpisode.title}
        subtitle={activeEpisode.subtitle}
        chapterId={activeEpisode.chapterId}
        sceneKey={snapshot.activeSceneKey}
        mood={snapshot.activeMood}
        readingMode={snapshot.readingMode}
        progressPercent={progressPercent}
        audioPlaying={headerAudioPlaying}
        audioLoading={headerAudioLoading}
        onSetReadingMode={handleSetReadingMode}
        onSpeakLatest={handleSpeakLatest}
        onExit={exitStage}
      />

      {/* Scrollable Apple Editorial Matte Reading Feed */}
      <div
        onClick={() => {
          if (snapshot.status === "playing") handleAdvanceBeat();
        }}
        className="no-scrollbar flex-1 space-y-3.5 overflow-y-auto px-4 pb-8 pt-3.5"
      >
        <p className="text-center text-[11px] text-[#86868B] dark:text-[#8E8E93]">
          轻点蓝词看雅思考点 · 轻点任意词看简注 · 点喇叭听朗读
        </p>

        {audioState.status === "error" && audioState.errorMessage && (
          <div className="rounded-2xl border border-[#FF9500]/25 bg-[#FF9500]/10 px-3.5 py-2.5 text-center text-xs font-medium text-[#B25000] dark:text-[#FFD180]">
            {audioState.errorMessage}
          </div>
        )}

        {snapshot.feed.map((entry) => {
          const isPlayer = entry.kind === "choice_answer";
          const isFeedback = entry.kind === "feedback";
          const isNarrator = !entry.speaker || entry.speaker.role === "narrator";
          const avatar = entry.speaker?.avatarKey
            ? AVATAR_PROFILES[entry.speaker.avatarKey]
            : undefined;
          const showZh = Boolean(revealedTranslations[entry.key]);

          if (isFeedback) {
            const feedbackStyle =
              entry.outcome === "optimal"
                ? "border-[#34C759]/25 bg-[#34C759]/[0.08] text-[#1D1D1F] dark:bg-[#30D158]/[0.14] dark:text-[#F5F5F7]"
                : entry.outcome === "acceptable"
                  ? "border-[#FF9500]/25 bg-[#FF9500]/[0.08] text-[#1D1D1F] dark:bg-[#FF9F0A]/[0.14] dark:text-[#F5F5F7]"
                  : "border-[#FF3B30]/25 bg-[#FF3B30]/[0.08] text-[#1D1D1F] dark:bg-[#FF453A]/[0.15] dark:text-[#F5F5F7]";
            const badgeColor =
              entry.outcome === "optimal"
                ? "text-[#1B8A3A] dark:text-[#63E686]"
                : entry.outcome === "acceptable"
                  ? "text-[#B25000] dark:text-[#FFB340]"
                  : "text-[#D70015] dark:text-[#FF6961]";

            return (
              <motion.div
                key={entry.key}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`rounded-[22px] border p-4 text-[14.5px] leading-[1.72] ${feedbackStyle}`}
              >
                <div className={`mb-1.5 flex items-center gap-1.5 text-xs font-semibold ${badgeColor}`}>
                  {entry.outcome === "optimal" ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertCircle className="h-4 w-4" />
                  )}
                  {entry.outcome === "optimal"
                    ? "最优破局 · 精准同义替换"
                    : entry.outcome === "acceptable"
                      ? "勉强通过 · 词义对比"
                      : "触发险情 · 易混词提醒"}
                </div>
                <WordTokenText
                  text={entry.text}
                  readingMode={snapshot.readingMode}
                  wordMap={wordMap}
                  onInspectWord={handleInspectWord}
                  onQuickGloss={handleQuickGloss}
                />
              </motion.div>
            );
          }

          if (isPlayer) {
            return (
              <motion.div
                key={entry.key}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                className="flex justify-end"
              >
                <div className="max-w-[85%] rounded-[22px] rounded-tr-md bg-[#007AFF] px-4 py-3 text-[14.5px] leading-relaxed text-white shadow-[0_4px_14px_rgba(0,122,255,0.2)] dark:bg-[#0A84FF]">
                  <WordTokenText
                    text={entry.text}
                    readingMode={snapshot.readingMode}
                    wordMap={wordMap}
                    interactive={false}
                    className="[&_span]:bg-white/20 [&_span]:text-white"
                  />
                </div>
              </motion.div>
            );
          }

          const beatAudioKey = `beat:${entry.key}`;
          const beatLoading =
            audioState.status === "loading" && audioState.activeKey === beatAudioKey;
          const beatPlaying =
            audioState.status === "playing" && audioState.activeKey === beatAudioKey;

          return (
            <motion.div
              key={entry.key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-start gap-2.5"
            >
              {!isNarrator && (
                <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[11px] font-semibold text-[#1D1D1F] shadow-sm dark:border-white/[0.12] dark:bg-[#242426] dark:text-[#F5F5F7]">
                  {avatar?.initials ?? "NP"}
                </div>
              )}

              <article
                className={`flex-1 rounded-[22px] p-4 ${
                  isNarrator
                    ? "lg-paper"
                    : "lg-paper rounded-tl-md"
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#86868B] dark:text-[#98989D]">
                    {entry.speaker ? entry.speaker.name : "NARRATOR"}
                  </span>

                  <div className="flex items-center gap-1">
                    {isEnglishFull && entry.text.zhTranslation && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevealedTranslations((prev) => ({
                            ...prev,
                            [entry.key]: !prev[entry.key]
                          }));
                        }}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition ${
                          showZh
                            ? "bg-[#007AFF]/[0.12] text-[#0066CC] dark:bg-[#0A84FF]/[0.22] dark:text-[#64B5FF]"
                            : "bg-black/[0.045] text-[#6E6E73] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#AEAEB2]"
                        }`}
                      >
                        <Languages className="h-3 w-3" />
                        译文
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speechSynthesizer.speakSentence(
                          entry.text.englishFull,
                          preferences.accent,
                          preferences.speechRate,
                          wordMap,
                          preferences.voiceGender,
                          beatAudioKey
                        );
                      }}
                      aria-label="朗读英文整句"
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition active:scale-92 ${
                        beatPlaying
                          ? "bg-[#007AFF]/[0.15] text-[#007AFF] dark:bg-[#0A84FF]/[0.25] dark:text-[#64B5FF]"
                          : "bg-black/[0.045] text-[#6E6E73] hover:bg-black/[0.08] hover:text-[#1D1D1F] dark:bg-white/[0.08] dark:text-[#AEAEB2] dark:hover:text-white"
                      }`}
                    >
                      {beatLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className={`h-3.5 w-3.5 ${beatPlaying ? "animate-pulse" : ""}`} />
                      )}
                    </button>
                  </div>
                </div>

                <div
                  className={
                    isEnglishFull
                      ? "font-editorial text-[16px] leading-[1.78] text-[#1D1D1F] dark:text-[#F5F5F7]"
                      : "text-[15px] leading-[1.78] text-[#1D1D1F] dark:text-[#F5F5F7]"
                  }
                >
                  <WordTokenText
                    text={entry.text}
                    readingMode={snapshot.readingMode}
                    wordMap={wordMap}
                    onInspectWord={handleInspectWord}
                    onQuickGloss={handleQuickGloss}
                  />
                </div>

                {showZh && entry.text.zhTranslation && (
                  <p className="mt-2.5 border-t border-black/[0.06] pt-2.5 text-[13px] leading-relaxed text-[#6E6E73] dark:border-white/[0.08] dark:text-[#98989D]">
                    {entry.text.zhTranslation}
                  </p>
                )}
              </article>
            </motion.div>
          );
        })}

        <div ref={feedEndRef} />
      </div>

      {/* Bottom Thumb-Zone Controls */}
      {snapshot.status === "awaiting_choice" && currentNode?.type === "choice" ? (
        <ChoiceHand
          key={currentNode.id}
          node={currentNode as ChoiceNode}
          readingMode={snapshot.readingMode}
          wordMap={wordMap}
          turnIndex={snapshot.completedChoiceCount + 1}
          totalTurns={snapshot.totalChoiceCount}
          onSubmit={submitChoice}
        />
      ) : (
        <div className="lg-chrome safe-bottom shrink-0 rounded-t-[26px] px-4 pt-3">
          {snapshot.status === "playing" && (
            <button
              type="button"
              onClick={handleAdvanceBeat}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-black/[0.08] bg-white text-sm font-semibold text-[#1D1D1F] shadow-sm transition hover:bg-black/[0.02] active:scale-[0.985] dark:border-white/[0.12] dark:bg-[#2C2C2E] dark:text-white"
            >
              继续剧情 · Continue
              <ArrowRight className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
            </button>
          )}

          {snapshot.status === "showing_feedback" && (
            <button
              type="button"
              onClick={continueAfterFeedback}
              className="lg-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
            >
              推进下一幕 · Next Scene
              <ArrowRight className="h-4 w-4" />
            </button>
          )}

          {snapshot.status === "completed" && (
            <button
              type="button"
              onClick={() => void collectLoot()}
              className="lg-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold"
            >
              开启词卡结算 · Collect Summary
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Concentric Floating Liquid Glass Word Sheet (IELTS target words) */}
      <TwoStagePopover
        word={inspectedWordRecord}
        surface={inspectedWord?.surface ?? ""}
        stage={inspectedWord?.stage ?? 1}
        accent={preferences.accent}
        voiceGender={preferences.voiceGender}
        speechRate={preferences.speechRate}
        progress={inspectedWord ? progressMap[inspectedWord.wordId] : undefined}
        visual={inspectedWordRecord ? wordVisuals[inspectedWordRecord.id] : undefined}
        visualLoading={Boolean(inspectedWordRecord && visualLoadingIds[inspectedWordRecord.id])}
        visualError={inspectedWordRecord ? visualErrors[inspectedWordRecord.id] : null}
        onRequestVisual={
          inspectedWordRecord && cloudOnline
            ? () => void generateWordVisual(inspectedWordRecord.id)
            : undefined
        }
        onRevealChinese={revealWordChinese}
        onClose={closeWordInspector}
        onManualMark={(override) => {
          if (inspectedWord) void manualMarkWord(inspectedWord.wordId, override);
        }}
      />

      {/* Lightweight Quick-Gloss Popover (any non-target English word) */}
      <QuickGlossPopover
        surface={quickGloss?.surface ?? null}
        result={quickGloss?.result ?? null}
        loading={Boolean(quickGloss?.loading)}
        addedToLexicon={Boolean(quickGloss?.added)}
        accent={preferences.accent}
        voiceGender={preferences.voiceGender}
        speechRate={preferences.speechRate}
        onAddToLexicon={() => {
          if (!quickGloss?.result) return;
          const lemma = quickGloss.result.lemma || quickGloss.surface;
          const runSave =
            cloudOnline && cloudUser
              ? lookupAndAddWordToDb(lemma, activeEpisode.chapterId).then(() => {})
              : addQuickGlossWord(
                  {
                    lemma: quickGloss.result.lemma,
                    pos: quickGloss.result.pos,
                    zh: quickGloss.result.zh,
                    en: quickGloss.result.en,
                    phonetic: quickGloss.result.phonetic
                  },
                  activeEpisode.chapterId
                );
          void runSave.then(() => {
            setQuickGloss((prev) => (prev ? { ...prev, added: true } : null));
          });
        }}
        onClose={() => setQuickGloss(null)}
      />
    </div>
  );
}
