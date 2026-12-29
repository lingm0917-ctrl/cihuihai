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

export interface ConstellationNode {
  id: string;
  label: string;
  sublabel?: string;
  kind: "synonym" | "chapter_peer" | "episode";
  /** Linked VocabWord if already loaded locally */
  word?: VocabWord;
  /** Linked Episode if kind === "episode" */
  episodeId?: string;
  /** Mastery status if linked to a vocab word */
  mastered?: boolean;
}

const TOKEN_RE = /\{\{v:([a-zA-Z0-9_-]+)(?:\|([^}]+))?\}\}/g;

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

/**
 * Build a reverse backlink index: wordId -> episodes & real dialogue snippets where the word appears.
 * Powers the Knowledge Base backlinks ("出场于 · 白夜冰隙") and Local 1-Hop Constellation Graph.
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
    // 1. Scan actual dialogue beats / prompts / epilogues first so we capture rich sentence snippets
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

    // 2. Ensure declared target/review words always appear even if markup was simplified
    for (const wid of [...(ep.targetWordIds ?? []), ...(ep.reviewWordIds ?? [])]) {
      addLink(wid, ep);
    }
  }

  return index;
}

/**
 * Compute up to 8 crisp 1-hop neighbor nodes around a center focus word:
 * Priority: IELTS synonyms -> Episode backlinks -> Same-chapter visual peers.
 * Keeps mobile 390px graph uncluttered and 60fps.
 */
export function buildLocalConstellation(params: {
  center: VocabWord;
  candidatePool: VocabWord[];
  backlinks: WordEpisodeBacklink[];
  progressMap: Record<string, UserWordProgress>;
  maxNodes?: number;
}): ConstellationNode[] {
  const { center, candidatePool, backlinks, progressMap, maxNodes = 8 } = params;
  const nodes: ConstellationNode[] = [];
  const usedLemmas = new Set<string>([center.lemma.toLowerCase()]);

  const wordByLemma = new Map<string, VocabWord>();
  for (const w of candidatePool) {
    const key = w.lemma.toLowerCase();
    if (!wordByLemma.has(key)) wordByLemma.set(key, w);
  }

  // 1. IELTS Synonyms (up to 4)
  for (const rawSyn of center.ieltsSynonyms ?? []) {
    if (nodes.length >= maxNodes) break;
    const syn = rawSyn.trim();
    const low = syn.toLowerCase();
    if (!syn || usedLemmas.has(low)) continue;
    usedLemmas.add(low);
    const linked = wordByLemma.get(low);
    nodes.push({
      id: `syn:${low}`,
      label: linked?.lemma ?? syn,
      sublabel: linked ? shortMeaning(linked.coreMeaningZh) : "同义替换",
      kind: "synonym",
      word: linked,
      mastered: linked ? progressMap[linked.id]?.status === "mastered" : false
    });
    if (nodes.length >= 4) break;
  }

  // 2. Episode Backlinks (up to 2)
  for (const bl of backlinks.slice(0, 2)) {
    if (nodes.length >= maxNodes) break;
    const cleanTitle = bl.episodeTitle.split(/\s*·\s*/)[0].trim();
    nodes.push({
      id: `ep:${bl.episodeId}`,
      label: cleanTitle.length > 9 ? `${cleanTitle.slice(0, 8)}…` : cleanTitle,
      sublabel: bl.source === "builtin" ? "官方剧场" : "AI 剧场",
      kind: "episode",
      episodeId: bl.episodeId
    });
  }

  // 3. Same-chapter peers (fill remaining slots cleanly with deterministic spread)
  const sameChapter = candidatePool.filter(
    (w) => w.chapterId === center.chapterId && !usedLemmas.has(w.lemma.toLowerCase())
  );
  // Deterministic selection anchored by center lemma so jumping feels stable & organic
  let seed = 0;
  for (let i = 0; i < center.lemma.length; i++) {
    seed = (seed * 31 + center.lemma.charCodeAt(i)) >>> 0;
  }
  const startIdx = sameChapter.length > 0 ? seed % sameChapter.length : 0;
  for (let offset = 0; offset < sameChapter.length && nodes.length < maxNodes; offset++) {
    const peer = sameChapter[(startIdx + offset) % sameChapter.length];
    const low = peer.lemma.toLowerCase();
    if (usedLemmas.has(low)) continue;
    usedLemmas.add(low);
    nodes.push({
      id: `peer:${peer.id}`,
      label: peer.lemma,
      sublabel: shortMeaning(peer.coreMeaningZh),
      kind: "chapter_peer",
      word: peer,
      mastered: progressMap[peer.id]?.status === "mastered"
    });
  }

  return nodes;
}

function shortMeaning(zh: string): string {
  const first = zh.split(/[；;，,。]/)[0]?.trim() || zh.trim();
  return first.length > 8 ? `${first.slice(0, 7)}…` : first;
}
