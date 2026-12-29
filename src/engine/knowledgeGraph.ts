import type { WordGraphPayload } from "../adapters/apiClient";
import type { EpisodeScript, ScriptText } from "../domain/story";
import type { UserWordProgress, VocabWord } from "../domain/vocab";
import { stripVocabMarkup } from "./markupParser";

export interface WordEpisodeBacklink {
  episodeId: string;
  episodeTitle: string;
  chapterId: string;
  source: EpisodeScript["source"];
  snippetEn: string;
  snippetZh?: string;
}

export type ConstellationNodeKind =
  | "synonym"
  | "antonym"
  | "word_family"
  | "dk_scene"
  | "episode"
  | "chapter_peer";

export interface ConstellationNode {
  id: string;
  label: string;
  sublabel?: string;
  relationLabel: string;
  kind: ConstellationNodeKind;
  /** Linked VocabWord if already loaded locally or hydrated from graph API */
  word?: VocabWord;
  /** Linked Episode if kind === "episode" */
  episodeId?: string;
  /** Mastery status if linked to a vocab word */
  mastered?: boolean;
  /** True when user marked hard or currently in learning/due state */
  weak?: boolean;
}

export interface Ring2Satellite {
  id: string;
  label: string;
  parentIndex: number;
}

const TOKEN_RE = /\{\{v:([a-zA-Z0-9_-]+)(?:\|([^}]+))?\}\}/g;
const ZH_STOP_CHARS = new Set([
  "的", "地", "得", "了", "与", "和", "或", "使", "被", "把", "在", "对", "为", "之", "一", "个", "种", "性", "化"
]);

function extractMentionedWordIds(text?: ScriptText): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const raw of [text.englishFull, text.bilingualMixed]) {
    if (!raw) continue;
    TOKEN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TOKEN_RE.exec(raw)) !== null) {
      found.add(m[1]);
    }
  }
  return Array.from(found);
}

function zhOverlapScore(a: string, b: string): number {
  const charsA = new Set(
    Array.from(a).filter((ch) => /[\u4e00-\u9fff]/.test(ch) && !ZH_STOP_CHARS.has(ch))
  );
  let score = 0;
  for (const ch of b) {
    if (charsA.has(ch)) score += 1;
  }
  return score;
}

/**
 * Build a reverse backlink index: wordId -> episodes & real dialogue snippets where the word appears.
 * Powers the Knowledge Base backlinks ("出场于 · 白夜冰隙") and Constellation Graph.
 */
export function buildWordBacklinkIndex(
  episodes: EpisodeScript[],
  wordMap: Record<string, VocabWord>
): Record<string, WordEpisodeBacklink[]> {
  const index: Record<string, WordEpisodeBacklink[]> = {};

  const addLink = (wordId: string, ep: EpisodeScript, text?: ScriptText) => {
    const bucket = index[wordId] ?? [];
    if (bucket.some((item) => item.episodeId === ep.id)) return;
    const snippetEn = text?.englishFull
      ? stripVocabMarkup(text.englishFull, wordMap).trim()
      : "";
    const snippetZh = text?.zhTranslation?.trim() || undefined;
    bucket.push({
      episodeId: ep.id,
      episodeTitle: ep.title,
      chapterId: ep.chapterId,
      source: ep.source,
      snippetEn,
      snippetZh
    });
    index[wordId] = bucket;
  };

  for (const ep of episodes) {
    for (const node of Object.values(ep.nodes ?? {})) {
      if (node.type === "narration") {
        for (const beat of node.beats ?? []) {
          for (const wid of extractMentionedWordIds(beat.text)) {
            addLink(wid, ep, beat.text);
          }
        }
      } else if (node.type === "choice") {
        for (const wid of extractMentionedWordIds(node.prompt)) {
          addLink(wid, ep, node.prompt);
        }
        for (const opt of node.options ?? []) {
          if (opt.linkedWordId) {
            addLink(opt.linkedWordId, ep, opt.feedback ?? opt.label);
          }
          for (const wid of extractMentionedWordIds(opt.feedback)) {
            addLink(wid, ep, opt.feedback);
          }
        }
      } else if (node.type === "ending") {
        for (const wid of extractMentionedWordIds(node.epilogue)) {
          addLink(wid, ep, node.epilogue);
        }
      }
    }

    for (const wid of [...(ep.targetWordIds ?? []), ...(ep.reviewWordIds ?? [])]) {
      addLink(wid, ep);
    }
  }

  return index;
}

/**
 * Compute up to 6 semantically verified 1-hop neighbor nodes around a center focus word.
 * Strict quality gate:
 *   1. Same-POS IELTS synonyms (up to 3)
 *   2. Same-POS antonyms (up to 2)
 *   3. Morphological word family (up to 2)
 *   4. Linked Theater episode backlinks (up to 1)
 *   5. DK same visual-plate real-life scene peers (for DK words or DK-matched IELTS words)
 *   6. Last-resort fallback ONLY when < 3 nodes exist: strictly SAME POS peers ranked by
 *      Chinese semantic overlap (never pads an adjective/verb with unrelated nouns!).
 */
export function buildLocalConstellation(params: {
  center: VocabWord;
  candidatePool: VocabWord[];
  backlinks: WordEpisodeBacklink[];
  progressMap: Record<string, UserWordProgress>;
  graphData?: WordGraphPayload | null;
  maxNodes?: number;
}): ConstellationNode[] {
  const { center, candidatePool, backlinks, progressMap, graphData, maxNodes = 6 } = params;
  const nodes: ConstellationNode[] = [];
  const usedLemmas = new Set<string>([center.lemma.toLowerCase()]);

  // Build lemma -> list of candidate words (preserving multi-POS words cleanly)
  const wordsByLemma = new Map<string, VocabWord[]>();
  const registerWord = (w: VocabWord) => {
    const key = w.lemma.toLowerCase();
    const list = wordsByLemma.get(key) ?? [];
    if (!list.some((x) => x.id === w.id)) {
      list.push(w);
      wordsByLemma.set(key, list);
    }
  };
  for (const w of graphData?.hydratedWords ?? []) registerWord(w);
  for (const w of graphData?.dkScenePeers ?? []) registerWord(w);
  for (const w of candidatePool) registerWord(w);

  const findLinkedWord = (low: string, preferSamePos: boolean): VocabWord | undefined => {
    const list = wordsByLemma.get(low);
    if (!list || list.length === 0) return undefined;
    if (preferSamePos) {
      const exactPos = list.find((w) => w.pos === center.pos);
      if (exactPos) return exactPos;
    }
    return list[0];
  };

  const hasConflictingPos = (low: string): boolean => {
    if (center.pos === "phr.") return false;
    const list = wordsByLemma.get(low);
    if (!list || list.length === 0) return false;
    return !list.some((w) => w.pos === center.pos || w.pos === "phr.");
  };

  const makeProgFlags = (w?: VocabWord) => {
    const prog = w ? progressMap[w.id] : undefined;
    return {
      mastered: prog?.status === "mastered",
      weak: Boolean(prog && (prog.manualOverride === "hard" || prog.status === "learning"))
    };
  };

  // 1. Strict Same-POS IELTS Synonyms (up to 3)
  const rawSynonyms =
    graphData?.synonyms && graphData.synonyms.length > 0
      ? graphData.synonyms
      : center.ieltsSynonyms ?? [];
  let synCount = 0;
  for (const rawSyn of rawSynonyms) {
    if (nodes.length >= maxNodes || synCount >= 3) break;
    const syn = rawSyn.trim();
    const low = syn.toLowerCase();
    if (!syn || usedLemmas.has(low) || hasConflictingPos(low)) continue;
    usedLemmas.add(low);
    const linked = findLinkedWord(low, true);
    nodes.push({
      id: `syn:${low}`,
      label: linked?.lemma ?? syn,
      sublabel: linked ? shortMeaning(linked.coreMeaningZh) : "同义替换",
      relationLabel: "同义替换",
      kind: "synonym",
      word: linked,
      ...makeProgFlags(linked)
    });
    synCount += 1;
  }

  // 2. Strict Same-POS Antonyms (up to 2)
  const rawAntonyms =
    graphData?.antonyms && graphData.antonyms.length > 0
      ? graphData.antonyms
      : center.antonyms ?? [];
  let antCount = 0;
  for (const rawAnt of rawAntonyms) {
    if (nodes.length >= maxNodes || antCount >= 2) break;
    const ant = rawAnt.trim();
    const low = ant.toLowerCase();
    if (!ant || usedLemmas.has(low) || hasConflictingPos(low)) continue;
    usedLemmas.add(low);
    const linked = findLinkedWord(low, true);
    nodes.push({
      id: `ant:${low}`,
      label: linked?.lemma ?? ant,
      sublabel: linked ? shortMeaning(linked.coreMeaningZh) : "反义对比",
      relationLabel: "反义对比",
      kind: "antonym",
      word: linked,
      ...makeProgFlags(linked)
    });
    antCount += 1;
  }

  // 3. Morphological Word Family (up to 2 — intentionally allows related POS like abnormal -> abnormality)
  const rawFamily =
    graphData?.wordFamily && graphData.wordFamily.length > 0
      ? graphData.wordFamily
      : center.wordFamily ?? [];
  let famCount = 0;
  for (const rawFam of rawFamily) {
    if (nodes.length >= maxNodes || famCount >= 2) break;
    const fam = rawFam.trim();
    const low = fam.toLowerCase();
    if (!fam || usedLemmas.has(low)) continue;
    usedLemmas.add(low);
    const linked = findLinkedWord(low, false);
    nodes.push({
      id: `fam:${low}`,
      label: linked?.lemma ?? fam,
      sublabel: linked ? shortMeaning(linked.coreMeaningZh) : "同词族",
      relationLabel: "同词族",
      kind: "word_family",
      word: linked,
      ...makeProgFlags(linked)
    });
    famCount += 1;
  }

  // 4. Linked Theater Episode Backlink (up to 1 so vocabulary nodes stay primary)
  for (const bl of backlinks.slice(0, 1)) {
    if (nodes.length >= maxNodes) break;
    const cleanTitle = bl.episodeTitle.split(/\s*·\s*/)[0].trim();
    nodes.push({
      id: `ep:${bl.episodeId}`,
      label: cleanTitle.length > 9 ? `${cleanTitle.slice(0, 8)}…` : cleanTitle,
      sublabel: bl.source === "builtin" ? "官方剧场" : "AI 剧场",
      relationLabel: "剧场出处",
      kind: "episode",
      episodeId: bl.episodeId
    });
  }

  // 5. Genuine DK Same Visual-Plate Scene Peers (zero-cost real-world scene cluster!)
  const dkPeers = graphData?.dkScenePeers ?? [];
  if (dkPeers.length > 0 && nodes.length < maxNodes) {
    const shortScene = graphData?.dkSceneTitle
      ? graphData.dkSceneTitle.replace(/^DK\s*\d+\s*·\s*/i, "").trim().slice(0, 6)
      : "同实景";
    for (const peer of dkPeers) {
      if (nodes.length >= maxNodes) break;
      const low = peer.lemma.toLowerCase();
      if (usedLemmas.has(low)) continue;
      usedLemmas.add(low);
      nodes.push({
        id: `dk:${peer.id}`,
        label: peer.lemma,
        sublabel: shortMeaning(peer.coreMeaningZh),
        relationLabel: shortScene ? `同景·${shortScene}` : "同实景",
        kind: "dk_scene",
        word: peer,
        ...makeProgFlags(peer)
      });
    }
  }

  // 6. Strict Same-POS Fallback ONLY when sparse (< 3 nodes), ranked by Chinese semantic overlap
  if (nodes.length < 3) {
    const samePosPeers = candidatePool
      .filter(
        (w) =>
          w.chapterId === center.chapterId &&
          w.pos === center.pos &&
          !usedLemmas.has(w.lemma.toLowerCase())
      )
      .map((w) => ({
        word: w,
        overlap: zhOverlapScore(center.coreMeaningZh, w.coreMeaningZh)
      }))
      .sort((a, b) => b.overlap - a.overlap || a.word.lemma.localeCompare(b.word.lemma));

    const targetCap = Math.min(maxNodes, 4);
    for (const { word: peer, overlap } of samePosPeers) {
      if (nodes.length >= targetCap) break;
      // If we already have >= 2 real nodes, only add fallback peers that actually share semantic overlap
      if (nodes.length >= 2 && overlap === 0) break;
      const low = peer.lemma.toLowerCase();
      if (usedLemmas.has(low)) continue;
      usedLemmas.add(low);
      nodes.push({
        id: `peer:${peer.id}`,
        label: peer.lemma,
        sublabel: shortMeaning(peer.coreMeaningZh),
        relationLabel: overlap > 0 ? "语义相近" : "同域同性",
        kind: "chapter_peer",
        word: peer,
        ...makeProgFlags(peer)
      });
    }
  }

  return nodes;
}

/**
 * Derive up to 6 semantically relevant 2-hop ghost satellite labels for Overview (< 0.78x) tier.
 * Pulls 2-hop synonyms/antonyms/word-family from linked 1-hop words first, then same-POS peers.
 */
export function buildRing2Satellites(params: {
  center: VocabWord;
  nodes: ConstellationNode[];
  candidatePool: VocabWord[];
  maxSatellites?: number;
}): Ring2Satellite[] {
  const { center, nodes, candidatePool, maxSatellites = 6 } = params;
  if (nodes.length === 0) return [];

  const used = new Set<string>([
    center.lemma.toLowerCase(),
    ...nodes.map((n) => n.label.toLowerCase())
  ]);
  const satellites: Ring2Satellite[] = [];

  // 1. Pull real 2-hop synonyms / antonyms / family from linked 1-hop neighbor words
  nodes.forEach((node, idx) => {
    if (satellites.length >= maxSatellites || !node.word) return;
    const secondHopTerms = [
      ...(node.word.ieltsSynonyms ?? []),
      ...(node.word.antonyms ?? []),
      ...(node.word.wordFamily ?? [])
    ];
    for (const raw of secondHopTerms) {
      if (satellites.length >= maxSatellites) break;
      const syn = raw.trim();
      const low = syn.toLowerCase();
      if (!syn || used.has(low)) continue;
      used.add(low);
      satellites.push({ id: `r2:${idx}:${low}`, label: syn, parentIndex: idx });
      break;
    }
  });

  // 2. Fill remaining overview slots ONLY with same-POS chapter peers (never random cross-POS nouns!)
  if (satellites.length < maxSatellites) {
    const extras = candidatePool.filter(
      (w) =>
        w.chapterId === center.chapterId &&
        w.pos === center.pos &&
        !used.has(w.lemma.toLowerCase())
    );
    let idx = 0;
    for (const w of extras) {
      if (satellites.length >= maxSatellites) break;
      const low = w.lemma.toLowerCase();
      if (used.has(low)) continue;
      used.add(low);
      satellites.push({
        id: `r2:peer:${w.id}`,
        label: w.lemma,
        parentIndex: idx % nodes.length
      });
      idx += 1;
    }
  }

  return satellites;
}

function shortMeaning(zh: string): string {
  const first = zh.split(/[；;，,。]/)[0]?.trim() || zh.trim();
  return first.length > 8 ? `${first.slice(0, 7)}…` : first;
}
