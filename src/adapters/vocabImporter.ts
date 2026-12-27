import type { VocabWord, WordPos } from "../domain/vocab";

const VALID_POS = new Set<WordPos>(["n.", "v.", "adj.", "adv.", "phr."]);

/**
 * Parse user-provided CSV or JSON custom vocabulary into VocabWord[].
 * Expected CSV header:
 * lemma,pos,coreMeaningZh,ieltsSynonyms,englishCue,bandLevel,chapterId
 * (ieltsSynonyms separated by `|` or `;`)
 */
export function parseCustomVocabImport(
  rawText: string,
  defaultChapterId = "ch01_nature_geography"
): VocabWord[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr
      .map((item) => normalizeWordRecord(item as Record<string, unknown>, defaultChapterId))
      .filter((w): w is VocabWord => Boolean(w));
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const startIdx = /^lemma\s*,/i.test(lines[0]) ? 1 : 0;
  const words: VocabWord[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const lemma = cols[0]?.trim();
    const coreMeaningZh = cols[2]?.trim();
    if (!lemma || !coreMeaningZh) continue;

    const rawPos = (cols[1]?.trim() || "v.") as WordPos;
    const pos: WordPos = VALID_POS.has(rawPos) ? rawPos : "v.";
    const synonyms = (cols[3] ?? "")
      .split(/[|;、/]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const englishCue =
      cols[4]?.trim() || `Academic IELTS vocabulary related to "${lemma}"`;
    const parsedBand = Number(cols[5]?.trim());
    const bandLevel = normalizeBand(parsedBand);
    const chapterId = cols[6]?.trim() || defaultChapterId;

    words.push({
      id: `w_custom_${slugify(lemma)}`,
      lemma,
      phoneticUK: "",
      pos,
      coreMeaningZh,
      englishCue,
      ieltsSynonyms: synonyms.length ? synonyms : [lemma],
      collocations: [],
      bandLevel,
      chapterId
    });
  }

  return words;
}

function normalizeWordRecord(
  obj: Record<string, unknown>,
  defaultChapterId: string
): VocabWord | null {
  const lemma = String(obj.lemma ?? "").trim();
  const coreMeaningZh = String(obj.coreMeaningZh ?? obj.meaning ?? "").trim();
  if (!lemma || !coreMeaningZh) return null;

  const rawPos = String(obj.pos ?? "v.").trim() as WordPos;
  const pos: WordPos = VALID_POS.has(rawPos) ? rawPos : "v.";
  const synonymsRaw = obj.ieltsSynonyms;
  const ieltsSynonyms = Array.isArray(synonymsRaw)
    ? synonymsRaw.map((s) => String(s).trim()).filter(Boolean)
    : typeof synonymsRaw === "string"
      ? synonymsRaw
          .split(/[|;,/]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  return {
    id: String(obj.id || `w_custom_${slugify(lemma)}`),
    lemma,
    phoneticUK: String(obj.phoneticUK ?? ""),
    phoneticUS: obj.phoneticUS ? String(obj.phoneticUS) : undefined,
    pos,
    coreMeaningZh,
    englishCue:
      String(obj.englishCue ?? "").trim() ||
      `Academic IELTS vocabulary related to "${lemma}"`,
    etymologyHint: obj.etymologyHint ? String(obj.etymologyHint) : undefined,
    ieltsSynonyms,
    collocations: Array.isArray(obj.collocations)
      ? obj.collocations.map(String)
      : [],
    bandLevel: normalizeBand(Number(obj.bandLevel)),
    chapterId: String(obj.chapterId || defaultChapterId)
  };
}

function normalizeBand(val: number): 5.5 | 6.0 | 6.5 | 7.0 | 7.5 {
  if (val >= 7.5) return 7.5;
  if (val >= 7.0) return 7.0;
  if (val >= 6.5) return 6.5;
  if (val >= 6.0) return 6.0;
  return 5.5;
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}
