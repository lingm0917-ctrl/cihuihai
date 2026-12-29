import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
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

    // Prefer an uncompleted AI episode, then an uncompleted builtin episode, then the latest episode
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
    <div className="px-4 pb-32 pt-6">
      {/* 1. Clean Single-Row Apple Top Bar */}
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-editorial text-[26px] font-bold leading-none tracking-tight text-[#1D1D1F] dark:text-white">
          词汇海
        </h1>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full bg-black/[0.05] px-2.5 text-xs font-semibold text-[#1D1D1F] dark:bg-white/[0.1] dark:text-[#F5F5F7]">
            <Flame className="h-3.5 w-3.5 text-[#FF9500]" />
            {stats.streakDays}d
          </div>
          {cloudOnline && (
            <button
              type="button"
              onClick={() => (cloudUser ? setActiveTab("settings") : setAuthModalOpen(true))}
              className={`inline-flex h-8 max-w-[96px] items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold transition active:scale-95 ${
                cloudUser
                  ? "bg-[#34C759]/14 text-[#1B8A3A] dark:bg-[#30D158]/20 dark:text-[#63E686]"
                  : "bg-[#007AFF]/[0.1] text-[#0066CC] hover:bg-[#007AFF]/[0.16] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
              }`}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{cloudUser ? cloudUser.username : "登录"}</span>
            </button>
          )}
        </div>
      </header>

      {/* 2. Quiet Slim Daily Goal Pill Bar */}
      <section className="mt-4 flex items-center gap-3 rounded-2xl bg-black/[0.035] px-3.5 py-2.5 dark:bg-white/[0.06]">
        <div className="flex shrink-0 items-center gap-1.5 text-xs">
          <span className="font-medium text-[#515154] dark:text-[#D1D1D6]">
            今日 {stats.dailyWordsReviewed}/{stats.dailyGoalWords} 词
          </span>
          {dailyReached && (
            <span className="rounded-full bg-[#34C759]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#1B8A3A] dark:text-[#63E686]">
              达标
            </span>
          )}
        </div>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.12]">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              dailyReached ? "bg-[#34C759]" : "bg-[#007AFF] dark:bg-[#0A84FF]"
            }`}
            style={{ width: `${Math.max(6, dailyPct)}%` }}
          />
        </div>
        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#86868B] dark:text-[#98989D]">
          L{level}
        </span>
      </section>

      {/* 3. Dual-Bookshelf Liquid Glass Segmented Switcher */}
      {hasDkShelf && (
        <div className="mt-4 flex justify-center">
          <GlassSegmentedControl
            layoutId="map-bookshelf-switch"
            size="md"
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
        </div>
      )}

      {/* 4. Lightweight 1-Row "Continue Reading" Quick Strip */}
      {continueEntry ? (
        <section className="lg-paper mt-4 flex items-center justify-between gap-3 rounded-[22px] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
              <span>继续阅读</span>
              <span className="text-black/20 dark:text-white/20">·</span>
              <span className="truncate font-medium text-[#6E6E73] dark:text-[#98989D]">
                {formatChapterCode(continueEntry.chapter.order, 0)} {continueEntry.chapter.titleZh}
              </span>
            </div>
            <div className="font-editorial mt-0.5 truncate text-[16px] font-bold text-[#1D1D1F] dark:text-white">
              {primaryEpisodeTitle(continueEntry.episode.title)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => launchEpisode(continueEntry.episode)}
            className="lg-btn-primary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
          >
            <Play className="h-3 w-3 fill-white" />
            继续
          </button>
        </section>
      ) : (
        <section className="lg-paper mt-4 flex items-center justify-between gap-3 rounded-[22px] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
              DK 实景图解剧场 · 14 主题
            </div>
            <div className="mt-0.5 truncate text-xs text-[#6E6E73] dark:text-[#98989D]">
              任选下方生活场景展开，即可按图刷词或一键 AI 编排生活剧
            </div>
          </div>
          <button
            type="button"
            onClick={() => openLexiconForChapter("dk_10000", "all")}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#007AFF]/[0.1] px-3 text-xs font-semibold text-[#0066CC] transition active:scale-95 dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
          >
            <Waves className="h-3.5 w-3.5" />
            进词海
          </button>
        </section>
      )}

      {/* 5. Unified Chapter Modules (Season -> Episodes Nested Architecture) */}
      <section className="mt-5">
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <h2 className="text-[12.5px] font-semibold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
            {effectiveBook === "dk_10000"
              ? `生活场景章节 (${currentChapters.length})`
              : `真经主题章节 (${currentChapters.length})`}
          </h2>
          <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
            {totalShelfEpisodes > 0 ? `已收录 ${totalShelfEpisodes} 幕剧集 · 点章节展开` : "点章节展开开演"}
          </span>
        </div>

        <div className="space-y-2.5">
          {orderedChapters.map((chapter, idx) => {
            const chapterEps = episodesByChapter[chapter.id] ?? [];
            const cStats = getChapterStats(chapter.id, chapter.wordCount);
            const isOpen = expandedChapterId === chapter.id;
            const code = formatChapterCode(chapter.order, idx);
            const aiCount = chapterEps.filter((e) => e.source === "ai").length;

            return (
              <div
                key={chapter.id}
                className={`lg-paper overflow-hidden rounded-[24px] transition-shadow ${
                  isOpen ? "ring-1 ring-[#007AFF]/20 dark:ring-[#0A84FF]/28" : ""
                }`}
              >
                {/* Chapter Big-Module Header */}
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedChapterId(isOpen ? null : chapter.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors active:bg-black/[0.02] dark:active:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
                        {code}
                      </span>
                      <span className="truncate text-[16px] font-semibold text-[#1D1D1F] dark:text-white">
                        {chapter.titleZh}
                      </span>
                      {chapterEps.length > 0 ? (
                        <span className="rounded-full bg-[#007AFF]/[0.09] px-2 py-0.5 text-[10px] font-semibold text-[#0066CC] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]">
                          {chapterEps.length} 幕{aiCount > 0 ? ` · 含 ${aiCount} 定制` : ""}
                        </span>
                      ) : (
                        <span className="rounded-full bg-black/[0.045] px-2 py-0.5 text-[10px] font-medium text-[#86868B] dark:bg-white/[0.08] dark:text-[#98989D]">
                          待开幕
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
                      <span className="truncate">{chapter.titleEn}</span>
                      <span className="text-black/15 dark:text-white/15">·</span>
                      <span className="shrink-0 font-mono text-[11px]">
                        {cStats.learned > 0
                          ? `已学 ${cStats.learned}/${cStats.total}`
                          : `共 ${cStats.total} 词`}
                      </span>
                    </div>

                    {cStats.learned > 0 && (
                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.1]">
                        <div
                          className={`h-full rounded-full ${
                            cStats.isMastered ? "bg-[#34C759]" : "bg-[#007AFF] dark:bg-[#0A84FF]"
                          }`}
                          style={{ width: `${Math.max(5, cStats.percent)}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[0.04] text-[#86868B] transition-transform duration-200 dark:bg-white/[0.08] dark:text-[#98989D] ${
                      isOpen ? "rotate-180 text-[#007AFF] dark:text-[#64B5FF]" : ""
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
                      className="overflow-hidden border-t border-black/[0.055] bg-[#F8F9FB]/85 dark:border-white/[0.07] dark:bg-white/[0.025]"
                    >
                      <div className="space-y-2 p-3">
                        {chapterEps.length > 0 ? (
                          chapterEps.map((ep, epIdx) => {
                            const completed = stats.completedEpisodeIds.includes(ep.id);
                            const isAi = ep.source === "ai";
                            return (
                              <div
                                key={ep.id}
                                className="flex items-center justify-between gap-2.5 rounded-[16px] border border-black/[0.055] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] dark:border-white/[0.07] dark:bg-[#242426]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                        isAi
                                          ? "bg-[#AF52DE]/12 text-[#8944AB] dark:bg-[#BF5AF2]/22 dark:text-[#DA8FFF]"
                                          : "bg-[#007AFF]/10 text-[#0066CC] dark:bg-[#0A84FF]/20 dark:text-[#64B5FF]"
                                      }`}
                                    >
                                      {isAi && <Sparkles className="h-2.5 w-2.5" />}
                                      EP.{String(epIdx + 1).padStart(2, "0")}
                                      {isAi ? " AI" : " 首播"}
                                    </span>
                                    <span className="truncate text-[14px] font-semibold text-[#1D1D1F] dark:text-white">
                                      {primaryEpisodeTitle(ep.title)}
                                    </span>
                                    {completed && (
                                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#34C759]" />
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                                    <span className="truncate">
                                      {cleanEpisodeSubtitle(ep.subtitle)}
                                    </span>
                                    <span className="text-black/15 dark:text-white/15">·</span>
                                    <span className="shrink-0">{ep.targetWordIds.length} 词</span>
                                    <span className="inline-flex shrink-0 items-center gap-0.5">
                                      <Clock className="h-2.5 w-2.5" />
                                      {ep.estimatedMinutes ?? 3}m
                                    </span>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  {isAi && (
                                    <button
                                      type="button"
                                      onClick={() => void deleteAiEpisode(ep.id)}
                                      aria-label="删除剧本"
                                      className="flex h-7 w-7 items-center justify-center rounded-full text-[#86868B] transition hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => launchEpisode(ep)}
                                    className="lg-btn-primary inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold"
                                  >
                                    <Play className="h-2.5 w-2.5 fill-white" />
                                    阅读
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="rounded-[16px] border border-dashed border-black/[0.1] bg-white/70 px-3.5 py-3 text-xs text-[#6E6E73] dark:border-white/[0.12] dark:bg-white/[0.03] dark:text-[#98989D]">
                            本章尚未生成剧目，点击下方按钮自动抽取 6 个未学词编排 3 分钟话剧。
                          </div>
                        )}

                        {/* Chapter Footer Action Row: Generate Next Episode + Jump to Chapter Vocab Ocean */}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => openQuickGenerate(chapter)}
                            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#007AFF]/[0.1] text-xs font-semibold text-[#0066CC] transition hover:bg-[#007AFF]/[0.16] active:scale-[0.985] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
                          >
                            {chapterEps.length > 0 ? (
                              <>
                                <Plus className="h-3.5 w-3.5" />
                                AI 续写本章下一集
                              </>
                            ) : (
                              <>
                                <Wand2 className="h-3.5 w-3.5" />
                                AI 编排本章首幕
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openLexiconForChapter(effectiveBook, chapter.id)}
                            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-black/[0.05] px-3.5 text-xs font-medium text-[#3A3A3C] transition hover:bg-black/[0.09] active:scale-95 dark:bg-white/[0.09] dark:text-[#E5E5EA]"
                          >
                            <Waves className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
                            词海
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
