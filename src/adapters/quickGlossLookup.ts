import { STORY_GLOSS_DICT } from "../data/vocab/storyGlossDict";
import type { VocabWord } from "../domain/vocab";
import type { WordVisualPayload } from "./apiClient";
import { API_BASE } from "./mediaUrl";

export interface QuickGlossResult {
  surface: string;
  lemma: string;
  pos: string;
  zh?: string;
  en?: string;
  phonetic?: string;
  source: "ielts_bank" | "dk_bank" | "offline_dict" | "online_dict" | "not_found";
  /** Linked official vocab word if loaded locally */
  ieltsWord?: VocabWord;
  /** Optional DK or Wanx visual illustration returned by /api/v1/gloss/{word} */
  visual?: WordVisualPayload | null;
}

const onlineCache = new Map<string, QuickGlossResult>();

/**
 * Clean punctuation/possessives from a tapped token and generate candidate base lemmas.
 */
export function generateLemmaCandidates(rawSurface: string): string[] {
  const cleaned = rawSurface
    .replace(/[’']/g, "'")
    .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "")
    .replace(/'(s|re|ll|ve|d|m|t)$/i, "")
    .toLowerCase();

  if (!cleaned) return [];

  const candidates = new Set<string>([cleaned]);

  // Basic regular English inflection stemming
  if (cleaned.endsWith("ies") && cleaned.length > 4) {
    candidates.add(cleaned.slice(0, -3) + "y");
  }
  if (cleaned.endsWith("es") && cleaned.length > 3) {
    candidates.add(cleaned.slice(0, -2));
    candidates.add(cleaned.slice(0, -1));
  }
  if (cleaned.endsWith("s") && cleaned.length > 2 && !cleaned.endsWith("ss")) {
    candidates.add(cleaned.slice(0, -1));
  }
  if (cleaned.endsWith("ied") && cleaned.length > 4) {
    candidates.add(cleaned.slice(0, -3) + "y");
  }
  if (cleaned.endsWith("ed") && cleaned.length > 3) {
    candidates.add(cleaned.slice(0, -2));
    candidates.add(cleaned.slice(0, -1));
    // doubled consonant e.g. trapped -> trap, tripped -> trip
    const base = cleaned.slice(0, -2);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      candidates.add(base.slice(0, -1));
    }
  }
  if (cleaned.endsWith("ing") && cleaned.length > 4) {
    const base = cleaned.slice(0, -3);
    candidates.add(base);
    candidates.add(base + "e");
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      candidates.add(base.slice(0, -1));
    }
  }
  if (cleaned.endsWith("er") && cleaned.length > 4) {
    const base = cleaned.slice(0, -2);
    candidates.add(base);
    candidates.add(base + "e");
  }
  if (cleaned.endsWith("est") && cleaned.length > 5) {
    const base = cleaned.slice(0, -3);
    candidates.add(base);
    candidates.add(base + "e");
  }

  return Array.from(candidates);
}

/**
 * Synchronous instant lookup against loaded IELTS vocab bank + offline quick-gloss dictionary.
 */
export function lookupQuickGlossSync(
  surface: string,
  allWords: VocabWord[]
): QuickGlossResult | null {
  const candidates = generateLemmaCandidates(surface);
  if (!candidates.length) return null;

  // 1. Check loaded IELTS vocabulary bank first (covers words from any chapter / custom imports)
  const wordByLemma = new Map<string, VocabWord>();
  for (const w of allWords) {
    wordByLemma.set(w.lemma.toLowerCase(), w);
  }
  for (const cand of candidates) {
    const foundIelts = wordByLemma.get(cand);
    if (foundIelts) {
      return {
        surface,
        lemma: foundIelts.lemma,
        pos: foundIelts.pos,
        zh: foundIelts.coreMeaningZh,
        en: foundIelts.englishCue,
        phonetic: foundIelts.phoneticUK,
        source: "ielts_bank",
        ieltsWord: foundIelts
      };
    }
  }

  // 2. Check offline story quick-gloss dictionary
  for (const cand of candidates) {
    const entry = STORY_GLOSS_DICT[cand];
    if (entry) {
      return {
        surface,
        lemma: cand,
        pos: entry.pos,
        zh: entry.zh,
        en: entry.en,
        source: "offline_dict"
      };
    }
  }

  // 3. Check in-memory online cache
  for (const cand of candidates) {
    const cached = onlineCache.get(cand);
    if (cached) {
      return { ...cached, surface };
    }
  }

  return null;
}

/**
 * Online fallback lookup: tries LexiQuest backend shared gloss cache first
 * (/api/v1/gloss/{word}), then falls back to public Free Dictionary API.
 */
export async function lookupQuickGlossOnline(
  surface: string,
  signal?: AbortSignal
): Promise<QuickGlossResult> {
  const candidates = generateLemmaCandidates(surface);
  const queryWord = candidates[0] || surface.toLowerCase();

  const cached = onlineCache.get(queryWord);
  if (cached) return { ...cached, surface };

  // 1. Try LexiQuest backend shared cache (fast & merges IELTS 22 + DK 10,000 + visuals)
  try {
    const srvRes = await fetch(`${API_BASE}/gloss/${encodeURIComponent(surface)}`, { signal });
    if (srvRes.ok) {
      const body = (await srvRes.json()) as {
        lemma: string;
        pos: string;
        zh?: string;
        en?: string;
        phonetic?: string;
        source: string;
        visual?: WordVisualPayload | null;
      };
      if (body.source && body.source !== "not_found") {
        const mappedSource: QuickGlossResult["source"] =
          body.source === "dk_bank"
            ? "dk_bank"
            : body.source === "ielts_bank"
              ? "ielts_bank"
              : "online_dict";
        const result: QuickGlossResult = {
          surface,
          lemma: body.lemma || queryWord,
          pos: body.pos || "",
          zh: body.zh,
          en: body.en,
          phonetic: body.phonetic,
          source: mappedSource,
          visual: body.visual ?? null
        };
        onlineCache.set(queryWord, result);
        return result;
      }
    }
  } catch {
    // Offline or backend unavailable; fall through to public dictionary API
  }

  // 2. Public Free Dictionary API fallback
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(queryWord)}`,
      { signal }
    );
    if (!res.ok) {
      return {
        surface,
        lemma: queryWord,
        pos: "",
        source: "not_found"
      };
    }
    const data = (await res.json()) as Array<{
      word?: string;
      phonetic?: string;
      phonetics?: Array<{ text?: string }>;
      meanings?: Array<{
        partOfSpeech?: string;
        definitions?: Array<{ definition?: string }>;
      }>;
    }>;
    const first = data[0];
    const meaning = first?.meanings?.[0];
    const phonetic =
      first?.phonetic || first?.phonetics?.find((p) => p.text)?.text || undefined;
    const def = meaning?.definitions?.[0]?.definition;

    const result: QuickGlossResult = {
      surface,
      lemma: first?.word || queryWord,
      pos: meaning?.partOfSpeech ? `${meaning.partOfSpeech.slice(0, 4)}.` : "",
      en: def,
      phonetic,
      source: def ? "online_dict" : "not_found"
    };
    onlineCache.set(queryWord, result);
    return result;
  } catch {
    return {
      surface,
      lemma: queryWord,
      pos: "",
      source: "not_found"
    };
  }
}
