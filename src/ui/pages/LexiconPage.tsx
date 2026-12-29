import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpenCheck,
  Check,
  ChevronDown,
  Clapperboard,
  Flame,
  Image as ImageIcon,
  Loader2,
  Orbit,
  Play,
  Plus,
  Search,
  Volume2
} from "lucide-react";
import { apiClient } from "../../adapters/apiClient";
import { lookupQuickGlossOnline } from "../../adapters/quickGlossLookup";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { MasteryStatus, VocabWord } from "../../domain/vocab";
import {
  buildLocalConstellation,
  buildWordBacklinkIndex,
  type ConstellationNode
} from "../../engine/knowledgeGraph";
import { useAppStore } from "../../store/appStore";
import { useSessionStore } from "../../store/sessionStore";
import {
  VocabOceanHeader,
  type OceanDepthFilter,
  type OceanViewMode
} from "../components/VocabOceanHeader";
import { WordConstellationGraph } from "../components/WordConstellationGraph";
import { WordVisualFrame } from "../components/WordVisualFrame";
import { GlassIconDroplet, GlassSegmentedControl } from "../glass/LiquidGlass";

const PAGE_SIZE = 50;

const STATUS_BADGE: Record<MasteryStatus, { label: string; cls: string }> = {
  new: {
    label: "未探索",
    cls: "bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#98989D]"
  },
  learning: {
    label: "浅海待捞",
    cls: "bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]"
  },
  review: {
    label: "洋流在学",
    cls: "bg-[#007AFF]/10 text-[#0066CC] dark:bg-[#0A84FF]/20 dark:text-[#64B5FF]"
  },
  mastered: {
    label: "深海珍珠",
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
    getAllWordMap,
    getAllEpisodes,
    setActiveBook,
    clearLexiconChapterJump,
    ensureWordVisual,
    lookupAndAddWordToDb,
    setAuthModalOpen,
    manualMarkWord
  } = useAppStore();
  const launchEpisode = useSessionStore((s) => s.launchEpisode);

  const [viewMode, setViewMode] = useState<OceanViewMode>("catalog");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<OceanDepthFilter>("all");
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [openVisualIds, setOpenVisualIds] = useState<Record<string, boolean>>({});
  const [openBacklinkIds, setOpenBacklinkIds] = useState<Record<string, boolean>>({});
  const [addingWord, setAddingWord] = useState(false);
  const [addMsg, setAddMsg] = useState<string | null>(null);

  // Constellation roaming state
  const [focusWord, setFocusWord] = useState<VocabWord | null>(null);
  const [focusTrail, setFocusTrail] = useState<VocabWord[]>([]);
  const [loadingNodeLabel, setLoadingNodeLabel] = useState<string | null>(null);
  const [transientSynonymMsg, setTransientSynonymMsg] = useState<{
    lemma: string;
    zh?: string;
    en?: string;
  } | null>(null);

  // Server-side paginated search state
  const [remoteWords, setRemoteWords] = useState<VocabWord[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);

  const allChapters = getChapters();
  const allLocalWords = getAllWords();
  const wordMap = getAllWordMap();
  const allEpisodes = getAllEpisodes();
  const audioState = useAudioState();
  const now = Date.now();

  const episodeMap = useMemo(
    () => Object.fromEntries(allEpisodes.map((ep) => [ep.id, ep])),
    [allEpisodes]
  );

  // Reverse knowledge-base index: wordId -> episodes & real dialogue snippets
  const backlinkIndex = useMemo(
    () => buildWordBacklinkIndex(allEpisodes, wordMap),
    [allEpisodes, wordMap]
  );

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

  // Honor jump target from MapPage ("词海" button on any chapter)
  useEffect(() => {
    if (!lexiconChapterJump) return;
    setChapterFilter(lexiconChapterJump);
    setFilter("all");
    setQuery("");
    setViewMode("catalog");
    clearLexiconChapterJump();
  }, [lexiconChapterJump, clearLexiconChapterJump]);

  // Reset chapter filter cleanly when switching bookshelf if selected chapter doesn't belong
  useEffect(() => {
    if (chapterFilter !== "all" && !bookChapterIds.has(chapterFilter)) {
      setChapterFilter("all");
    }
  }, [bookChapterIds, chapterFilter]);

  // Debounce search query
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

  // Ocean depth statistics for the tidal header
  const oceanStats = useMemo(() => {
    const total = bookChapters.reduce((sum, c) => sum + c.wordCount, 0);
    let weak = 0;
    let learning = 0;
    let mastered = 0;
    const seen = new Set<string>();
    for (const w of [...allLocalWords, ...remoteWords]) {
      if (seen.has(w.id) || !bookChapterIds.has(w.chapterId)) continue;
      seen.add(w.id);
      const p = progressMap[w.id];
      if (!p || p.status === "new") continue;
      if (p.status === "mastered") {
        mastered += 1;
      } else if (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now) {
        weak += 1;
      } else {
        learning += 1;
      }
    }
    return {
      total: Math.max(total, weak + learning + mastered),
      weak,
      learning,
      mastered
    };
  }, [allLocalWords, bookChapterIds, bookChapters, now, progressMap, remoteWords]);

  // Candidate pool for constellation neighbor resolution
  const constellationPool = useMemo(() => {
    const map = new Map<string, VocabWord>();
    for (const w of allLocalWords) map.set(w.id, w);
    for (const w of remoteWords) {
      if (!map.has(w.id)) map.set(w.id, w);
    }
    return Array.from(map.values());
  }, [allLocalWords, remoteWords]);

  // Keep a valid focus word whenever entering Constellation mode or switching books
  const activeFocusWord = useMemo(() => {
    if (focusWord && bookChapterIds.has(focusWord.chapterId)) return focusWord;
    // Prefer a rich word with backlinks & synonyms for an impressive immediate constellation
    const bookPool = filtered.length > 0 ? filtered : sourceWords;
    const rich = bookPool.find(
      (w) => (backlinkIndex[w.id]?.length ?? 0) > 0 && w.ieltsSynonyms.length > 0
    );
    return rich ?? bookPool[0] ?? constellationPool.find((w) => bookChapterIds.has(w.chapterId)) ?? null;
  }, [backlinkIndex, bookChapterIds, constellationPool, filtered, focusWord, sourceWords]);

  // Automatically fetch cached visual for the center focus word in Constellation view
  useEffect(() => {
    if (viewMode !== "constellation" || !activeFocusWord || !cloudOnline) return;
    if (wordVisuals[activeFocusWord.id]?.status === "ready") return;
    void ensureWordVisual(activeFocusWord.id);
  }, [activeFocusWord, cloudOnline, ensureWordVisual, viewMode, wordVisuals]);

  const constellationNodes = useMemo(() => {
    if (!activeFocusWord) return [];
    return buildLocalConstellation({
      center: activeFocusWord,
      candidatePool: constellationPool,
      backlinks: backlinkIndex[activeFocusWord.id] ?? [],
      progressMap,
      maxNodes: 8
    });
  }, [activeFocusWord, backlinkIndex, constellationPool, progressMap]);

  const enterConstellationFor = (word: VocabWord) => {
    if (activeFocusWord && activeFocusWord.id !== word.id) {
      setFocusTrail((prev) => [...prev.slice(-7), activeFocusWord]);
    }
    setFocusWord(word);
    setTransientSynonymMsg(null);
    setViewMode("constellation");
  };

  const handleJumpToSynonym = async (synonymRaw: string) => {
    const syn = synonymRaw.trim();
    if (!syn) return;
    setTransientSynonymMsg(null);

    // 1. Check local pool first
    const localHit = constellationPool.find(
      (w) => w.lemma.toLowerCase() === syn.toLowerCase()
    );
    if (localHit) {
      enterConstellationFor(localHit);
      return;
    }

    // 2. Search backend across ALL 7,736 words (IELTS + DK)
    if (cloudOnline) {
      setLoadingNodeLabel(syn);
      try {
        const matches = await apiClient.searchWords({ q: syn, limit: 8, offset: 0 });
        const exact =
          matches.find((w) => w.lemma.toLowerCase() === syn.toLowerCase()) ?? matches[0];
        if (exact && exact.lemma.toLowerCase() === syn.toLowerCase()) {
          // Ensure shelf switches smoothly if synonym belongs to the other bookshelf
          const targetBook = exact.chapterId.startsWith("dk") ? "dk_10000" : "ielts_22";
          if (targetBook !== effectiveBook && hasDkShelf) {
            setActiveBook(targetBook);
          }
          setRemoteWords((prev) =>
            prev.some((w) => w.id === exact.id) ? prev : [exact, ...prev]
          );
          if (activeFocusWord) {
            setFocusTrail((prev) => [...prev.slice(-7), activeFocusWord]);
          }
          setFocusWord(exact);
          setViewMode("constellation");
          return;
        }
        // Fallback: quick gloss preview with 1-tap add-to-ocean option
        const gloss = await lookupQuickGlossOnline(syn);
        setTransientSynonymMsg({
          lemma: gloss.lemma || syn,
          zh: gloss.zh,
          en: gloss.en
        });
        setViewMode("constellation");
      } finally {
        setLoadingNodeLabel(null);
      }
      return;
    }

    // Offline fallback: put into search bar in catalog mode
    setQuery(syn);
    setViewMode("catalog");
  };

  const handleSelectConstellationNode = (node: ConstellationNode) => {
    if (node.kind === "episode" && node.episodeId) {
      const ep = episodeMap[node.episodeId];
      if (ep) launchEpisode(ep);
      return;
    }
    if (node.word) {
      enterConstellationFor(node.word);
      return;
    }
    void handleJumpToSynonym(node.label);
  };

  const handleShuffleFocus = () => {
    const pool = filtered.length > 1 ? filtered : sourceWords;
    if (pool.length <= 1) return;
    const candidates = pool.filter((w) => w.id !== activeFocusWord?.id);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    if (pick) {
      setTransientSynonymMsg(null);
      if (activeFocusWord) setFocusTrail((prev) => [...prev.slice(-7), activeFocusWord]);
      setFocusWord(pick);
    }
  };

  const trimmedQuery = query.trim();
  const canLookupNewWord =
    cloudOnline &&
    !remoteLoading &&
    debouncedQuery === trimmedQuery &&
    ENGLISH_QUERY_RE.test(trimmedQuery) &&
    !sourceWords.some((w) => w.lemma.toLowerCase() === trimmedQuery.toLowerCase());

  const handleLookupAndAdd = async (explicitWord?: string) => {
    const target = (explicitWord ?? trimmedQuery).trim();
    if (!target) return;
    if (!cloudUser) {
      setAuthModalOpen(true);
      return;
    }
    setAddingWord(true);
    setAddMsg(null);
    try {
      const res = await lookupAndAddWordToDb(
        target,
        chapterFilter !== "all" ? chapterFilter : undefined
      );
      setAddMsg(
        res.created
          ? `已从云端检索并收录「${res.word.lemma}」至词海！`
          : `「${res.word.lemma}」已在词海中，已为你定位。`
      );
      setFilter("all");
      setChapterFilter("all");
      setTransientSynonymMsg(null);
      setRemoteWords((prev) =>
        prev.some((w) => w.id === res.word.id) ? prev : [res.word, ...prev]
      );
      if (viewMode === "constellation") {
        setFocusWord(res.word);
      } else {
        setQuery(res.word.lemma);
      }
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

  const renderWordCard = (word: VocabWord, opts?: { expandedVisualDefault?: boolean; isFocusCard?: boolean }) => {
    const prog = progressMap[word.id];
    const status: MasteryStatus = prog?.status ?? "new";
    const badge = STATUS_BADGE[status];
    const audioKey = `lex:${word.id}`;
    const isPlaying = audioState.status === "playing" && audioState.activeKey === audioKey;
    const isLoading = audioState.status === "loading" && audioState.activeKey === audioKey;
    const visualOpen = opts?.expandedVisualDefault ? true : Boolean(openVisualIds[word.id]);
    const visual = wordVisuals[word.id];
    const isDkWord = word.chapterId.startsWith("dk");
    const backlinks = backlinkIndex[word.id] ?? [];
    const backlinkOpen = opts?.isFocusCard ? backlinks.length > 0 : Boolean(openBacklinkIds[word.id]);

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

        {/* Smooth Visual Frame */}
        <AnimatePresence initial={false}>
          {visualOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22 }}
              className="mt-3 overflow-hidden"
            >
              <WordVisualFrame
                visual={visual}
                loading={Boolean(visualLoadingIds[word.id])}
                stage={2}
                compact
                onRequestGenerate={
                  cloudOnline ? () => void ensureWordVisual(word.id) : undefined
                }
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interactive Knowledge-Base Synonym Links (tap to hop in Constellation!) */}
        {word.ieltsSynonyms.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {word.ieltsSynonyms.map((syn) => (
              <button
                key={syn}
                type="button"
                onClick={() => void handleJumpToSynonym(syn)}
                title={`点击在词海星图中探索 ${syn}`}
                className="inline-flex items-center gap-1 rounded-full bg-[#007AFF]/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-[#0066CC] transition hover:bg-[#007AFF]/[0.16] active:scale-95 dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]"
              >
                <span className="h-1 w-1 rounded-full bg-current opacity-60" />
                {syn}
              </button>
            ))}
          </div>
        )}

        {/* Episode Backlink Chips (Knowledge Base Bidirectional Links) */}
        {backlinks.length > 0 && (
          <div className="mt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {backlinks.map((bl) => {
                const epTitle = bl.episodeTitle.split(/\s*·\s*/)[0].trim();
                return (
                  <button
                    key={bl.episodeId}
                    type="button"
                    onClick={() =>
                      setOpenBacklinkIds((prev) => ({
                        ...prev,
                        [word.id]: !prev[word.id]
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#AF52DE]/[0.1] px-2.5 py-0.5 text-[11px] font-medium text-[#7B2FA3] transition hover:bg-[#AF52DE]/[0.16] dark:bg-[#BF5AF2]/[0.18] dark:text-[#E2A8FF]"
                  >
                    <Clapperboard className="h-3 w-3" />
                    出场于 · {epTitle}
                  </button>
                );
              })}
            </div>

            <AnimatePresence initial={false}>
              {backlinkOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mt-2 space-y-1.5 overflow-hidden"
                >
                  {backlinks.map((bl) => {
                    const ep = episodeMap[bl.episodeId];
                    return (
                      <div
                        key={bl.episodeId}
                        className="rounded-2xl border border-[#AF52DE]/15 bg-[#AF52DE]/[0.04] px-3 py-2 text-xs dark:border-[#BF5AF2]/20 dark:bg-[#BF5AF2]/[0.08]"
                      >
                        {bl.snippetEn && (
                          <p className="font-editorial text-[12.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
                            “{bl.snippetEn.replace(/^["“]+|["”]+$/g, "")}”
                          </p>
                        )}
                        {bl.snippetZh && (
                          <p className="mt-0.5 text-[11px] text-[#6E6E73] dark:text-[#AEAEB2]">
                            {bl.snippetZh}
                          </p>
                        )}
                        {ep && (
                          <button
                            type="button"
                            onClick={() => launchEpisode(ep)}
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#7B2FA3] hover:underline dark:text-[#E2A8FF]"
                          >
                            <Play className="h-2.5 w-2.5 fill-current" />
                            重游《{bl.episodeTitle.split(/\s*·\s*/)[0].trim()}》
                          </button>
                        )}
                      </div>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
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
            {!opts?.isFocusCard && (
              <button
                type="button"
                onClick={() => enterConstellationFor(word)}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-black/[0.045] px-2.5 font-medium text-[#515154] transition hover:bg-[#007AFF]/12 hover:text-[#0066CC] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
              >
                <Orbit className="h-3 w-3" />
                星图
              </button>
            )}
            {cloudOnline && !opts?.expandedVisualDefault && (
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
  };

  return (
    <div className="px-4 pb-32 pt-5">
      {/* 1. Dynamic "词汇海" Tidal Water-Level Knowledge Base Header */}
      <VocabOceanHeader
        book={effectiveBook}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        totalWords={oceanStats.total}
        weakCount={oceanStats.weak}
        learningCount={oceanStats.learning}
        masteredCount={oceanStats.mastered}
        activeFilter={filter}
        onSelectFilter={(f) => {
          setFilter(f);
          if (viewMode === "constellation") setViewMode("catalog");
        }}
      />

      {/* 2. Dual-Bookshelf Switcher */}
      {hasDkShelf && (
        <div className="mt-3.5 flex justify-center">
          <GlassSegmentedControl
            layoutId="lexicon-bookshelf-switch"
            size="md"
            value={effectiveBook}
            onChange={(book) => {
              setActiveBook(book);
              setChapterFilter("all");
              setFilter("all");
              setFocusWord(null);
              setFocusTrail([]);
              setTransientSynonymMsg(null);
            }}
            options={[
              { value: "ielts_22", label: "雅思真经" },
              { value: "dk_10000", label: "DK 实景图解" }
            ]}
          />
        </div>
      )}

      {/* 3. Search & Chapter Select — 40px Apple row rhythm */}
      <div className="mt-3.5 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAddMsg(null);
              if (viewMode === "constellation" && e.target.value.trim()) {
                setViewMode("catalog");
              }
            }}
            placeholder={
              effectiveBook === "dk_10000" ? "搜英文或中文词" : "搜词 / 输新词入库"
            }
            className="lg-input h-10 w-full rounded-full pl-9 pr-3.5 text-sm placeholder:text-[#86868B]"
          />
        </div>
        <div className="lg-input relative flex h-10 max-w-[144px] shrink-0 items-center gap-1.5 rounded-full px-3.5">
          <span className="truncate text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
            {chapterFilter === "all"
              ? effectiveBook === "dk_10000"
                ? "全部海域"
                : "全部海域"
              : (() => {
                  const idx = bookChapters.findIndex((c) => c.id === chapterFilter);
                  const found = idx >= 0 ? bookChapters[idx] : undefined;
                  if (!found) return "全部海域";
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
            <option value="all">全部海域</option>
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

      {/* Direct Cloud Lookup-and-Add Banner */}
      {canLookupNewWord && (
        <div className="lg-paper mt-3 flex items-center justify-between gap-3 rounded-2xl p-3">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#1D1D1F] dark:text-white">
              收录新词「{trimmedQuery}」到云端词海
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

      {/* ==================== VIEW MODE B: LOCAL 1-HOP CONSTELLATION GRAPH ==================== */}
      {viewMode === "constellation" ? (
        <div className="mt-3.5 space-y-3">
          {activeFocusWord ? (
            <>
              <WordConstellationGraph
                center={activeFocusWord}
                nodes={constellationNodes}
                trail={focusTrail}
                loadingNodeLabel={loadingNodeLabel}
                onSelectNode={handleSelectConstellationNode}
                onStepBack={() => {
                  const prev = focusTrail[focusTrail.length - 1];
                  if (!prev) return;
                  setFocusTrail((t) => t.slice(0, -1));
                  setFocusWord(prev);
                  setTransientSynonymMsg(null);
                }}
                onShuffle={handleShuffleFocus}
                onSpeakCenter={() =>
                  speechSynthesizer.speakWord(
                    activeFocusWord.lemma,
                    preferences.accent,
                    preferences.speechRate,
                    preferences.voiceGender,
                    `lex:${activeFocusWord.id}`
                  )
                }
              />

              {/* Transient Gloss Card when user taps a synonym not yet in DB */}
              {transientSynonymMsg && (
                <div className="lg-paper flex items-center justify-between gap-3 rounded-2xl p-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-editorial text-[16px] font-bold text-[#1D1D1F] dark:text-white">
                        {transientSynonymMsg.lemma}
                      </span>
                      <span className="text-[11px] text-[#86868B]">暂未入库</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#515154] dark:text-[#C7C7CC]">
                      {transientSynonymMsg.zh || transientSynonymMsg.en || "可一键补全并收入词海"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={addingWord}
                    onClick={() => void handleLookupAndAdd(transientSynonymMsg.lemma)}
                    className="lg-btn-primary inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold disabled:opacity-50"
                  >
                    {addingWord ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    收入词海
                  </button>
                </div>
              )}

              {/* Focus Word Knowledge Detail Card (with auto-loaded visual & backlinks) */}
              {renderWordCard(activeFocusWord, {
                expandedVisualDefault: true,
                isFocusCard: true
              })}
            </>
          ) : (
            <div className="lg-paper rounded-[24px] p-8 text-center text-sm text-[#6E6E73] dark:text-[#98989D]">
              正在加载词海星图节点...
            </div>
          )}
        </div>
      ) : (
        /* ==================== VIEW MODE A: STRUCTURED KNOWLEDGE CATALOG ==================== */
        <>
          {/* Horizontal Knowledge-Ocean Topic Shelves (Islands) when browsing freely */}
          {!trimmedQuery && (
            <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setChapterFilter("all")}
                className={`shrink-0 rounded-2xl border px-3 py-2 text-left transition active:scale-95 ${
                  chapterFilter === "all"
                    ? "border-[#007AFF]/40 bg-[#007AFF]/[0.09] dark:border-[#0A84FF]/50 dark:bg-[#0A84FF]/[0.18]"
                    : "border-black/[0.06] bg-white/85 dark:border-white/[0.08] dark:bg-[#1C1C1E]"
                }`}
              >
                <div className="text-[11.5px] font-semibold text-[#1D1D1F] dark:text-white">
                  全部海域
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[#86868B] dark:text-[#98989D]">
                  {oceanStats.total.toLocaleString()} 词
                </div>
              </button>

              {bookChapters.map((ch, idx) => {
                const active = chapterFilter === ch.id;
                const code =
                  effectiveBook === "dk_10000"
                    ? `${String(idx + 1).padStart(2, "0")}`
                    : `Ch.${String(ch.order).padStart(2, "0")}`;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setChapterFilter(active ? "all" : ch.id)}
                    className={`shrink-0 rounded-2xl border px-3 py-2 text-left transition active:scale-95 ${
                      active
                        ? "border-[#007AFF]/45 bg-[#007AFF]/[0.1] dark:border-[#0A84FF]/50 dark:bg-[#0A84FF]/[0.2]"
                        : "border-black/[0.06] bg-white/85 hover:border-[#007AFF]/25 dark:border-white/[0.08] dark:bg-[#1C1C1E]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-semibold text-[#007AFF] dark:text-[#64B5FF]">
                        {code}
                      </span>
                      <span className="text-[11.5px] font-semibold text-[#1D1D1F] dark:text-white">
                        {ch.titleZh}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#86868B] dark:text-[#98989D]">
                      {ch.wordCount} 词
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Filter Pills */}
          <div className="no-scrollbar mt-2.5 flex gap-2 overflow-x-auto pb-1">
            {(
              [
                ["all", "全部"],
                ["weak", "浅海待捞"],
                ["learning", "洋流在学"],
                ["mastered", "深海珍珠"],
                ["new", "未探索"]
              ] as Array<[OceanDepthFilter, string]>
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

          {/* Knowledge Cards List */}
          <div className="mt-3.5 space-y-2.5">
            {remoteLoading ? (
              <div className="lg-paper flex items-center justify-center gap-2 rounded-[24px] p-8 text-xs text-[#6E6E73] dark:text-[#98989D]">
                <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
                正在检索词海...
              </div>
            ) : filtered.length === 0 ? (
              <div className="lg-paper rounded-[24px] p-8 text-center text-sm text-[#6E6E73] dark:text-[#98989D]">
                {canLookupNewWord
                  ? "点击上方「检索入库」即可自动补全并收录该词！"
                  : "当前筛选条件下暂无词条，换个关键词或去剧场点亮更多词卡吧！"}
              </div>
            ) : (
              <>
                {filtered.map((word) => renderWordCard(word))}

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
                        正在潜入更深水域...
                      </>
                    ) : (
                      "加载更多词条"
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
