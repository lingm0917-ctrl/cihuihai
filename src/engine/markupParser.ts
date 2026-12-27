import type { VocabWord } from "../domain/vocab";

export type TextSegment =
  | { type: "text"; text: string }
  | { type: "vocab"; wordId: string; surface: string };

const TOKEN_REGEX = /\{\{v:([a-zA-Z0-9_-]+)(?:\|([^}]+))?\}\}/g;

/**
 * Parse inline vocabulary anchors `{{v:wordId|surfaceForm}}` or `{{v:wordId}}`
 * into renderable text and interactive token segments.
 */
export function parseVocabMarkup(
  raw: string,
  wordMap?: Record<string, VocabWord>
): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", text: raw.slice(lastIndex, match.index) });
    }
    const wordId = match[1];
    const explicitSurface = match[2]?.trim();
    const fallbackLemma = wordMap?.[wordId]?.lemma ?? wordId.replace(/^w_/, "");
    segments.push({
      type: "vocab",
      wordId,
      surface: explicitSurface && explicitSurface.length > 0 ? explicitSurface : fallbackLemma
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    segments.push({ type: "text", text: raw.slice(lastIndex) });
  }

  return segments;
}

/**
 * Strip `{{v:...}}` tokens into clean plain text suitable for TTS or summaries.
 */
export function stripVocabMarkup(
  raw: string,
  wordMap?: Record<string, VocabWord>
): string {
  return parseVocabMarkup(raw, wordMap)
    .map((seg) => (seg.type === "text" ? seg.text : seg.surface))
    .join("");
}

/**
 * Extract unique word IDs referenced inside a marked-up string.
 */
export function extractWordIds(raw: string): string[] {
  const ids = new Set<string>();
  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(raw)) !== null) {
    ids.add(match[1]);
  }
  return Array.from(ids);
}
