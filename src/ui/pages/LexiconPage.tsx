import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Flame,
  Globe2,
  GraduationCap,
  HeartPulse,
  Leaf,
  Loader2,
  Mountain,
  Orbit,
  Palette,
  PawPrint,
  Play,
  Plus,
  Scale,
  Search,
  Sparkles,
  Volume2
} from "lucide-react";
import { apiClient, type WordGraphPayload } from "../../adapters/apiClient";
import { lookupQuickGlossOnline } from "../../adapters/quickGlossLookup";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { MasteryStatus, VocabWord } from "../../domain/vocab";
import {
  buildLocalConstellation,
  buildRing2Satellites,
  buildWordBacklinkIndex,
  type ConstellationNode
} from "../../engine/knowledgeGraph";
import { useAppStore } from "../../store/appStore";
import { useSessionStore } from "../../store/sessionStore";
import { FreeformConstellationModal } from "../components/FreeformConstellationModal";
import { WordConstellationGraph } from "../components/WordConstellationGraph";
import { WordVisualFrame } from "../components/WordVisualFrame";
import { GlassSegmentedControl } from "../glass/LiquidGlass";

type VaultView = "vault" | "topic" | "note" | "collection";
type CollectionFilter = "all" | "weak" | "mastered";

const ENGLISH_QUERY_RE = /^[A-Za-z][A-Za-z\s'-]{1,48}$/;
const UNEXPLORED_STEP = 40;

const TOPIC_ICONS = [
  Mountain,
  Leaf,
  PawPrint,
  Orbit,
  GraduationCap,
  Cpu,
  Palette,
  Globe2,
  Building2,
  HeartPulse,
  Scale,
  Briefcase,
  Compass,
  Sparkles
];

const TOPIC_TINTS = [
  "bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]",
  "bg-[#34C759]/14 text-[#28A745] dark:bg-[#30D158]/18 dark:text-[#30D158]",
  "bg-[#5856D6]/12 text-[#5856D6] dark:bg-[#5E5CE6]/22 dark:text-[#7D7AFF]",
  "bg-[#FF9500]/12 text-[#D97706] dark:bg-[#FF9F0A]/18 dark:text-[#FFB340]"
];

function shortMeaning(zh: string, maxLen = 10): string {
  const cleaned = zh
    .replace(/^(?:n|v|vt|vi|adj|adv|prep|conj)\.\s*/i, "")
    .split(/[；;，,。/]/)[0]
    ?.trim();
  if (!cleaned) return zh.slice(0, maxLen);
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

function primaryEpisodeTitle(title: string): string {
  return title.split(/\s*·\s*/)[0]?.trim() || title.trim();
}

export function LexiconPage() {
  const {
    activeBook,
    lexiconChapterJump,
    progressMap,
    preferences,
    cloudOnline,
    cloudUser,
    cloudChapters,
    cloudWordsByChapter,
    customWords,
    savedEpisodes,
    cloudEpisodes,
    wordVisuals,
    visualLoadingIds,
    visualErrors,
    getChapters,
    getAllWords,
    getAllWordMap,
    getAllEpisodes,
    setActiveBook,
    setActiveTab,
    clearLexiconChapterJump,
    loadChapterWords,
    loadCachedWordVisual,
    generateWordVisual,
    lookupAndAddWordToDb,
    setAuthModalOpen,
    manualMarkWord
  } = useAppStore();
  const launchEpisode = useSessionStore((s) => s.launchEpisode);
  const audioState = useAudioState();

  // 3-Screen Apple HIG Knowledge Vault Navigation
  const [view, setView] = useState<VaultView>("vault");
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [noteOrigin, setNoteOrigin] = useState<"vault" | "topic" | "collection">("vault");
  const [collectionFilter, setCollectionFilter] = useState<CollectionFilter>("all");

  // Collapsible iOS Search State (hidden by default to keep vault calm)
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<VocabWord[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [addingWord, setAddingWord] = useState(false);
  const [addMsg, setAddMsg] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Topic Document unexplored drawer
  const [unexploredOpen, setUnexploredOpen] = useState(false);
  const [unexploredLimit, setUnexploredLimit] = useState(UNEXPLORED_STEP);
  const [chapterLoading, setChapterLoading] = useState(false);

  // Hydrated words fetched by IDs (for learned words across chapters + synonym hops)
  const [extraWords, setExtraWords] = useState<Record<string, VocabWord>>({});
  const [wordGraphs, setWordGraphs] = useState<Record<string, WordGraphPayload>>({});
  const attemptedHydrateIdsRef = useRef<Set<string>>(new Set());
  const attemptedGraphIdsRef = useRef<Set<string>>(new Set());

  // Word Knowledge Note & 1-Hop / Full-Screen Freeform Constellation state
  const [freeformOpen, setFreeformOpen] = useState(false);
  const [focusWord, setFocusWord] = useState<VocabWord | null>(null);
  const [focusTrail, setFocusTrail] = useState<VocabWord[]>([]);
  const [loadingNodeLabel, setLoadingNodeLabel] = useState<string | null>(null);
  const [transientSynonym, setTransientSynonym] = useState<{
    lemma: string;
    zh?: string;
    en?: string;
  } | null>(null);

  // Stable memoized snapshots keyed to actual store slices (prevents render-loop churn)
  const allChapters = useMemo(
    () => getChapters(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cloudChapters, cloudWordsByChapter, customWords, getChapters]
  );
  const storeWords = useMemo(
    () => getAllWords(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cloudWordsByChapter, customWords, getAllWords]
  );
  const storeWordMap = useMemo(
    () => getAllWordMap(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cloudWordsByChapter, customWords, getAllWordMap]
  );
  const allEpisodes = useMemo(
    () => getAllEpisodes(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [savedEpisodes, cloudEpisodes, getAllEpisodes]
  );
  const now = useMemo(() => Date.now(), [progressMap]);

  const episodeMap = useMemo(
    () => Object.fromEntries(allEpisodes.map((ep) => [ep.id, ep])),
    [allEpisodes]
  );

  // Unified word registry (store words + hydrated learned/hopped words)
  const mergedWords = useMemo(() => {
    const map = new Map<string, VocabWord>();
    for (const w of storeWords) map.set(w.id, w);
    for (const w of Object.values(extraWords)) {
      if (!map.has(w.id)) map.set(w.id, w);
    }
    return Array.from(map.values());
  }, [extraWords, storeWords]);

  const mergedWordMap = useMemo(() => {
    const map: Record<string, VocabWord> = { ...storeWordMap };
    for (const w of Object.values(extraWords)) {
      if (!map[w.id]) map[w.id] = w;
    }
    return map;
  }, [extraWords, storeWordMap]);

  const backlinkIndex = useMemo(
    () => buildWordBacklinkIndex(allEpisodes, mergedWordMap),
    [allEpisodes, mergedWordMap]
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

  // Compute only truly un-attempted missing learned word IDs (stable primitive key prevents fetch loops)
  const missingLearnedIdsKey = useMemo(() => {
    if (!cloudOnline) return "";
    const missing: string[] = [];
    for (const p of Object.values(progressMap)) {
      if (
        p.status !== "new" &&
        !mergedWordMap[p.wordId] &&
        !attemptedHydrateIdsRef.current.has(p.wordId)
      ) {
        missing.push(p.wordId);
      }
    }
    missing.sort();
    return missing.slice(0, 80).join(",");
  }, [cloudOnline, mergedWordMap, progressMap]);

  // Hydrate missing learned words AT MOST ONCE per wordId
  useEffect(() => {
    if (!cloudOnline || !missingLearnedIdsKey) return;
    const idsToFetch = missingLearnedIdsKey
      .split(",")
      .filter((id) => id && !attemptedHydrateIdsRef.current.has(id));
    if (idsToFetch.length === 0) return;

    for (const id of idsToFetch) {
      attemptedHydrateIdsRef.current.add(id);
    }

    let cancelled = false;
    void apiClient
      .fetchWordsByIds(idsToFetch)
      .then((rows) => {
        if (cancelled || rows.length === 0) return;
        setExtraWords((prev) => {
          const next = { ...prev };
          for (const w of rows) next[w.id] = w;
          return next;
        });
      })
      .catch(() => {
        // Non-fatal offline fallback
      });

    return () => {
      cancelled = true;
    };
  }, [cloudOnline, missingLearnedIdsKey]);

  // Honor jump target from MapPage ("词海" button on any chapter -> straight into Screen 2)
  useEffect(() => {
    if (!lexiconChapterJump) return;
    setSelectedChapterId(lexiconChapterJump);
    setView("topic");
    setUnexploredOpen(false);
    setUnexploredLimit(UNEXPLORED_STEP);
    setSearchOpen(false);
    setQuery("");
    clearLexiconChapterJump();
  }, [lexiconChapterJump, clearLexiconChapterJump]);

  // Load full word list whenever entering a Topic Knowledge Document Page
  useEffect(() => {
    if (view !== "topic" || !selectedChapterId || !cloudOnline) return;
    let cancelled = false;
    setChapterLoading(true);
    void loadChapterWords(selectedChapterId).finally(() => {
      if (!cancelled) setChapterLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [cloudOnline, loadChapterWords, selectedChapterId, view]);

  // Debounce collapsible iOS search bar
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  // Keep latest offline word pool in refs so search effect depends strictly on primitive query params
  const mergedWordsRef = useRef(mergedWords);
  mergedWordsRef.current = mergedWords;
  const bookChapterIdsRef = useRef(bookChapterIds);
  bookChapterIdsRef.current = bookChapterIds;

  // Server search when search bar has a query (fires ONCE per settled query/book change)
  useEffect(() => {
    if (!searchOpen || !debouncedQuery) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    if (!cloudOnline) {
      const q = debouncedQuery.toLowerCase();
      setSearchResults(
        mergedWordsRef.current
          .filter(
            (w) =>
              bookChapterIdsRef.current.has(w.chapterId) &&
              (w.lemma.toLowerCase().includes(q) ||
                w.coreMeaningZh.toLowerCase().includes(q) ||
                w.ieltsSynonyms.some((s) => s.toLowerCase().includes(q)))
          )
          .slice(0, 30)
      );
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    void apiClient
      .searchWords({ book: effectiveBook, q: debouncedQuery, limit: 30, offset: 0 })
      .then((rows) => {
        if (!cancelled) setSearchResults(rows);
      })
      .catch(() => {
        if (!cancelled) setSearchResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudOnline, debouncedQuery, effectiveBook, searchOpen]);

  // Words belonging to current bookshelf
  const bookWords = useMemo(
    () => mergedWords.filter((w) => bookChapterIds.has(w.chapterId)),
    [bookChapterIds, mergedWords]
  );

  // Learned / Weak / Mastered breakdowns for current bookshelf
  const vaultStats = useMemo(() => {
    const total = bookChapters.reduce((sum, c) => sum + c.wordCount, 0);
    const weakList: VocabWord[] = [];
    const learningList: VocabWord[] = [];
    const masteredList: VocabWord[] = [];
    const capturedList: VocabWord[] = [];

    for (const w of bookWords) {
      const p = progressMap[w.id];
      if (!p || p.status === "new") continue;
      capturedList.push(w);
      if (p.status === "mastered") {
        masteredList.push(w);
      } else if (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now) {
        weakList.push(w);
      } else {
        learningList.push(w);
      }
    }

    // Sort captured words by most recently reviewed first
    capturedList.sort((a, b) => {
      const pa = progressMap[a.id]?.lastReviewedAt ?? 0;
      const pb = progressMap[b.id]?.lastReviewedAt ?? 0;
      return pb - pa;
    });

    const activeChapterCount = new Set(capturedList.map((w) => w.chapterId)).size;

    return {
      total: Math.max(total, capturedList.length),
      captured: capturedList,
      weak: weakList,
      learning: learningList,
      mastered: masteredList,
      activeChapterCount
    };
  }, [bookChapters, bookWords, now, progressMap]);

  // Recent Captures Horizontal Peek Rail (falls back gracefully to featured shelf words when brand new)
  const recentRailWords = useMemo(() => {
    if (vaultStats.captured.length > 0) return vaultStats.captured.slice(0, 10);
    return bookWords
      .filter((w) => (backlinkIndex[w.id]?.length ?? 0) > 0 || w.ieltsSynonyms.length > 0)
      .slice(0, 8);
  }, [backlinkIndex, bookWords, vaultStats.captured]);

  // Episodes count per chapter
  const episodesByChapter = useMemo(() => {
    const grouped: Record<string, typeof allEpisodes> = {};
    for (const ep of allEpisodes) {
      const list = grouped[ep.chapterId] ?? [];
      list.push(ep);
      grouped[ep.chapterId] = list;
    }
    return grouped;
  }, [allEpisodes]);

  // Knowledge Folders: active (learned words or episodes) float cleanly to top
  const orderedFolders = useMemo(() => {
    const enriched = bookChapters.map((ch, idx) => {
      const chWords = bookWords.filter((w) => w.chapterId === ch.id);
      const learnedCount = chWords.filter((w) => {
        const p = progressMap[w.id];
        return p && p.status !== "new";
      }).length;
      const epCount = episodesByChapter[ch.id]?.length ?? 0;
      const total = Math.max(ch.wordCount, chWords.length);
      return { ch, idx, learnedCount, epCount, total };
    });

    return enriched.sort((a, b) => {
      const aActive = a.learnedCount > 0 || a.epCount > 0 ? 1 : 0;
      const bActive = b.learnedCount > 0 || b.epCount > 0 ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      if (a.learnedCount !== b.learnedCount) return b.learnedCount - a.learnedCount;
      return a.ch.order - b.ch.order;
    });
  }, [bookChapters, bookWords, episodesByChapter, progressMap]);

  // Selected Topic Chapter metadata & grouped capsules (Screen 2)
  const selectedChapter = useMemo(
    () => allChapters.find((c) => c.id === selectedChapterId) ?? null,
    [allChapters, selectedChapterId]
  );

  const topicGroups = useMemo(() => {
    if (!selectedChapter) {
      return { weak: [], learning: [], mastered: [], unexplored: [], total: 0, learned: 0 };
    }
    const chWords = mergedWords.filter((w) => w.chapterId === selectedChapter.id);
    const weak: VocabWord[] = [];
    const learning: VocabWord[] = [];
    const mastered: VocabWord[] = [];
    const unexplored: VocabWord[] = [];

    for (const w of chWords) {
      const p = progressMap[w.id];
      if (!p || p.status === "new") {
        unexplored.push(w);
      } else if (p.status === "mastered") {
        mastered.push(w);
      } else if (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now) {
        weak.push(w);
      } else {
        learning.push(w);
      }
    }
    const learned = weak.length + learning.length + mastered.length;
    const total = Math.max(selectedChapter.wordCount, chWords.length);
    return { weak, learning, mastered, unexplored, total, learned };
  }, [mergedWords, now, progressMap, selectedChapter]);

  // Active Word for Screen 3 (Word Knowledge Note + 1-Hop Constellation)
  const activeFocusWord = useMemo(() => {
    if (focusWord) return focusWord;
    const rich =
      recentRailWords.find(
        (w) => (backlinkIndex[w.id]?.length ?? 0) > 0 && w.ieltsSynonyms.length > 0
      ) ?? recentRailWords[0];
    return rich ?? bookWords[0] ?? null;
  }, [backlinkIndex, bookWords, focusWord, recentRailWords]);

  // Load ALREADY-CACHED visual only when viewing Screen 3 (never silently trigger Wanx generation!)
  const activeFocusWordId = activeFocusWord?.id ?? null;
  useEffect(() => {
    if (view !== "note" || !activeFocusWordId || !cloudOnline) return;
    if (useAppStore.getState().wordVisuals[activeFocusWordId]?.status === "ready") return;
    void loadCachedWordVisual(activeFocusWordId);
  }, [activeFocusWordId, cloudOnline, loadCachedWordVisual, view]);

  useEffect(() => {
    if ((view !== "note" && !freeformOpen) || !activeFocusWordId || !cloudOnline) return;
    if (attemptedGraphIdsRef.current.has(activeFocusWordId)) return;
    attemptedGraphIdsRef.current.add(activeFocusWordId);

    let cancelled = false;
    void apiClient
      .fetchWordGraph(activeFocusWordId)
      .then((graph) => {
        if (cancelled) return;
        setWordGraphs((prev) => ({ ...prev, [activeFocusWordId]: graph }));
        const peers = [...(graph.hydratedWords ?? []), ...(graph.dkScenePeers ?? [])];
        if (peers.length > 0) {
          setExtraWords((prev) => {
            const next = { ...prev };
            for (const w of peers) next[w.id] = w;
            return next;
          });
        }
      })
      .catch(() => {
        // Non-fatal offline fallback
      });

    return () => {
      cancelled = true;
    };
  }, [activeFocusWordId, cloudOnline, freeformOpen, view]);

  const activeWordGraph = activeFocusWord ? wordGraphs[activeFocusWord.id] ?? null : null;

  const constellationNodes = useMemo(() => {
    if (!activeFocusWord) return [];
    return buildLocalConstellation({
      center: activeFocusWord,
      candidatePool: mergedWords,
      backlinks: backlinkIndex[activeFocusWord.id] ?? [],
      progressMap,
      graphData: activeWordGraph,
      maxNodes: 6
    });
  }, [activeFocusWord, activeWordGraph, backlinkIndex, mergedWords, progressMap]);

  const ring2Satellites = useMemo(() => {
    if (!activeFocusWord) return [];
    return buildRing2Satellites({
      center: activeFocusWord,
      nodes: constellationNodes,
      candidatePool: mergedWords,
      maxSatellites: 6
    });
  }, [activeFocusWord, constellationNodes, mergedWords]);

  const openFreeformFor = (word?: VocabWord | null) => {
    const target = word ?? activeFocusWord;
    if (!target) return;
    setExtraWords((prev) => (prev[target.id] ? prev : { ...prev, [target.id]: target }));
    setFocusWord(target);
    setTransientSynonym(null);
    setFreeformOpen(true);
  };

  // Navigation helpers
  const openTopic = (chapterId: string) => {
    setSelectedChapterId(chapterId);
    setUnexploredOpen(false);
    setUnexploredLimit(UNEXPLORED_STEP);
    setView("topic");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openNote = (word: VocabWord, origin: "vault" | "topic" | "collection") => {
    setExtraWords((prev) => (prev[word.id] ? prev : { ...prev, [word.id]: word }));
    setFocusWord(word);
    setFocusTrail([]);
    setTransientSynonym(null);
    setNoteOrigin(origin);
    setView("note");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCollection = (kind: CollectionFilter) => {
    setCollectionFilter(kind);
    setView("collection");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const hopToWord = (word: VocabWord) => {
    if (activeFocusWord && activeFocusWord.id !== word.id) {
      setFocusTrail((prev) => [...prev.slice(-7), activeFocusWord]);
    }
    setExtraWords((prev) => (prev[word.id] ? prev : { ...prev, [word.id]: word }));
    setFocusWord(word);
    setTransientSynonym(null);
  };

  const handleJumpToSynonym = async (synRaw: string) => {
    const syn = synRaw.trim();
    if (!syn) return;
    setTransientSynonym(null);

    const localHit = mergedWords.find((w) => w.lemma.toLowerCase() === syn.toLowerCase());
    if (localHit) {
      hopToWord(localHit);
      return;
    }

    if (cloudOnline) {
      setLoadingNodeLabel(syn);
      try {
        const matches = await apiClient.searchWords({ q: syn, limit: 8, offset: 0 });
        const exact =
          matches.find((w) => w.lemma.toLowerCase() === syn.toLowerCase()) ?? matches[0];
        if (exact && exact.lemma.toLowerCase() === syn.toLowerCase()) {
          hopToWord(exact);
          return;
        }
        const gloss = await lookupQuickGlossOnline(syn);
        setTransientSynonym({
          lemma: gloss.lemma || syn,
          zh: gloss.zh,
          en: gloss.en
        });
      } catch {
        setTransientSynonym({
          lemma: syn,
          zh: "暂时无法连接词海服务，可稍后重试收录"
        });
      } finally {
        setLoadingNodeLabel(null);
      }
    }
  };

  const handleSelectConstellationNode = (node: ConstellationNode) => {
    if (node.kind === "episode" && node.episodeId) {
      const ep = episodeMap[node.episodeId];
      if (ep) launchEpisode(ep);
      return;
    }
    if (node.word) {
      hopToWord(node.word);
      return;
    }
    void handleJumpToSynonym(node.label);
  };

  const handleShuffleFocus = () => {
    const pool =
      view === "note" && noteOrigin === "topic" && selectedChapter
        ? mergedWords.filter((w) => w.chapterId === selectedChapter.id)
        : vaultStats.captured.length > 2
          ? vaultStats.captured
          : bookWords;
    if (pool.length <= 1) return;
    const candidates = pool.filter((w) => w.id !== activeFocusWord?.id);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    if (pick) hopToWord(pick);
  };

  const trimmedQuery = query.trim();
  const canLookupNewWord =
    cloudOnline &&
    !searchLoading &&
    debouncedQuery === trimmedQuery &&
    ENGLISH_QUERY_RE.test(trimmedQuery) &&
    !searchResults.some((w) => w.lemma.toLowerCase() === trimmedQuery.toLowerCase());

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
      const res = await lookupAndAddWordToDb(target, selectedChapterId ?? undefined);
      setExtraWords((prev) => ({ ...prev, [res.word.id]: res.word }));
      setAddMsg(
        res.created ? `已收录「${res.word.lemma}」至个人词海` : `已定位「${res.word.lemma}」`
      );
      setTransientSynonym(null);
      if (view === "note" || freeformOpen) {
        hopToWord(res.word);
      } else {
        openNote(res.word, "vault");
      }
    } catch (err) {
      setAddMsg(err instanceof Error ? err.message : "检索收录失败，请稍后重试");
    } finally {
      setAddingWord(false);
    }
  };

  const formatCode = (order: number, idx: number, isDk: boolean) =>
    isDk
      ? `DK ${String(order > 100 ? order - 100 : idx + 1).padStart(2, "0")}`
      : `Ch.${String(order).padStart(2, "0")}`;

  const activeTopicTitle = useMemo(() => {
    if (!activeFocusWord) return undefined;
    return allChapters.find((c) => c.id === activeFocusWord.chapterId)?.titleZh;
  }, [activeFocusWord, allChapters]);

  const freeformModalEl = activeFocusWord ? (
    <FreeformConstellationModal
      open={freeformOpen}
      center={activeFocusWord}
      nodes={constellationNodes}
      ring2={ring2Satellites}
      trail={focusTrail}
      topicTitle={activeTopicTitle}
      progressMap={progressMap}
      accent={preferences.accent}
      speechRate={preferences.speechRate}
      voiceGender={preferences.voiceGender}
      loadingNodeLabel={loadingNodeLabel}
      transientSynonym={transientSynonym}
      addingWord={addingWord}
      onClose={() => setFreeformOpen(false)}
      onOpenWordNote={(w) => {
        setFreeformOpen(false);
        openNote(w, view === "topic" ? "topic" : "vault");
      }}
      onHopToNode={handleSelectConstellationNode}
      onLaunchEpisode={(episodeId) => {
        const ep = episodeMap[episodeId];
        if (ep) {
          setFreeformOpen(false);
          launchEpisode(ep);
        }
      }}
      onStepBack={() => {
        const prev = focusTrail[focusTrail.length - 1];
        if (!prev) return;
        setFocusTrail((t) => t.slice(0, -1));
        setFocusWord(prev);
        setTransientSynonym(null);
      }}
      onShuffle={handleShuffleFocus}
      onMarkWord={(wordId, override) => void manualMarkWord(wordId, override)}
      onIngestSynonym={(lemma) => void handleLookupAndAdd(lemma)}
      onClearTransient={() => setTransientSynonym(null)}
    />
  ) : null;

  // =========================================================================
  // SCREEN 3: WORD KNOWLEDGE NOTE + 1-HOP DYNAMIC CONSTELLATION
  // =========================================================================
  if (view === "note" && activeFocusWord) {
    const word = activeFocusWord;
    const prog = progressMap[word.id];
    const isHard = prog?.manualOverride === "hard";
    const isSlashed = prog?.manualOverride === "slashed" || prog?.status === "mastered";
    const audioKey = `lex:${word.id}`;
    const isPlaying = audioState.status === "playing" && audioState.activeKey === audioKey;
    const isLoadingAudio = audioState.status === "loading" && audioState.activeKey === audioKey;
    const backlinks = backlinkIndex[word.id] ?? [];
    const wordChapter = allChapters.find((c) => c.id === word.chapterId);
    const backLabel =
      noteOrigin === "topic" && selectedChapter
        ? selectedChapter.titleZh
        : noteOrigin === "collection"
          ? "沉淀清单"
          : "词海";

    return (
      <div className="space-y-5 px-5 pb-32 pt-3">
        {/* Native iOS 44pt Detail Header */}
        <header className="flex h-11 items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setView(noteOrigin)}
            className="-ml-1.5 inline-flex items-center gap-0.5 text-[17px] font-normal text-[#007AFF] transition active:opacity-60 dark:text-[#0A84FF]"
          >
            <ChevronLeft className="h-6 w-6 stroke-[2.2]" />
            <span className="max-w-[130px] truncate">{backLabel}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void manualMarkWord(word.id, "hard")}
              className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-medium transition active:scale-95 ${
                isHard
                  ? "bg-[#FF3B30]/12 text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF453A]"
                  : "bg-[rgba(118,118,128,0.12)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.28)] dark:text-[rgba(235,235,245,0.66)]"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              标难
            </button>
            <button
              type="button"
              onClick={() => void manualMarkWord(word.id, "slashed")}
              className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-medium transition active:scale-95 ${
                isSlashed
                  ? "bg-[#34C759]/14 text-[#28A745] dark:bg-[#30D158]/20 dark:text-[#30D158]"
                  : "bg-[rgba(118,118,128,0.12)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.28)] dark:text-[rgba(235,235,245,0.66)]"
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              已掌握
            </button>
          </div>
        </header>

        {/* Unified Apple Dictionary Look-Up Note Card */}
        <section className="lg-paper space-y-4 rounded-[24px] p-5">
          {/* Headword + Phonetic + Audio */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h1 className="font-editorial text-[30px] font-bold leading-[1.1] tracking-[-0.02em] text-black dark:text-white">
                  {word.lemma}
                </h1>
                {word.phoneticUK && (
                  <span className="text-[14px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                    {preferences.accent === "en-US" && word.phoneticUS
                      ? word.phoneticUS
                      : word.phoneticUK}
                  </span>
                )}
              </div>
              <p className="mt-2 text-[16px] leading-[1.45] text-black dark:text-white">
                <span className="font-editorial mr-1.5 font-semibold italic text-[#007AFF] dark:text-[#0A84FF]">
                  {word.pos}
                </span>
                {word.coreMeaningZh}
              </p>
              {wordChapter && (
                <button
                  type="button"
                  onClick={() => openTopic(wordChapter.id)}
                  className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-[rgba(60,60,67,0.52)] hover:text-[#007AFF] dark:text-[rgba(235,235,245,0.48)] dark:hover:text-[#0A84FF]"
                >
                  <span>归属海域 · {wordChapter.titleZh}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              aria-label={`朗读 ${word.lemma}`}
              onClick={() =>
                speechSynthesizer.speakWord(
                  word.lemma,
                  preferences.accent,
                  preferences.speechRate,
                  preferences.voiceGender,
                  audioKey
                )
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/12 text-[#007AFF] transition active:scale-92 dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
            >
              {isLoadingAudio ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" />
              ) : (
                <Volume2 className={`h-[19px] w-[19px] ${isPlaying ? "animate-pulse" : ""}`} />
              )}
            </button>
          </div>

          {/* Hairline-Separated Visual Mnemonic & Context Backlinks */}
          <div className="ios-hairline-t space-y-4 pt-4">
            {cloudOnline && (
              <WordVisualFrame
                visual={wordVisuals[word.id]}
                loading={Boolean(visualLoadingIds[word.id])}
                stage={2}
                compact
                errorMessage={visualErrors[word.id]}
                onRequestGenerate={() => void generateWordVisual(word.id)}
              />
            )}

            {word.etymologyHint && (
              <div className="rounded-[16px] bg-[#F5F5F9] px-3.5 py-3 text-[13.5px] leading-[1.5] text-[rgba(60,60,67,0.78)] dark:bg-[#2C2C2E] dark:text-[rgba(235,235,245,0.78)]">
                <div className="text-[12px] font-semibold text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.46)]">
                  词根与记忆线索
                </div>
                <p className="mt-1">{word.etymologyHint}</p>
              </div>
            )}

            {((activeWordGraph?.collocations?.length ?? 0) > 0 || word.collocations.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[12px] font-medium text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.46)]">
                  高频搭配
                </span>
                {(activeWordGraph?.collocations?.length
                  ? activeWordGraph.collocations
                  : word.collocations
                )
                  .slice(0, 3)
                  .map((col) => (
                    <span
                      key={col}
                      className="font-editorial rounded-full bg-[rgba(118,118,128,0.09)] px-2.5 py-1 text-[12.5px] text-black dark:bg-[rgba(118,118,128,0.22)] dark:text-white"
                    >
                      {col}
                    </span>
                  ))}
              </div>
            )}

            {/* Apple Books Quote Backlinks */}
            {backlinks.length > 0 && (
              <div className="space-y-3">
                {backlinks.slice(0, 2).map((bl) => {
                  const ep = episodeMap[bl.episodeId];
                  return (
                    <div
                      key={bl.episodeId}
                      className="border-l-[2.5px] border-[#007AFF] pl-3.5 dark:border-[#0A84FF]"
                    >
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="truncate font-medium text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                          剧场语境 · {primaryEpisodeTitle(bl.episodeTitle)}
                        </span>
                        {ep && (
                          <button
                            type="button"
                            onClick={() => launchEpisode(ep)}
                            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[#007AFF] dark:text-[#0A84FF]"
                          >
                            重游
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      {bl.snippetEn && (
                        <p className="font-editorial mt-1.5 text-[15px] leading-[1.55] text-black dark:text-white">
                          “{bl.snippetEn.replace(/^["“]+|["”]+$/g, "")}”
                        </p>
                      )}
                      {bl.snippetZh && (
                        <p className="mt-1 text-[13px] leading-relaxed text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                          {bl.snippetZh}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Transient Uncatalogued Synonym Quick Preview + 1-Tap Ingestion */}
        {transientSynonym && (
          <div className="lg-paper flex items-center justify-between gap-3 rounded-[20px] p-4">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-editorial text-[17px] font-bold text-black dark:text-white">
                  {transientSynonym.lemma}
                </span>
                <span className="text-[12px] text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                  词海暂未收录
                </span>
              </div>
              <p className="mt-0.5 truncate text-[13px] text-[rgba(60,60,67,0.72)] dark:text-[rgba(235,235,245,0.7)]">
                {transientSynonym.zh || transientSynonym.en || "可一键检索并收入个人词海"}
              </p>
            </div>
            <button
              type="button"
              disabled={addingWord}
              onClick={() => void handleLookupAndAdd(transientSynonym.lemma)}
              className="lg-btn-primary inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold"
            >
              {addingWord ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              收录
            </button>
          </div>
        )}

        {/* Embedded 1-Hop Dynamic Constellation Preview + Expand to Full-Screen Freeform */}
        <WordConstellationGraph
          center={word}
          nodes={constellationNodes}
          trail={focusTrail}
          loadingNodeLabel={loadingNodeLabel}
          onSelectNode={handleSelectConstellationNode}
          onStepBack={() => {
            const prev = focusTrail[focusTrail.length - 1];
            if (!prev) return;
            setFocusTrail((t) => t.slice(0, -1));
            setFocusWord(prev);
            setTransientSynonym(null);
          }}
          onShuffle={handleShuffleFocus}
          onSpeakCenter={() =>
            speechSynthesizer.speakWord(
              word.lemma,
              preferences.accent,
              preferences.speechRate,
              preferences.voiceGender,
              `const:${word.id}`
            )
          }
          onExpand={() => setFreeformOpen(true)}
        />
        {freeformModalEl}
      </div>
    );
  }

  // =========================================================================
  // SCREEN 2B: FILTERED ACCUMULATED CAPSULE COLLECTION (全部沉淀 / 待巩固 / 已掌握)
  // =========================================================================
  if (view === "collection") {
    const title =
      collectionFilter === "weak"
        ? "浅海待捞 · 优先巩固"
        : collectionFilter === "mastered"
          ? "已沉淀珍珠 · 已掌握"
          : "全部已沉淀词汇";
    const list =
      collectionFilter === "weak"
        ? vaultStats.weak
        : collectionFilter === "mastered"
          ? vaultStats.mastered
          : vaultStats.captured;

    return (
      <div className="space-y-6 px-5 pb-32 pt-3">
        <header className="flex h-11 items-center justify-between">
          <button
            type="button"
            onClick={() => setView("vault")}
            className="-ml-1.5 inline-flex items-center gap-0.5 text-[17px] font-normal text-[#007AFF] transition active:opacity-60 dark:text-[#0A84FF]"
          >
            <ChevronLeft className="h-6 w-6 stroke-[2.2]" />
            <span>词海</span>
          </button>
          <span className="ios-num text-[14px] font-medium text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
            共 {list.length} 词
          </span>
        </header>

        <div className="space-y-3">
          <h1 className="text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-black dark:text-white">
            {title}
          </h1>
          <GlassSegmentedControl
            layoutId="collection-kind-switch"
            size="md"
            fullWidth
            value={collectionFilter}
            onChange={(val) => setCollectionFilter(val)}
            options={[
              { value: "all", label: `全部 (${vaultStats.captured.length})` },
              { value: "weak", label: `待巩固 (${vaultStats.weak.length})` },
              { value: "mastered", label: `已掌握 (${vaultStats.mastered.length})` }
            ]}
          />
        </div>

        {list.length > 0 ? (
          <div className="lg-paper rounded-[22px] p-4">
            <div className="flex flex-wrap gap-2">
              {list.map((w) => {
                const p = progressMap[w.id];
                const isWeak =
                  p && (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now);
                const isMastered = p?.status === "mastered";
                const chipBg = isMastered
                  ? "bg-[#34C759]/12 dark:bg-[#30D158]/16"
                  : isWeak
                    ? "bg-[#FF3B30]/10 dark:bg-[#FF453A]/16"
                    : "bg-[rgba(118,118,128,0.08)] dark:bg-[rgba(118,118,128,0.2)]";
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => openNote(w, "collection")}
                    className={`inline-flex min-h-[38px] items-center gap-2 rounded-[13px] px-3.5 py-1.5 text-left transition active:scale-95 ${chipBg}`}
                  >
                    <span className="font-editorial text-[15px] font-bold text-black dark:text-white">
                      {w.lemma}
                    </span>
                    <span className="h-3 w-[1px] bg-black/15 dark:bg-white/20" />
                    <span className="text-[13px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      {shortMeaning(w.coreMeaningZh, 6)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="lg-paper rounded-[22px] px-5 py-10 text-center">
            <p className="text-[15px] font-medium text-black dark:text-white">暂无该分类沉淀词</p>
            <p className="mt-1.5 text-[13px] text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
              在剧场中轻点生词释义，词汇会自动沉淀到这里。
            </p>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // SCREEN 2: TOPIC KNOWLEDGE DOCUMENT PAGE (Apple Notes Inset Grouped)
  // =========================================================================
  if (view === "topic" && selectedChapter) {
    const isDk = selectedChapter.bookSource === "dk_10000";
    const chIdx = bookChapters.findIndex((c) => c.id === selectedChapter.id);
    const code = formatCode(selectedChapter.order, Math.max(0, chIdx), isDk);
    const topicEps = episodesByChapter[selectedChapter.id] ?? [];
    const ringPct =
      topicGroups.total > 0 ? Math.min(1, topicGroups.learned / topicGroups.total) : 0;
    const ringDash = 88;
    const ringOffset = ringDash * (1 - ringPct);
    const visibleUnexplored = topicGroups.unexplored.slice(0, unexploredLimit);

    return (
      <div className="space-y-6 px-5 pb-32 pt-3">
        {/* Native iOS 44pt Nav Bar */}
        <header className="flex h-11 items-center justify-between">
          <button
            type="button"
            onClick={() => setView("vault")}
            className="-ml-1.5 inline-flex items-center gap-0.5 text-[17px] font-normal text-[#007AFF] transition active:opacity-60 dark:text-[#0A84FF]"
          >
            <ChevronLeft className="h-6 w-6 stroke-[2.2]" />
            <span>词海</span>
          </button>
          <span className="ios-num text-[15px] font-semibold text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
            {code}
          </span>
          <button
            type="button"
            onClick={() => {
              const seed =
                topicGroups.weak[0] ??
                topicGroups.learning[0] ??
                topicGroups.mastered[0] ??
                topicGroups.unexplored[0];
              if (seed) openFreeformFor(seed);
            }}
            className="lg-chrome inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
          >
            <Orbit className="h-3.5 w-3.5" />
            星图
          </button>
        </header>

        {/* Open Editorial Document Hero (Directly on Canvas) */}
        <div className="flex items-start justify-between gap-4 px-0.5">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold leading-[1.15] tracking-[-0.025em] text-black dark:text-white">
              {selectedChapter.titleZh}
            </h1>
            <p className="font-editorial mt-1 truncate text-[15px] italic text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
              {selectedChapter.titleEn}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 pt-1">
            <div className="ios-num text-right">
              <div className="text-[15px] font-semibold leading-none text-black dark:text-white">
                {topicGroups.learned} / {topicGroups.total}
              </div>
              <div className="mt-1 text-[12px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                已沉淀
              </div>
            </div>
            <svg className="h-9 w-9 -rotate-90" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.2"
                className="text-[rgba(118,118,128,0.14)] dark:text-[rgba(118,118,128,0.28)]"
              />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.2"
                strokeDasharray={ringDash}
                strokeDashoffset={ringOffset}
                strokeLinecap="round"
                className="text-[#007AFF] transition-all duration-500 dark:text-[#0A84FF]"
              />
            </svg>
          </div>
        </div>

        {/* Backlinked Theater Episodes (Apple Inset Grouped Rows) */}
        {topicEps.length > 0 && (
          <section className="space-y-2">
            <div className="px-1 text-[13px] font-medium text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
              关联剧目 · 语境溯源
            </div>
            <div className="lg-paper overflow-hidden rounded-[18px]">
              {topicEps.map((ep, idx) => {
                const isAi = ep.source === "ai";
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => launchEpisode(ep)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:bg-black/[0.03] dark:active:bg-white/[0.04] ${
                      idx < topicEps.length - 1 ? "ios-hairline-b" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] ${
                          isAi
                            ? "bg-[#5856D6]/12 text-[#5856D6] dark:bg-[#5E5CE6]/22 dark:text-[#7D7AFF]"
                            : "bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
                        }`}
                      >
                        {isAi ? (
                          <Sparkles className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3 w-3 fill-current" />
                        )}
                      </span>
                      <span className="truncate text-[15px] font-medium text-black dark:text-white">
                        {primaryEpisodeTitle(ep.title)}
                      </span>
                    </div>
                    <span className="ios-num inline-flex shrink-0 items-center gap-0.5 text-[13px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                      {isAi ? "AI · " : ""}
                      {ep.targetWordIds.length} 词
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Group 1: Shallow Water (Needs Review) */}
        {topicGroups.weak.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1 text-[13px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                <span className="h-[7px] w-[7px] rounded-full bg-[#FF3B30] dark:bg-[#FF453A]" />
                浅海待捞 · 优先巩固
              </span>
              <span className="ios-num text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                {topicGroups.weak.length} 词
              </span>
            </div>
            <div className="lg-paper rounded-[22px] p-4">
              <div className="flex flex-wrap gap-2">
                {topicGroups.weak.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => openNote(w, "topic")}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-[13px] bg-[#FF3B30]/10 px-3.5 py-1.5 text-left transition active:scale-95 dark:bg-[#FF453A]/16"
                  >
                    <span className="font-editorial text-[15px] font-bold text-black dark:text-white">
                      {w.lemma}
                    </span>
                    <span className="h-3 w-[1px] bg-black/15 dark:bg-white/20" />
                    <span className="text-[13px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      {shortMeaning(w.coreMeaningZh, 6)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Group 2: In-Current Learning */}
        {topicGroups.learning.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1 text-[13px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                <span className="h-[7px] w-[7px] rounded-full bg-[#007AFF] dark:bg-[#0A84FF]" />
                洋流在学
              </span>
              <span className="ios-num text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                {topicGroups.learning.length} 词
              </span>
            </div>
            <div className="lg-paper rounded-[22px] p-4">
              <div className="flex flex-wrap gap-2">
                {topicGroups.learning.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => openNote(w, "topic")}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-[13px] bg-[#007AFF]/10 px-3.5 py-1.5 text-left transition active:scale-95 dark:bg-[#0A84FF]/16"
                  >
                    <span className="font-editorial text-[15px] font-bold text-black dark:text-white">
                      {w.lemma}
                    </span>
                    <span className="h-3 w-[1px] bg-black/15 dark:bg-white/20" />
                    <span className="text-[13px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      {shortMeaning(w.coreMeaningZh, 6)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Group 3: Pearls (Mastered) */}
        {topicGroups.mastered.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1 text-[13px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                <span className="h-[7px] w-[7px] rounded-full bg-[#34C759] dark:bg-[#30D158]" />
                已沉淀珍珠
              </span>
              <span className="ios-num text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                {topicGroups.mastered.length} 词
              </span>
            </div>
            <div className="lg-paper rounded-[22px] p-4">
              <div className="flex flex-wrap gap-2">
                {topicGroups.mastered.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => openNote(w, "topic")}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[12px] bg-[#34C759]/12 px-3 py-1.5 text-[14px] transition active:scale-95 dark:bg-[#30D158]/16"
                  >
                    <span className="font-editorial font-semibold text-black dark:text-white">
                      {w.lemma}
                    </span>
                    <span className="text-[13px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      {shortMeaning(w.coreMeaningZh, 5)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Calm Empty-Accumulation Card when chapter has 0 learned words yet */}
        {topicGroups.learned === 0 && (
          <div className="lg-paper rounded-[22px] p-5 text-center">
            <p className="text-[16px] font-semibold text-black dark:text-white">
              这片海域尚未沉淀词汇
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
              可展开下方未探索词汇库任意点亮单字，或回到剧场开启本章互动话剧。
            </p>
            <button
              type="button"
              onClick={() => setActiveTab("map")}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#007AFF]/12 px-4 text-[13px] font-semibold text-[#007AFF] transition active:scale-95 dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
            >
              前往剧场探索
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Layer 4: Unexplored Pool Collapsed by Default (Native iOS Disclosure Row) */}
        <section className="lg-paper overflow-hidden rounded-[18px]">
          <button
            type="button"
            aria-expanded={unexploredOpen}
            onClick={() => setUnexploredOpen((v) => !v)}
            className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left transition active:bg-black/[0.02] dark:active:bg-white/[0.03]"
          >
            <span className="text-[15px] font-medium text-black dark:text-white">
              未探索词汇库
            </span>
            <div className="ios-num flex items-center gap-1.5 text-[14px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
              {chapterLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
              ) : (
                <span>{Math.max(0, topicGroups.total - topicGroups.learned)} 词</span>
              )}
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-200 ${
                  unexploredOpen ? "rotate-180" : ""
                }`}
              />
            </div>
          </button>

          <AnimatePresence initial={false}>
            {unexploredOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="ios-hairline-t overflow-hidden"
              >
                <div className="p-4">
                  {chapterLoading && visibleUnexplored.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-[13px] text-[rgba(60,60,67,0.58)]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
                      正在载入本章词汇...
                    </div>
                  ) : visibleUnexplored.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        {visibleUnexplored.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => openNote(w, "topic")}
                            className="flex items-center justify-between gap-2 rounded-[11px] bg-[rgba(118,118,128,0.08)] px-3 py-2.5 text-left transition active:scale-[0.98] dark:bg-[rgba(118,118,128,0.2)]"
                          >
                            <span className="font-editorial truncate text-[14px] font-semibold text-black dark:text-white">
                              {w.lemma}
                            </span>
                            <span className="shrink-0 text-[12px] text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                              {shortMeaning(w.coreMeaningZh, 4)}
                            </span>
                          </button>
                        ))}
                      </div>
                      {topicGroups.unexplored.length > unexploredLimit && (
                        <button
                          type="button"
                          onClick={() => setUnexploredLimit((n) => n + UNEXPLORED_STEP)}
                          className="mt-3 flex h-10 w-full items-center justify-center rounded-[12px] bg-[rgba(118,118,128,0.09)] text-[13px] font-medium text-[#007AFF] transition active:scale-[0.985] dark:bg-[rgba(118,118,128,0.22)] dark:text-[#0A84FF]"
                        >
                          展开更多（剩余 {topicGroups.unexplored.length - unexploredLimit} 词）
                        </button>
                      )}
                    </>
                  ) : (
                    <p className="py-2 text-center text-[13px] text-[rgba(60,60,67,0.52)]">
                      本章所有词汇都已点亮沉淀！
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
        {freeformModalEl}
      </div>
    );
  }

  // =========================================================================
  // SCREEN 1: KNOWLEDGE VAULT HOME (Apple Books / Notes / Health Hierarchy)
  // =========================================================================
  const masteredPct =
    vaultStats.total > 0 ? Math.min(100, (vaultStats.mastered.length / vaultStats.total) * 100) : 0;
  const learningPct =
    vaultStats.total > 0 ? Math.min(100, (vaultStats.learning.length / vaultStats.total) * 100) : 0;
  const weakPct =
    vaultStats.total > 0 ? Math.min(100, (vaultStats.weak.length / vaultStats.total) * 100) : 0;

  return (
    <div className="space-y-6 px-5 pb-32 pt-5">
      {/* 1. Apple Large Title Navigation Header + Collapsible iOS Search + Bookshelf Segmented Control */}
      <header className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="ios-large-title text-black dark:text-white">词海</h1>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="检索词汇"
              onClick={() => {
                setSearchOpen((open) => {
                  const next = !open;
                  if (next) {
                    window.setTimeout(() => searchInputRef.current?.focus(), 60);
                  } else {
                    setQuery("");
                    setAddMsg(null);
                  }
                  return next;
                });
              }}
              className={`lg-chrome flex h-9 w-9 items-center justify-center rounded-full transition active:scale-92 ${
                searchOpen
                  ? "text-[#007AFF] dark:text-[#0A84FF]"
                  : "text-black dark:text-white"
              }`}
            >
              <Search className="h-[17px] w-[17px] stroke-[2]" />
            </button>

            <button
              type="button"
              onClick={() => openFreeformFor(activeFocusWord)}
              className="lg-chrome inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
            >
              <Orbit className="h-4 w-4 stroke-[2]" />
              <span>星图</span>
            </button>
          </div>
        </div>

        {/* Collapsible Native iOS Search Bar */}
        <AnimatePresence initial={false}>
          {searchOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.45)]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setAddMsg(null);
                    }}
                    placeholder="搜索已沉淀词，或输新英文词入库"
                    className="h-10 w-full rounded-[12px] bg-[rgba(118,118,128,0.12)] pl-9 pr-3 text-[15px] text-black placeholder:text-[rgba(60,60,67,0.48)] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35 dark:bg-[rgba(118,118,128,0.28)] dark:text-white dark:placeholder:text-[rgba(235,235,245,0.45)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    setQuery("");
                    setAddMsg(null);
                  }}
                  className="shrink-0 px-1 text-[15px] text-[#007AFF] dark:text-[#0A84FF]"
                >
                  取消
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full-Width iOS Segmented Control for Bookshelf */}
        {hasDkShelf && (
          <GlassSegmentedControl
            layoutId="lexicon-bookshelf-switch"
            size="md"
            fullWidth
            value={effectiveBook}
            onChange={(book) => {
              setActiveBook(book);
              setFocusWord(null);
              setFocusTrail([]);
            }}
            options={[
              { value: "ielts_22", label: "雅思真经" },
              { value: "dk_10000", label: "DK 实景图解" }
            ]}
          />
        )}
      </header>

      {/* Instant Search Overlay Results (when search query is non-empty) */}
      {searchOpen && trimmedQuery ? (
        <section className="space-y-3">
          {addMsg && (
            <div className="rounded-[14px] bg-[#007AFF]/10 px-3.5 py-2.5 text-[13px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/18 dark:text-[#64B5FF]">
              {addMsg}
            </div>
          )}

          {canLookupNewWord && (
            <button
              type="button"
              disabled={addingWord}
              onClick={() => void handleLookupAndAdd()}
              className="lg-paper flex w-full items-center justify-between gap-3 rounded-[18px] px-4 py-3.5 text-left transition active:scale-[0.985]"
            >
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  云端检索并收录「{trimmedQuery}」
                </div>
                <div className="mt-0.5 text-[12px] text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.52)]">
                  自动生成音标、释义与同义词，永久沉淀进词海
                </div>
              </div>
              {addingWord ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#007AFF]" />
              ) : (
                <Plus className="h-5 w-5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
              )}
            </button>
          )}

          {searchLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-[rgba(60,60,67,0.58)]">
              <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
              正在检索词海...
            </div>
          ) : searchResults.length > 0 ? (
            <div className="lg-paper overflow-hidden rounded-[20px]">
              {searchResults.map((w, idx) => {
                const status: MasteryStatus = progressMap[w.id]?.status ?? "new";
                const dotCls =
                  status === "mastered"
                    ? "bg-[#34C759]"
                    : status === "learning"
                      ? "bg-[#FF3B30]"
                      : status === "review"
                        ? "bg-[#007AFF]"
                        : "bg-[rgba(60,60,67,0.22)] dark:bg-white/20";
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => openNote(w, "vault")}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:bg-black/[0.03] dark:active:bg-white/[0.04] ${
                      idx < searchResults.length - 1 ? "ios-hairline-b" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dotCls}`} />
                      <div className="min-w-0">
                        <div className="font-editorial truncate text-[16px] font-bold text-black dark:text-white">
                          {w.lemma}
                        </div>
                        <div className="truncate text-[13px] text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
                          {w.pos} {w.coreMeaningZh}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[rgba(60,60,67,0.34)] dark:text-[rgba(235,235,245,0.32)]" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="lg-paper rounded-[20px] px-5 py-8 text-center text-[13px] text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.54)]">
              未找到匹配词条，可输入英文原词直接云端收录。
            </div>
          )}
        </section>
      ) : (
        <>
          {/* 2. Apple Health / iCloud Quiet Tidal Asset Card */}
          <section className="lg-paper relative overflow-hidden rounded-[24px] p-5">
            {/* Whisper-Thin Animated Tide Silhouette */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] overflow-hidden">
              <div className="ocean-wave-back absolute inset-x-0 top-1 h-full w-[200%] text-[#007AFF]/[0.055] dark:text-[#0A84FF]/[0.1]">
                <svg viewBox="0 0 800 100" preserveAspectRatio="none" className="h-full w-full">
                  <path
                    d="M0,34 C140,12 260,56 400,34 C540,12 660,56 800,34 L800,100 L0,100 Z"
                    fill="currentColor"
                  />
                </svg>
              </div>
              <div className="ocean-wave-front absolute inset-x-0 top-3 h-full w-[200%] text-[#007AFF]/[0.08] dark:text-[#0A84FF]/[0.14]">
                <svg viewBox="0 0 800 100" preserveAspectRatio="none" className="h-full w-full">
                  <path
                    d="M0,40 C160,60 320,16 480,40 C640,60 720,24 800,40 L800,100 L0,100 Z"
                    fill="currentColor"
                  />
                </svg>
              </div>
            </div>

            <div className="relative z-10">
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openCollection("all")}
                  className="text-left transition active:opacity-70"
                >
                  <div className="text-[13px] font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                    已沉淀词汇资产
                  </div>
                  <div className="ios-num mt-1.5 flex items-baseline gap-1.5">
                    <span className="text-[32px] font-bold leading-none tracking-[-0.03em] text-black dark:text-white">
                      {vaultStats.captured.length}
                    </span>
                    <span className="text-[15px] text-[rgba(60,60,67,0.42)] dark:text-[rgba(235,235,245,0.38)]">
                      / {vaultStats.total.toLocaleString()} 词
                    </span>
                  </div>
                </button>

                {/* Apple Health–style Clean Inline Status Legend */}
                <div className="ios-num flex flex-col items-end gap-1.5 pt-0.5 text-[13px]">
                  <button
                    type="button"
                    onClick={() => openCollection("weak")}
                    className="flex items-center gap-1.5 transition active:opacity-60"
                  >
                    <span className="h-[7px] w-[7px] rounded-full bg-[#FF3B30] dark:bg-[#FF453A]" />
                    <span className="text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      待巩固
                    </span>
                    <span className="font-semibold text-black dark:text-white">
                      {vaultStats.weak.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCollection("mastered")}
                    className="flex items-center gap-1.5 transition active:opacity-60"
                  >
                    <span className="h-[7px] w-[7px] rounded-full bg-[#34C759] dark:bg-[#30D158]" />
                    <span className="text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                      已掌握
                    </span>
                    <span className="font-semibold text-black dark:text-white">
                      {vaultStats.mastered.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* Apple Storage–style Hairline Multi-Segment Progress Bar */}
              <div className="mt-4 flex h-[4px] w-full gap-[2px] overflow-hidden rounded-full bg-[rgba(118,118,128,0.12)] dark:bg-[rgba(118,118,128,0.28)]">
                {masteredPct > 0 && (
                  <div
                    className="h-full rounded-full bg-[#34C759] dark:bg-[#30D158]"
                    style={{ width: `${Math.max(4, masteredPct)}%` }}
                  />
                )}
                {learningPct > 0 && (
                  <div
                    className="h-full rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                    style={{ width: `${Math.max(4, learningPct)}%` }}
                  />
                )}
                {weakPct > 0 && (
                  <div
                    className="h-full rounded-full bg-[#FF3B30] dark:bg-[#FF453A]"
                    style={{ width: `${Math.max(4, weakPct)}%` }}
                  />
                )}
              </div>
            </div>
          </section>

          {/* 3. Recent Captures Horizontal Peek Rail (Apple Journal / Books) */}
          {recentRailWords.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between px-0.5">
                <h2 className="ios-section-title text-black dark:text-white">
                  {vaultStats.captured.length > 0 ? "最近沉淀" : "精选启航词"}
                </h2>
                <button
                  type="button"
                  onClick={() => openCollection("all")}
                  className="inline-flex items-center gap-0.5 text-[15px] text-[#007AFF] transition active:opacity-60 dark:text-[#0A84FF]"
                >
                  <span>全部</span>
                  <ChevronRight className="h-4 w-4 stroke-[2.2]" />
                </button>
              </div>

              <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
                {recentRailWords.map((w) => {
                  const p = progressMap[w.id];
                  const isWeak =
                    p && (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= now);
                  const isMastered = p?.status === "mastered";
                  const dotCls = isMastered
                    ? "bg-[#34C759] dark:bg-[#30D158]"
                    : isWeak
                      ? "bg-[#FF3B30] dark:bg-[#FF453A]"
                      : p && p.status !== "new"
                        ? "bg-[#007AFF] dark:bg-[#0A84FF]"
                        : "bg-[rgba(60,60,67,0.25)] dark:bg-white/25";
                  const firstEp = backlinkIndex[w.id]?.[0];
                  const sourceLabel = firstEp
                    ? primaryEpisodeTitle(firstEp.episodeTitle)
                    : isMastered
                      ? "已掌握"
                      : w.chapterId.startsWith("dk")
                        ? "DK 实景"
                        : `Band ${w.bandLevel.toFixed(1)}`;

                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => openNote(w, "vault")}
                      className="lg-paper w-[150px] shrink-0 rounded-[20px] p-4 text-left transition active:scale-[0.975]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dotCls}`} />
                        <span className="truncate text-[12px] text-[rgba(60,60,67,0.45)] dark:text-[rgba(235,235,245,0.42)]">
                          {sourceLabel}
                        </span>
                      </div>
                      <div className="font-editorial mt-3 truncate text-[19px] font-bold leading-tight tracking-[-0.01em] text-black dark:text-white">
                        {w.lemma}
                      </div>
                      <div className="mt-1 truncate text-[13px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                        {w.pos} {w.coreMeaningZh}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. 2-Column Knowledge Folders Grid (Apple Reminders / Notes Smart Cards) */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between px-0.5">
              <h2 className="ios-section-title text-black dark:text-white">
                {effectiveBook === "dk_10000" ? "实景主题海域" : "知识海域"}
              </h2>
              <span className="ios-num text-[13px] text-[rgba(60,60,67,0.45)] dark:text-[rgba(235,235,245,0.42)]">
                {bookChapters.length} 个专题
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {orderedFolders.map(({ ch, idx, learnedCount, epCount, total }) => {
                const Icon = TOPIC_ICONS[idx % TOPIC_ICONS.length];
                const isActive = learnedCount > 0 || epCount > 0;
                const tint = isActive
                  ? TOPIC_TINTS[idx % TOPIC_TINTS.length]
                  : "bg-[rgba(118,118,128,0.08)] text-[rgba(60,60,67,0.42)] dark:bg-[rgba(118,118,128,0.2)] dark:text-[rgba(235,235,245,0.38)]";
                const pct = total > 0 ? Math.min(100, Math.round((learnedCount / total) * 100)) : 0;
                const subtitle =
                  epCount > 0
                    ? `${epCount} 幕剧关联`
                    : learnedCount > 0
                      ? `已沉淀 ${learnedCount} 词`
                      : "待探索水域";

                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => openTopic(ch.id)}
                    className="lg-paper rounded-[22px] p-4 text-left transition active:scale-[0.975]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${tint}`}
                      >
                        <Icon className="h-[17px] w-[17px] stroke-[1.9]" />
                      </div>
                      <span className="ios-num text-[13px] font-semibold text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                        {learnedCount}
                        <span className="font-normal text-[rgba(60,60,67,0.38)] dark:text-[rgba(235,235,245,0.36)]">
                          /{total}
                        </span>
                      </span>
                    </div>

                    <div
                      className={`mt-3.5 truncate text-[16px] font-semibold tracking-[-0.015em] ${
                        isActive
                          ? "text-black dark:text-white"
                          : "text-[rgba(60,60,67,0.72)] dark:text-[rgba(235,235,245,0.66)]"
                      }`}
                    >
                      {ch.titleZh}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                      {subtitle}
                    </div>

                    <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-[rgba(118,118,128,0.1)] dark:bg-[rgba(118,118,128,0.22)]">
                      {learnedCount > 0 && (
                        <div
                          className="h-full rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
                          style={{ width: `${Math.max(8, pct)}%` }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
      {freeformModalEl}
    </div>
  );
}
