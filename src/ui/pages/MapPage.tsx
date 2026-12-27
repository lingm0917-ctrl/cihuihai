import { useMemo, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Clock,
  Cloud,
  Flame,
  Image as ImageIcon,
  Play,
  Trash2,
  Wand2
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

/** Split "中文主标题 · English Title" into clean primary + secondary lines */
function splitTitle(title: string): { main: string; en?: string } {
  const parts = title.split(/\s*·\s*/);
  if (parts.length >= 2) {
    return { main: parts[0].trim(), en: parts.slice(1).join(" · ").trim() };
  }
  return { main: title.trim() };
}

export function MapPage() {
  const {
    activeBook,
    stats,
    progressMap,
    savedEpisodes,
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

  const [showAll22, setShowAll22] = useState(false);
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

  const dkTotalWords = useMemo(
    () => dkChapters.reduce((sum, c) => sum + c.wordCount, 0),
    [dkChapters]
  );

  const level = Math.floor(stats.xp / 250) + 1;
  const dailyPct = Math.min(100, Math.round((stats.dailyWordsReviewed / stats.dailyGoalWords) * 100));
  const dailyReached = stats.dailyWordsReviewed >= stats.dailyGoalWords;

  const playableChapters = useMemo(
    () => ieltsChapters.filter((c) => allEpisodes.some((ep) => ep.chapterId === c.id)),
    [ieltsChapters, allEpisodes]
  );
  const aiOnlyChapters = useMemo(
    () => ieltsChapters.filter((c) => !allEpisodes.some((ep) => ep.chapterId === c.id)),
    [ieltsChapters, allEpisodes]
  );

  const ieltsSavedEpisodes = useMemo(
    () => savedEpisodes.filter((ep) => !ep.chapterId.startsWith("dk")),
    [savedEpisodes]
  );
  const dkSavedEpisodes = useMemo(
    () => savedEpisodes.filter((ep) => ep.chapterId.startsWith("dk")),
    [savedEpisodes]
  );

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

  const findPrimaryEpisode = (chapterId: string): EpisodeScript | undefined =>
    allEpisodes.find((ep) => ep.chapterId === chapterId && ep.source === "builtin") ??
    allEpisodes.find((ep) => ep.chapterId === chapterId);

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

  const featuredChapter = playableChapters[0];
  const restPlayableChapters = playableChapters.slice(1);
  const featuredEpisode = featuredChapter ? findPrimaryEpisode(featuredChapter.id) : undefined;
  const featuredStats = featuredChapter
    ? getChapterStats(featuredChapter.id, featuredChapter.wordCount)
    : null;
  const featuredTitle = featuredEpisode ? splitTitle(featuredEpisode.title) : null;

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
            onChange={setActiveBook}
            options={[
              { value: "ielts_22", label: `雅思真经 · ${ieltsChapters.length}章` },
              { value: "dk_10000", label: `DK 图解 · ${dkChapters.length}主题` }
            ]}
          />
        </div>
      )}

      {/* ==================== BOOKSHELF A: IELTS 22 CHAPTERS ==================== */}
      {effectiveBook === "ielts_22" && (
        <>
          {featuredChapter && featuredEpisode && featuredStats && featuredTitle && (
            <section className="lg-paper mt-4 rounded-[28px] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-[0.06em] text-[#007AFF] dark:text-[#64B5FF]">
                  CH.{String(featuredChapter.order).padStart(2, "0")} · {featuredChapter.titleZh}
                </span>
                <span className="rounded-full bg-black/[0.045] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#AEAEB2]">
                  剩 {featuredStats.remaining} 词
                </span>
              </div>

              <h2 className="font-editorial mt-3 text-[24px] font-bold leading-tight tracking-tight text-[#1D1D1F] dark:text-white">
                {featuredTitle.main}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                {featuredTitle.en ? `${featuredTitle.en} · ` : ""}
                {cleanEpisodeSubtitle(featuredEpisode.subtitle)}
              </p>

              <div className="mt-5 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => launchEpisode(featuredEpisode)}
                  className="lg-btn-primary flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-[13.5px] font-semibold"
                >
                  <Play className="h-3.5 w-3.5 fill-white" />
                  {featuredStats.learned > 0 ? "继续阅读" : "开始阅读"}
                </button>
                <button
                  type="button"
                  onClick={() => openQuickGenerate(featuredChapter)}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-black/[0.055] px-4 text-[13px] font-semibold text-[#1D1D1F] transition hover:bg-black/[0.09] active:scale-95 dark:bg-white/[0.1] dark:text-white"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
                  AI 续写
                </button>
              </div>
            </section>
          )}

          {ieltsSavedEpisodes.length > 0 && (
            <section className="mt-7">
              <div className="mb-3 flex items-center justify-between px-0.5">
                <h2 className="text-[13px] font-semibold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
                  我的 AI 定制剧目 ({ieltsSavedEpisodes.length})
                </h2>
              </div>
              <div className="space-y-2.5">
                {ieltsSavedEpisodes.map((ep) => (
                  <div
                    key={ep.id}
                    className="lg-paper flex items-center justify-between gap-3 rounded-[22px] p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold text-[#1D1D1F] dark:text-white">
                        {ep.title}
                      </div>
                      <div className="mt-1 truncate text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {cleanEpisodeSubtitle(ep.subtitle)} · {ep.targetWordIds.length} 核心词
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void deleteAiEpisode(ep.id)}
                        aria-label="删除剧本"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] transition hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => launchEpisode(ep)}
                        className="lg-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-semibold"
                      >
                        <Play className="h-3 w-3 fill-white" />
                        阅读
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {restPlayableChapters.length > 0 && (
            <section className="mt-7">
              <div className="mb-3 flex items-center justify-between px-0.5">
                <h2 className="text-[13px] font-semibold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
                  更多已就绪章节 ({restPlayableChapters.length})
                </h2>
                <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">每幕约 3 分钟</span>
              </div>

              <div className="space-y-2.5">
                {restPlayableChapters.map((chapter) => {
                  const cStats = getChapterStats(chapter.id, chapter.wordCount);
                  const ep = findPrimaryEpisode(chapter.id);
                  const completed = ep ? stats.completedEpisodeIds.includes(ep.id) : false;

                  return (
                    <div key={chapter.id} className="lg-paper rounded-[22px] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
                              Ch.{String(chapter.order).padStart(2, "0")}
                            </span>
                            <span className="truncate text-[15px] font-semibold text-[#1D1D1F] dark:text-white">
                              {chapter.titleZh}
                            </span>
                            {completed && (
                              <span className="shrink-0 rounded-full bg-[#34C759]/14 px-2 py-0.5 text-[10px] font-semibold text-[#1B8A3A] dark:text-[#63E686]">
                                已通关
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                            <span>剩 {cStats.remaining} 词</span>
                            <span className="text-black/15 dark:text-white/15">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Clock className="h-3 w-3" />
                              {ep?.estimatedMinutes ?? 3}m
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openQuickGenerate(chapter)}
                            title="AI 续写本章新幕"
                            className="inline-flex h-8 items-center gap-1 rounded-full bg-black/[0.05] px-3 text-xs font-medium text-[#3A3A3C] transition hover:bg-black/[0.09] active:scale-95 dark:bg-white/[0.09] dark:text-[#E5E5EA]"
                          >
                            <Wand2 className="h-3 w-3 text-[#007AFF] dark:text-[#64B5FF]" />
                            续写
                          </button>
                          <button
                            type="button"
                            onClick={() => ep && launchEpisode(ep)}
                            className="lg-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-semibold"
                          >
                            <Play className="h-3 w-3 fill-white" />
                            开演
                          </button>
                        </div>
                      </div>

                      {cStats.learned > 0 && (
                        <div className="mt-3 flex items-center gap-2.5">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.1]">
                            <div
                              className={`h-full rounded-full ${
                                cStats.isMastered ? "bg-[#34C759]" : "bg-[#007AFF] dark:bg-[#0A84FF]"
                              }`}
                              style={{ width: `${Math.max(6, cStats.percent)}%` }}
                            />
                          </div>
                          <span className="shrink-0 font-mono text-[10.5px] text-[#86868B] dark:text-[#8E8E93]">
                            {cStats.learned}/{cStats.total}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="mt-7">
            <button
              type="button"
              onClick={() => setShowAll22((v) => !v)}
              className="lg-paper flex w-full items-center justify-between rounded-[20px] px-4 py-3.5 text-xs font-semibold text-[#1D1D1F] dark:text-white"
            >
              <span>其余 {aiOnlyChapters.length} 个真经主题章 · 一键 AI 开新幕</span>
              <ChevronDown
                className={`h-4 w-4 text-[#86868B] transition-transform ${
                  showAll22 ? "rotate-180" : ""
                }`}
              />
            </button>

            {showAll22 && (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {aiOnlyChapters.map((ch) => {
                  const cStats = getChapterStats(ch.id, ch.wordCount);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => openQuickGenerate(ch)}
                      className="lg-paper rounded-[22px] p-4 text-left transition hover:border-[#007AFF]/35 active:scale-[0.985]"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-semibold text-[#86868B] dark:text-[#8E8E93]">
                          Ch.{String(ch.order).padStart(2, "0")}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#86868B] dark:text-[#8E8E93]">
                          {cStats.remaining} 词
                        </span>
                      </div>
                      <div className="mt-2 text-[15px] font-semibold text-[#1D1D1F] dark:text-white">
                        {ch.titleZh}
                      </div>
                      <div className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
                        <Wand2 className="h-3 w-3" />
                        AI 开新幕
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ==================== BOOKSHELF B: DK 10,000 ILLUSTRATED ==================== */}
      {effectiveBook === "dk_10000" && (
        <>
          <section className="lg-paper mt-4 rounded-[28px] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-[#007AFF] dark:text-[#64B5FF]">
                <BookOpen className="h-3.5 w-3.5" />
                DK 英语 10000 词 · 实景图解
              </span>
              <span className="rounded-full bg-black/[0.045] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#AEAEB2]">
                {dkTotalWords.toLocaleString()} 词
              </span>
            </div>

            <h2 className="font-editorial mt-3 text-[22px] font-bold leading-tight tracking-tight text-[#1D1D1F] dark:text-white">
              14 大生活实景图解词库
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
              已自动去重雅思真经与基础 A1 词 · 每词配原书插画，读剧点词时自动出图联想
            </p>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => openLexiconForChapter("dk_10000", "all")}
                className="lg-btn-primary flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-[13.5px] font-semibold"
              >
                <ImageIcon className="h-4 w-4" />
                打开 DK 实景图鉴自由搜词
              </button>
            </div>
          </section>

          {dkSavedEpisodes.length > 0 && (
            <section className="mt-7">
              <div className="mb-3 flex items-center justify-between px-0.5">
                <h2 className="text-[13px] font-semibold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
                  我的 DK 场景剧目 ({dkSavedEpisodes.length})
                </h2>
              </div>
              <div className="space-y-2.5">
                {dkSavedEpisodes.map((ep) => (
                  <div
                    key={ep.id}
                    className="lg-paper flex items-center justify-between gap-3 rounded-[22px] p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold text-[#1D1D1F] dark:text-white">
                        {ep.title}
                      </div>
                      <div className="mt-1 truncate text-xs text-[#6E6E73] dark:text-[#98989D]">
                        {cleanEpisodeSubtitle(ep.subtitle)} · {ep.targetWordIds.length} 实景词
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void deleteAiEpisode(ep.id)}
                        aria-label="删除剧本"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#86868B] transition hover:bg-[#FF3B30]/10 hover:text-[#FF3B30]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => launchEpisode(ep)}
                        className="lg-btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-xs font-semibold"
                      >
                        <Play className="h-3 w-3 fill-white" />
                        阅读
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="mt-7">
            <div className="mb-3 flex items-center justify-between px-0.5">
              <h2 className="text-[13px] font-semibold tracking-tight text-[#6E6E73] dark:text-[#98989D]">
                按生活场景探索 ({dkChapters.length})
              </h2>
              <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">看图刷词 · AI 开剧</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {dkChapters.map((ch, idx) => (
                <div key={ch.id} className="lg-paper flex flex-col justify-between rounded-[22px] p-4">
                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono font-semibold text-[#007AFF] dark:text-[#64B5FF]">
                        DK {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="font-mono text-[10.5px] text-[#86868B] dark:text-[#8E8E93]">
                        {ch.wordCount} 词
                      </span>
                    </div>
                    <div className="mt-2 text-[15px] font-semibold leading-snug text-[#1D1D1F] dark:text-white">
                      {ch.titleZh}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                      {ch.titleEn}
                    </div>
                  </div>

                  <div className="mt-3.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openLexiconForChapter("dk_10000", ch.id)}
                      className="flex h-7 flex-1 items-center justify-center gap-1 rounded-full bg-black/[0.05] text-[11.5px] font-medium text-[#1D1D1F] transition hover:bg-black/[0.09] active:scale-95 dark:bg-white/[0.1] dark:text-[#F5F5F7]"
                    >
                      <ImageIcon className="h-3 w-3" />
                      看图
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickGenerate(ch)}
                      className="flex h-7 flex-1 items-center justify-center gap-1 rounded-full bg-[#007AFF]/[0.1] text-[11.5px] font-semibold text-[#0066CC] transition hover:bg-[#007AFF]/[0.18] active:scale-95 dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
                    >
                      <Wand2 className="h-3 w-3" />
                      AI 剧
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Concentric Liquid Glass Quick-Generate Sheet */}
      <QuickGenerateSheet
        chapter={genTarget}
        onGenerate={async (params) => {
          const script = await generateNextEpisode(params);
          launchEpisode(script);
        }}
        onClose={() => setGenTarget(null)}
      />
    </div>
  );
}
