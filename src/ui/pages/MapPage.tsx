import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Flame,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  Waves
} from "lucide-react";
import type { EpisodeScript } from "../../domain/story";
import type { StoryGenre } from "../../domain/vocab";
import { useAppStore } from "../../store/appStore";
import { useSessionStore } from "../../store/sessionStore";
import { QuickGenerateSheet } from "../components/QuickGenerateSheet";
import { GlassSegmentedControl } from "../glass/LiquidGlass";

/** Strip redundant "Ch.XX 中文名 · " prefix from episode subtitles so cards stay concise */
function cleanEpisodeSubtitle(subtitle: string): string {
  const cleaned = subtitle.replace(/^Ch\.\d+\s*[^·•-]*[·•-]\s*/i, "").trim();
  return cleaned || subtitle.trim();
}

/** Extract crisp main Chinese title for compact episode sub-cards */
function primaryEpisodeTitle(title: string): string {
  const parts = title.split(/\s*·\s*/);
  return parts[0]?.trim() || title.trim();
}

export function MapPage() {
  const {
    activeBook,
    stats,
    progressMap,
    cloudOnline,
    cloudUser,
    preferences,
    getChapters,
    getAllWords,
    getAllEpisodes,
    generateNextEpisode,
    setActiveTab,
    setActiveBook,
    openLexiconForChapter,
    setAuthModalOpen,
    deleteAiEpisode
  } = useAppStore();
  const launchEpisode = useSessionStore((s) => s.launchEpisode);

  // undefined = not initialized yet for current shelf; null = explicitly collapsed by user
  const [expandedChapterId, setExpandedChapterId] = useState<string | null | undefined>(undefined);
  const [genTarget, setGenTarget] = useState<{
    id: string;
    order: number;
    titleZh: string;
    titleEn: string;
    remainingWords: number;
    totalWords: number;
    recommendedGenres?: StoryGenre[];
  } | null>(null);

  const allChapters = getChapters();
  const allWords = getAllWords();
  const allEpisodes = getAllEpisodes();

  const ieltsChapters = useMemo(
    () => allChapters.filter((c) => (c.bookSource ?? "ielts_22") === "ielts_22"),
    [allChapters]
  );
  const dkChapters = useMemo(
    () => allChapters.filter((c) => c.bookSource === "dk_10000"),
    [allChapters]
  );
  const hasDkShelf = dkChapters.length > 0;
  const effectiveBook = hasDkShelf ? activeBook : "ielts_22";
  const currentChapters = effectiveBook === "dk_10000" ? dkChapters : ieltsChapters;

  // Group ALL episodes (builtin first, then AI episodes) cleanly under their parent chapterId
  const episodesByChapter = useMemo(() => {
    const grouped: Record<string, EpisodeScript[]> = {};
    for (const ep of allEpisodes) {
      const list = grouped[ep.chapterId] ?? [];
      list.push(ep);
      grouped[ep.chapterId] = list;
    }
    for (const list of Object.values(grouped)) {
      list.sort((a, b) => {
        if (a.source !== b.source) return a.source === "builtin" ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
    }
    return grouped;
  }, [allEpisodes]);

  // Unified chapter list: chapters with episodes float to top cleanly, preserving chapter order inside each group
  const orderedChapters = useMemo(() => {
    const withEps = currentChapters.filter((c) => (episodesByChapter[c.id]?.length ?? 0) > 0);
    const withoutEps = currentChapters.filter((c) => (episodesByChapter[c.id]?.length ?? 0) === 0);
    return [...withEps, ...withoutEps];
  }, [currentChapters, episodesByChapter]);

  // Pick the most relevant episode for the slim 1-row "继续阅读" shortcut bar
  const continueEntry = useMemo(() => {
    const shelfChapterIds = new Set(currentChapters.map((c) => c.id));
    const shelfEpisodes = allEpisodes.filter((ep) => shelfChapterIds.has(ep.chapterId));
    if (!shelfEpisodes.length) return null;

    const uncompletedAi = shelfEpisodes.find(
      (ep) => ep.source === "ai" && !stats.completedEpisodeIds.includes(ep.id)
    );
    const uncompletedBuiltin = shelfEpisodes.find(
      (ep) => ep.source === "builtin" && !stats.completedEpisodeIds.includes(ep.id)
    );
    const ep = uncompletedAi ?? uncompletedBuiltin ?? shelfEpisodes[0];
    const ch = currentChapters.find((c) => c.id === ep.chapterId);
    return ch ? { episode: ep, chapter: ch } : null;
  }, [allEpisodes, currentChapters, stats.completedEpisodeIds]);

  // Default expand the active chapter ONCE per bookshelf without overriding user collapse (null)
  useEffect(() => {
    if (expandedChapterId === null) return;
    const belongs =
      expandedChapterId !== undefined &&
      currentChapters.some((c) => c.id === expandedChapterId);
    if (!belongs && orderedChapters.length > 0) {
      setExpandedChapterId(continueEntry?.chapter.id ?? orderedChapters[0].id);
    }
  }, [currentChapters, continueEntry?.chapter.id, expandedChapterId, orderedChapters]);

  const level = Math.floor(stats.xp / 250) + 1;
  const dailyPct = Math.min(
    100,
    Math.round((stats.dailyWordsReviewed / stats.dailyGoalWords) * 100)
  );
  const dailyReached = stats.dailyWordsReviewed >= stats.dailyGoalWords;

  const getChapterStats = (chapterId: string, remoteWordCount: number) => {
    const chWords = allWords.filter((w) => w.chapterId === chapterId);
    const total = Math.max(remoteWordCount, chWords.length);
    const learned = chWords.filter((w) => {
      const p = progressMap[w.id];
      return p && p.status !== "new";
    }).length;
    const mastered = chWords.filter((w) => progressMap[w.id]?.status === "mastered").length;
    const percent = total > 0 ? Math.round((learned / total) * 100) : 0;
    const remaining = Math.max(0, total - learned);
    const isMastered = total > 0 && mastered === total;
    return { total, learned, mastered, remaining, percent, isMastered };
  };

  const openQuickGenerate = (ch: (typeof allChapters)[number]) => {
    if (cloudOnline && !cloudUser && !preferences.llm.apiKey.trim()) {
      setAuthModalOpen(true);
      return;
    }
    const cStats = getChapterStats(ch.id, ch.wordCount);
    setGenTarget({
      id: ch.id,
      order: ch.order,
      titleZh: ch.titleZh,
      titleEn: ch.titleEn,
      remainingWords: cStats.remaining,
      totalWords: cStats.total,
      recommendedGenres: ch.recommendedGenres
    });
  };

  const formatChapterCode = (order: number, idxFallback: number) =>
    effectiveBook === "dk_10000"
      ? `DK ${String(order > 100 ? order - 100 : idxFallback + 1).padStart(2, "0")}`
      : `Ch.${String(order).padStart(2, "0")}`;

  const totalShelfEpisodes = useMemo(
    () =>
      currentChapters.reduce(
        (sum, c) => sum + (episodesByChapter[c.id]?.length ?? 0),
        0
      ),
    [currentChapters, episodesByChapter]
  );

  return (
    <div className="space-y-6 px-5 pb-32 pt-5">
      {/* 1. Apple Large Title Navigation Header + Bookshelf Segmented Control */}
      <header className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="ios-large-title text-black dark:text-white">剧场</h1>

          <div className="flex shrink-0 items-center gap-2">
            <div className="lg-chrome ios-num inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-black dark:text-white">
              <Flame className="h-3.5 w-3.5 text-[#FF9500]" />
              {stats.streakDays}d
            </div>
            {cloudOnline && (
              <button
                type="button"
                onClick={() => (cloudUser ? setActiveTab("settings") : setAuthModalOpen(true))}
                className={`lg-chrome inline-flex h-9 max-w-[104px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition active:scale-95 ${
                  cloudUser
                    ? "text-[#28A745] dark:text-[#30D158]"
                    : "text-[#007AFF] dark:text-[#0A84FF]"
                }`}
              >
                <Cloud className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{cloudUser ? cloudUser.username : "登录"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Full-Width iOS Segmented Control */}
        {hasDkShelf && (
          <GlassSegmentedControl
            layoutId="map-bookshelf-switch"
            size="md"
            fullWidth
            value={effectiveBook}
            onChange={(book) => {
              setActiveBook(book);
              setExpandedChapterId(undefined);
            }}
            options={[
              { value: "ielts_22", label: `雅思真经 · ${ieltsChapters.length}章` },
              { value: "dk_10000", label: `DK 图解 · ${dkChapters.length}主题` }
            ]}
          />
        )}
      </header>

      {/* 2. Quiet Apple Health–style Daily Progress + Continue Reading Stack */}
      <section className="space-y-3">
        {/* Slim Daily Goal Strip */}
        <div className="lg-paper flex items-center gap-3 rounded-[18px] px-4 py-3">
          <div className="ios-num flex shrink-0 items-center gap-2 text-[13px]">
            <span className="font-medium text-[rgba(60,60,67,0.72)] dark:text-[rgba(235,235,245,0.7)]">
              今日 {stats.dailyWordsReviewed}/{stats.dailyGoalWords} 词
            </span>
            {dailyReached && (
              <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#28A745] dark:text-[#30D158]">
                <span className="h-[6px] w-[6px] rounded-full bg-current" />
                达标
              </span>
            )}
          </div>
          <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-[rgba(118,118,128,0.12)] dark:bg-[rgba(118,118,128,0.28)]">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                dailyReached
                  ? "bg-[#34C759] dark:bg-[#30D158]"
                  : "bg-[#007AFF] dark:bg-[#0A84FF]"
              }`}
              style={{ width: `${Math.max(6, dailyPct)}%` }}
            />
          </div>
          <span className="ios-num shrink-0 text-[12px] font-semibold text-[rgba(60,60,67,0.45)] dark:text-[rgba(235,235,245,0.42)]">
            L{level}
          </span>
        </div>

        {/* Lightweight 1-Row "Continue Reading" Quick Strip */}
        {continueEntry ? (
          <div className="lg-paper flex items-center justify-between gap-3 rounded-[22px] p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                <span>继续阅读</span>
                <span className="opacity-30">·</span>
                <span className="truncate font-medium text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.54)]">
                  {formatChapterCode(continueEntry.chapter.order, 0)}{" "}
                  {continueEntry.chapter.titleZh}
                </span>
              </div>
              <div className="mt-1 truncate text-[17px] font-semibold tracking-[-0.015em] text-black dark:text-white">
                {primaryEpisodeTitle(continueEntry.episode.title)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => launchEpisode(continueEntry.episode)}
              className="lg-btn-primary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              继续
            </button>
          </div>
        ) : (
          <div className="lg-paper flex items-center justify-between gap-3 rounded-[22px] p-4">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                DK 实景图解书架
              </div>
              <div className="mt-1 text-[14px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                展开任意生活场景，AI 编排专属实景话剧
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("lexicon")}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#007AFF]/12 px-3.5 text-[13px] font-semibold text-[#007AFF] transition active:scale-95 dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
            >
              <Waves className="h-3.5 w-3.5" />
              进词海
            </button>
          </div>
        )}
      </section>

      {/* 3. Unified Chapter Modules (Season -> Episodes Nested Architecture) */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between px-0.5">
          <h2 className="ios-section-title text-black dark:text-white">
            {effectiveBook === "dk_10000" ? "生活场景章节" : "真经主题章节"}
          </h2>
          <span className="ios-num text-[13px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
            {totalShelfEpisodes > 0
              ? `${totalShelfEpisodes} 幕剧集`
              : `${currentChapters.length} 个章节`}
          </span>
        </div>

        <div className="space-y-3">
          {orderedChapters.map((chapter, idx) => {
            const chapterEps = episodesByChapter[chapter.id] ?? [];
            const cStats = getChapterStats(chapter.id, chapter.wordCount);
            const isOpen = expandedChapterId === chapter.id;
            const code = formatChapterCode(chapter.order, idx);
            const aiCount = chapterEps.filter((e) => e.source === "ai").length;

            return (
              <div
                key={chapter.id}
                className={`lg-paper overflow-hidden rounded-[22px] transition-shadow ${
                  isOpen ? "ring-1 ring-[#007AFF]/20 dark:ring-[#0A84FF]/28" : ""
                }`}
              >
                {/* Chapter Big-Module Header */}
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedChapterId(isOpen ? null : chapter.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors active:bg-black/[0.02] dark:active:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="ios-num text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                        {code}
                      </span>
                      <span className="truncate text-[17px] font-semibold tracking-[-0.015em] text-black dark:text-white">
                        {chapter.titleZh}
                      </span>
                      {chapterEps.length > 0 && (
                        <span className="ios-num text-[12px] font-medium text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                          · {chapterEps.length} 幕{aiCount > 0 ? ` (${aiCount} AI)` : ""}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[13px] text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.54)]">
                      <span className="font-editorial truncate italic">{chapter.titleEn}</span>
                      <span className="opacity-30">·</span>
                      <span className="ios-num shrink-0 text-[12px]">
                        {cStats.learned > 0
                          ? `已学 ${cStats.learned}/${cStats.total}`
                          : `${cStats.total} 词`}
                      </span>
                    </div>

                    {cStats.learned > 0 && (
                      <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-[rgba(118,118,128,0.12)] dark:bg-[rgba(118,118,128,0.25)]">
                        <div
                          className={`h-full rounded-full ${
                            cStats.isMastered
                              ? "bg-[#34C759] dark:bg-[#30D158]"
                              : "bg-[#007AFF] dark:bg-[#0A84FF]"
                          }`}
                          style={{ width: `${Math.max(6, cStats.percent)}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[rgba(118,118,128,0.1)] text-[rgba(60,60,67,0.58)] transition-transform duration-200 dark:bg-[rgba(118,118,128,0.24)] dark:text-[rgba(235,235,245,0.58)] ${
                      isOpen ? "rotate-180 text-[#007AFF] dark:text-[#0A84FF]" : ""
                    }`}
                  >
                    <ChevronDown className="h-4 w-4" />
                  </span>
                </button>

                {/* Nested Episodes Sub-Modules Drawer */}
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="ios-hairline-t overflow-hidden bg-[#F7F7FA]/90 dark:bg-white/[0.025]"
                    >
                      <div className="space-y-2.5 p-3.5">
                        {chapterEps.length > 0 ? (
                          chapterEps.map((ep, epIdx) => {
                            const completed = stats.completedEpisodeIds.includes(ep.id);
                            const isAi = ep.source === "ai";
                            return (
                              <div
                                key={ep.id}
                                className="flex items-center justify-between gap-3 rounded-[16px] border border-black/[0.045] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)] dark:border-white/[0.08] dark:bg-[#2C2C2E]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`ios-num inline-flex shrink-0 items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[11.5px] font-semibold ${
                                        isAi
                                          ? "bg-[#5856D6]/12 text-[#5856D6] dark:bg-[#5E5CE6]/22 dark:text-[#7D7AFF]"
                                          : "bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
                                      }`}
                                    >
                                      {isAi && <Sparkles className="h-3 w-3" />}
                                      EP.{String(epIdx + 1).padStart(2, "0")}
                                    </span>
                                    <span className="truncate text-[15px] font-semibold text-black dark:text-white">
                                      {primaryEpisodeTitle(ep.title)}
                                    </span>
                                    {completed && (
                                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34C759] dark:text-[#30D158]" />
                                    )}
                                  </div>
                                  <div className="mt-1 flex items-center gap-2 truncate text-[12px] text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.54)]">
                                    <span className="truncate">
                                      {cleanEpisodeSubtitle(ep.subtitle)}
                                    </span>
                                    <span className="opacity-30">·</span>
                                    <span className="ios-num shrink-0">
                                      {ep.targetWordIds.length} 词
                                    </span>
                                    <span className="ios-num inline-flex shrink-0 items-center gap-0.5">
                                      <Clock className="h-3 w-3" />
                                      {ep.estimatedMinutes ?? 3}m
                                    </span>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {isAi && (
                                    <button
                                      type="button"
                                      onClick={() => void deleteAiEpisode(ep.id)}
                                      aria-label="删除剧本"
                                      className="flex h-8 w-8 items-center justify-center rounded-full text-[rgba(60,60,67,0.48)] transition hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] dark:text-[rgba(235,235,245,0.45)]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => launchEpisode(ep)}
                                    className="lg-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold"
                                  >
                                    <Play className="h-3 w-3 fill-white" />
                                    阅读
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="rounded-[16px] border border-dashed border-black/[0.1] bg-white/80 px-4 py-3.5 text-[13px] leading-relaxed text-[rgba(60,60,67,0.62)] dark:border-white/[0.12] dark:bg-white/[0.03] dark:text-[rgba(235,235,245,0.58)]">
                            本章尚未生成剧目，点击下方按钮自动抽取 6 个未学词编排 3 分钟话剧。
                          </div>
                        )}

                        {/* Chapter Footer Action Row */}
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => openQuickGenerate(chapter)}
                            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#007AFF]/12 text-[13px] font-semibold text-[#007AFF] transition active:scale-[0.985] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
                          >
                            {chapterEps.length > 0 ? (
                              <>
                                <Plus className="h-4 w-4" />
                                AI 续写下一集
                              </>
                            ) : (
                              <>
                                <Wand2 className="h-4 w-4" />
                                AI 编排本章首幕
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openLexiconForChapter(effectiveBook, chapter.id)}
                            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-[rgba(118,118,128,0.11)] px-4 text-[13px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white"
                          >
                            <span>词海</span>
                            <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* Concentric Liquid Glass Quick-Generate Sheet */}
      <QuickGenerateSheet
        chapter={genTarget}
        onGenerate={async (params) => {
          const script = await generateNextEpisode(params);
          setExpandedChapterId(params.chapterId);
          launchEpisode(script);
        }}
        onClose={() => setGenTarget(null)}
      />
    </div>
  );
}
