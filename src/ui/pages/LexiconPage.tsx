import { useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  Check,
  ChevronDown,
  Flame,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  Volume2
} from "lucide-react";
import { apiClient } from "../../adapters/apiClient";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { MasteryStatus, VocabWord } from "../../domain/vocab";
import { useAppStore } from "../../store/appStore";
import { WordVisualFrame } from "../components/WordVisualFrame";
import { GlassIconDroplet, GlassSegmentedControl } from "../glass/LiquidGlass";

type FilterMode = "all" | "weak" | "learning" | "mastered" | "new";

const PAGE_SIZE = 50;

const STATUS_BADGE: Record<MasteryStatus, { label: string; cls: string }> = {
  new: {
    label: "未点亮",
    cls: "bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#98989D]"
  },
  learning: {
    label: "巩固中",
    cls: "bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]"
  },
  review: {
    label: "复习中",
    cls: "bg-[#007AFF]/10 text-[#0066CC] dark:bg-[#0A84FF]/20 dark:text-[#64B5FF]"
  },
  mastered: {
    label: "已掌握",
    cls: "bg-[#34C759]/14 text-[#1B8A3A] dark:bg-[#30D158]/20 dark:text-[#63E686]"
  }
};

const ENGLISH_QUERY_RE = /^[A-Za-z][A-Za-z\s'-]{1,48}$/;

export function LexiconPage() {
  const {
    activeBook,
    lexiconChapterJump,
    progressMap,
    preferences,
    cloudOnline,
    cloudUser,
    wordVisuals,
    visualLoadingIds,
    getChapters,
    getAllWords,
    setActiveBook,
    clearLexiconChapterJump,
    ensureWordVisual,
    lookupAndAddWordToDb,
    setAuthModalOpen,
    manualMarkWord
  } = useAppStore();

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [openVisualIds, setOpenVisualIds] = useState<Record<string, boolean>>({});
  const [addingWord, setAddingWord] = useState(false);
  const [addMsg, setAddMsg] = useState<string | null>(null);

  // Server-side paginated search state (keeps mobile smooth across 6,000+ words)
  const [remoteWords, setRemoteWords] = useState<VocabWord[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);

  const allChapters = getChapters();
  const allLocalWords = getAllWords();
  const audioState = useAudioState();
  const now = Date.now();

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
  const bookChapters = effectiveBook === "dk_10000" ? dkChapters : ieltsChapters;
  const bookChapterIds = useMemo(() => new Set(bookChapters.map((c) => c.id)), [bookChapters]);

  // Honor jump target from MapPage ("看图" button on a DK theme card)
  useEffect(() => {
    if (!lexiconChapterJump) return;
    setChapterFilter(lexiconChapterJump);
    setFilter("all");
    setQuery("");
    clearLexiconChapterJump();
  }, [lexiconChapterJump, clearLexiconChapterJump]);

  // Reset chapter filter cleanly when switching bookshelf if selected chapter doesn't belong
  useEffect(() => {
    if (chapterFilter !== "all" && !bookChapterIds.has(chapterFilter)) {
      setChapterFilter("all");
    }
  }, [bookChapterIds, chapterFilter]);

  // Debounce search query for smooth typing
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  // Fetch paginated words from backend whenever book / chapter / debounced query changes
  useEffect(() => {
    if (!cloudOnline) {
      setRemoteWords([]);
      setHasMore(false);
      return;
    }
    let cancelled = false;
    setRemoteLoading(true);
    setOffset(0);

    void apiClient
      .searchWords({
        book: effectiveBook,
        chapterId: chapterFilter !== "all" ? chapterFilter : undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset: 0
      })
      .then((rows) => {
        if (cancelled) return;
        setRemoteWords(rows);
        setHasMore(rows.length === PAGE_SIZE);
      })
      .catch(() => {
        if (cancelled) return;
        setRemoteWords([]);
        setHasMore(false);
      })
      .finally(() => {
        if (!cancelled) setRemoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cloudOnline, effectiveBook, chapterFilter, debouncedQuery]);

  const handleLoadMore = async () => {
    if (!cloudOnline || loadingMore || !hasMore) return;
    const nextOffset = offset + PAGE_SIZE;
    setLoadingMore(true);
    try {
      const more = await apiClient.searchWords({
        book: effectiveBook,
        chapterId: chapterFilter !== "all" ? chapterFilter : undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset: nextOffset
      });
      setRemoteWords((prev) => {
        const seen = new Set(prev.map((w) => w.id));
        const merged = [...prev];
        for (const w of more) {
          if (!seen.has(w.id)) merged.push(w);
        }
        return merged;
      });
      setOffset(nextOffset);
      setHasMore(more.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  };

  // Combine server paginated results with local offline/custom words cleanly
  const sourceWords = useMemo(() => {
    if (!cloudOnline) {
      return allLocalWords.filter((w) => bookChapterIds.has(w.chapterId));
    }
    if (filter === "weak" || filter === "learning" || filter === "mastered") {
      // Include all known local/studied words from this book so progress filters stay accurate
      const map = new Map<string, VocabWord>();
      for (const w of remoteWords) map.set(w.id, w);
      for (const w of allLocalWords) {
        if (bookChapterIds.has(w.chapterId) && !map.has(w.id)) {
          map.set(w.id, w);
        }
      }
      return Array.from(map.values());
    }
    return remoteWords;
  }, [allLocalWords, bookChapterIds, cloudOnline, filter, remoteWords]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceWords.filter((w) => {
      if (chapterFilter !== "all" && w.chapterId !== chapterFilter) return false;
      const p = progressMap[w.id];
      const status: MasteryStatus = p?.status ?? "new";
      if (filter === "weak") {
        const isWeak =
          p && (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now);
        if (!isWeak) return false;
      } else if (filter === "learning" && status !== "learning" && status !== "review") {
        return false;
      } else if (filter === "mastered" && status !== "mastered") {
        return false;
      } else if (filter === "new" && status !== "new") {
        return false;
      }

      if (!q) return true;
      return (
        w.lemma.toLowerCase().includes(q) ||
        w.coreMeaningZh.toLowerCase().includes(q) ||
        w.ieltsSynonyms.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [chapterFilter, filter, now, progressMap, query, sourceWords]);

  const bookSummary = useMemo(() => {
    const total = bookChapters.reduce((sum, c) => sum + c.wordCount, 0);
    let mastered = 0;
    let unlocked = 0;
    for (const w of allLocalWords) {
      if (!bookChapterIds.has(w.chapterId)) continue;
      const p = progressMap[w.id];
      if (p && p.status !== "new") unlocked += 1;
      if (p?.status === "mastered") mastered += 1;
    }
    return { total: Math.max(total, unlocked), unlocked, mastered };
  }, [allLocalWords, bookChapterIds, bookChapters, progressMap]);

  const trimmedQuery = query.trim();
  const canLookupNewWord =
    cloudOnline &&
    !remoteLoading &&
    debouncedQuery === trimmedQuery &&
    ENGLISH_QUERY_RE.test(trimmedQuery) &&
    !sourceWords.some((w) => w.lemma.toLowerCase() === trimmedQuery.toLowerCase());

  const handleLookupAndAdd = async () => {
    if (!cloudUser) {
      setAuthModalOpen(true);
      return;
    }
    setAddingWord(true);
    setAddMsg(null);
    try {
      const res = await lookupAndAddWordToDb(
        trimmedQuery,
        chapterFilter !== "all" ? chapterFilter : undefined
      );
      setAddMsg(
        res.created
          ? `已从云端检索并收录「${res.word.lemma}」至词库！`
          : `「${res.word.lemma}」已在词库中，已为你定位。`
      );
      setFilter("all");
      setChapterFilter("all");
      setQuery(res.word.lemma);
      setRemoteWords((prev) =>
        prev.some((w) => w.id === res.word.id) ? prev : [res.word, ...prev]
      );
    } catch (err) {
      setAddMsg(err instanceof Error ? err.message : "检索收录失败，请稍后重试");
    } finally {
      setAddingWord(false);
    }
  };

  const toggleWordVisual = (wordId: string) => {
    const nextOpen = !openVisualIds[wordId];
    setOpenVisualIds((prev) => ({ ...prev, [wordId]: nextOpen }));
    if (nextOpen && cloudOnline && wordVisuals[wordId]?.status !== "ready") {
      void ensureWordVisual(wordId);
    }
  };

  return (
    <div className="px-4 pb-32 pt-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#86868B] dark:text-[#8E8E93]">
          {effectiveBook === "dk_10000" ? "DK ILLUSTRATED LEXICON" : "VOCABULARY LEXICON"}
        </p>
        <h1 className="font-editorial mt-0.5 text-[26px] font-bold tracking-tight text-[#1D1D1F] dark:text-white">
          {effectiveBook === "dk_10000" ? "DK 实景图鉴" : "真经词汇图鉴"}
        </h1>
        <p className="mt-1 text-xs text-[#6E6E73] dark:text-[#98989D]">
          {effectiveBook === "dk_10000"
            ? `收录 ${bookSummary.total.toLocaleString()} 词 · 均含原书实景插画与整页图解`
            : `共 ${bookSummary.total.toLocaleString()} 词 · 已点亮 ${bookSummary.unlocked} · 已掌握 ${bookSummary.mastered}（输新词可直接入库）`}
        </p>
      </header>

      {/* Dual-Bookshelf Switcher */}
      {hasDkShelf && (
        <div className="mt-4 flex justify-center">
          <GlassSegmentedControl
            layoutId="lexicon-bookshelf-switch"
            size="md"
            value={effectiveBook}
            onChange={(book) => {
              setActiveBook(book);
              setChapterFilter("all");
              setFilter("all");
            }}
            options={[
              { value: "ielts_22", label: "雅思真经" },
              { value: "dk_10000", label: "DK 实景图解" }
            ]}
          />
        </div>
      )}

      {/* Search & Chapter Select — 40px Apple row rhythm */}
      <div className="mt-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAddMsg(null);
            }}
            placeholder={
              effectiveBook === "dk_10000"
                ? "搜英文或中文词"
                : "搜词 / 输新词入库"
            }
            className="lg-input h-10 w-full rounded-full pl-9 pr-3.5 text-sm placeholder:text-[#86868B]"
          />
        </div>
        <div className="lg-input relative flex h-10 max-w-[148px] shrink-0 items-center gap-1.5 rounded-full px-3.5">
          <span className="truncate text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
            {chapterFilter === "all"
              ? effectiveBook === "dk_10000"
                ? "全部主题"
                : "全部章节"
              : (() => {
                  const idx = bookChapters.findIndex((c) => c.id === chapterFilter);
                  const found = idx >= 0 ? bookChapters[idx] : undefined;
                  if (!found) return "全部章节";
                  return effectiveBook === "dk_10000"
                    ? `${String(idx + 1).padStart(2, "0")} ${found.titleZh}`
                    : `Ch.${String(found.order).padStart(2, "0")} ${found.titleZh}`;
                })()}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#86868B]" />
          <select
            aria-label="筛选章节"
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          >
            <option value="all">{effectiveBook === "dk_10000" ? "全部主题" : "全部章节"}</option>
            {bookChapters.map((c, idx) => (
              <option key={c.id} value={c.id}>
                {effectiveBook === "dk_10000"
                  ? `${String(idx + 1).padStart(2, "0")} ${c.titleZh} (${c.wordCount})`
                  : `Ch.${String(c.order).padStart(2, "0")} ${c.titleZh} (${c.wordCount})`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Direct Cloud Lookup-and-Add Banner when searching a new English word */}
      {canLookupNewWord && (
        <div className="lg-paper mt-3 flex items-center justify-between gap-3 rounded-2xl p-3">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#1D1D1F] dark:text-white">
              收录新词「{trimmedQuery}」到云端词库
            </div>
            <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
              自动补全音标、释义、雅思考点与同义替换
            </div>
          </div>
          <button
            type="button"
            disabled={addingWord}
            onClick={() => void handleLookupAndAdd()}
            className="lg-btn-primary inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold disabled:opacity-50"
          >
            {addingWord ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            检索入库
          </button>
        </div>
      )}

      {addMsg && (
        <p className="mt-2.5 px-1 text-xs font-medium text-[#1B8A3A] dark:text-[#63E686]">
          {addMsg}
        </p>
      )}

      {/* Filter Pills */}
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["all", "全部"],
            ["weak", "待巩固"],
            ["learning", "学习中"],
            ["mastered", "已掌握"],
            ["new", "未点亮"]
          ] as Array<[FilterMode, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-medium transition ${
              filter === key
                ? "bg-[#1D1D1F] text-white dark:bg-white dark:text-[#1D1D1F]"
                : "bg-black/[0.05] text-[#515154] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:text-[#AEAEB2]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Word Cards */}
      <div className="mt-4 space-y-2.5">
        {remoteLoading ? (
          <div className="lg-paper flex items-center justify-center gap-2 rounded-[24px] p-8 text-xs text-[#6E6E73] dark:text-[#98989D]">
            <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
            正在检索词库...
          </div>
        ) : filtered.length === 0 ? (
          <div className="lg-paper rounded-[24px] p-8 text-center text-sm text-[#6E6E73] dark:text-[#98989D]">
            {canLookupNewWord
              ? "点击上方「检索入库」即可自动补全并收录该词！"
              : "当前筛选条件下暂无词条，换个关键词或去剧场点亮更多词卡吧！"}
          </div>
        ) : (
          <>
            {filtered.map((word) => {
              const prog = progressMap[word.id];
              const status: MasteryStatus = prog?.status ?? "new";
              const badge = STATUS_BADGE[status];
              const audioKey = `lex:${word.id}`;
              const isPlaying =
                audioState.status === "playing" && audioState.activeKey === audioKey;
              const isLoading =
                audioState.status === "loading" && audioState.activeKey === audioKey;
              const visualOpen = Boolean(openVisualIds[word.id]);
              const visual = wordVisuals[word.id];
              const isDkWord = word.chapterId.startsWith("dk");

              return (
                <div key={word.id} className="lg-paper rounded-[22px] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-editorial text-[18px] font-bold text-[#1D1D1F] dark:text-white">
                          {word.lemma}
                        </span>
                        {word.phoneticUK && (
                          <span className="font-mono text-xs text-[#6E6E73] dark:text-[#98989D]">
                            {preferences.accent === "en-US" && word.phoneticUS
                              ? word.phoneticUS
                              : word.phoneticUK}
                          </span>
                        )}
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#3A3A3C] dark:text-[#E5E5EA]">
                        <span className="mr-1 font-medium text-[#0066CC] dark:text-[#64B5FF]">
                          {word.pos}
                        </span>
                        {word.coreMeaningZh}
                      </p>
                    </div>

                    <GlassIconDroplet
                      onClick={() =>
                        speechSynthesizer.speakWord(
                          word.lemma,
                          preferences.accent,
                          preferences.speechRate,
                          preferences.voiceGender,
                          audioKey
                        )
                      }
                      ariaLabel={`朗读 ${word.lemma}`}
                      active={isPlaying}
                      size="sm"
                    >
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className={`h-3.5 w-3.5 ${isPlaying ? "animate-pulse" : ""}`} />
                      )}
                    </GlassIconDroplet>
                  </div>

                  {visualOpen && (
                    <div className="mt-3">
                      <WordVisualFrame
                        visual={visual}
                        loading={Boolean(visualLoadingIds[word.id])}
                        stage={2}
                        compact
                        onRequestGenerate={
                          cloudOnline ? () => void ensureWordVisual(word.id) : undefined
                        }
                      />
                    </div>
                  )}

                  {word.ieltsSynonyms.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {word.ieltsSynonyms.map((syn) => (
                        <span
                          key={syn}
                          className="rounded-full bg-[#007AFF]/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]"
                        >
                          {syn}
                        </span>
                      ))}
                    </div>
                  )}

                  {word.etymologyHint && (
                    <p className="mt-2 text-xs leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
                      {word.etymologyHint}
                    </p>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-black/[0.06] pt-2.5 text-[11px] dark:border-white/[0.08]">
                    <span className="font-mono text-[#86868B] dark:text-[#8E8E93]">
                      {isDkWord ? "DK 实景图" : `Band ${word.bandLevel.toFixed(1)}`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {cloudOnline && (
                        <button
                          type="button"
                          onClick={() => toggleWordVisual(word.id)}
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition ${
                            visualOpen
                              ? "bg-[#007AFF]/14 text-[#0066CC] dark:bg-[#0A84FF]/22 dark:text-[#64B5FF]"
                              : "bg-black/[0.045] text-[#515154] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
                          }`}
                        >
                          <ImageIcon className="h-3 w-3" />
                          {visualOpen ? "收起图" : "联想图"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void manualMarkWord(word.id, "hard")}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition ${
                          prog?.manualOverride === "hard"
                            ? "bg-[#FF3B30]/14 text-[#D70015] ring-1 ring-[#FF3B30]/35 dark:bg-[#FF453A]/22 dark:text-[#FF6961]"
                            : "bg-black/[0.045] text-[#515154] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
                        }`}
                      >
                        <Flame className="h-3 w-3" />
                        标难
                      </button>
                      <button
                        type="button"
                        onClick={() => void manualMarkWord(word.id, "slashed")}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 font-medium transition ${
                          prog?.manualOverride === "slashed"
                            ? "bg-[#34C759]/16 text-[#1B8A3A] ring-1 ring-[#34C759]/35 dark:bg-[#30D158]/22 dark:text-[#63E686]"
                            : "bg-black/[0.045] text-[#515154] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
                        }`}
                      >
                        {prog?.manualOverride === "slashed" ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <BookOpenCheck className="h-3 w-3" />
                        )}
                        斩词
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {cloudOnline && hasMore && (filter === "all" || filter === "new") && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="lg-paper flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold text-[#007AFF] transition active:scale-[0.99] disabled:opacity-60 dark:text-[#64B5FF]"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    正在加载更多...
                  </>
                ) : (
                  "加载更多词条"
                )}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
