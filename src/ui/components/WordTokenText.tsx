import type { ReadingMode, ScriptText } from "../../domain/story";
import type { VocabWord } from "../../domain/vocab";
import { parseVocabMarkup } from "../../engine/markupParser";

interface WordTokenTextProps {
  text: ScriptText;
  readingMode: ReadingMode;
  wordMap: Record<string, VocabWord>;
  onInspectWord?: (wordId: string, surface: string) => void;
  /** Optional quick-gloss handler for any non-target English word in the sentence */
  onQuickGloss?: (surface: string) => void;
  interactive?: boolean;
  className?: string;
}

const ENGLISH_WORD_REGEX = /([A-Za-z]{2,}(?:['’-][A-Za-z]+)*)/g;

export function WordTokenText({
  text,
  readingMode,
  wordMap,
  onInspectWord,
  onQuickGloss,
  interactive = true,
  className = ""
}: WordTokenTextProps) {
  const raw = readingMode === "english_full" ? text.englishFull : text.bilingualMixed;
  const segments = parseVocabMarkup(raw, wordMap);

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          if (!interactive || !onQuickGloss) {
            return <span key={idx}>{seg.text}</span>;
          }
          return (
            <PlainEnglishTokens
              key={idx}
              text={seg.text}
              onQuickGloss={onQuickGloss}
            />
          );
        }
        if (!interactive || !onInspectWord) {
          return (
            <span
              key={idx}
              className="mx-0.5 inline-block rounded-md bg-[#007AFF]/[0.11] px-1.5 py-0.5 font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
            >
              {seg.surface}
            </span>
          );
        }
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInspectWord(seg.wordId, seg.surface);
            }}
            className="mx-0.5 inline-flex items-baseline rounded-md bg-[#007AFF]/[0.11] px-1.5 py-[1px] font-medium text-[#0066CC] transition-colors hover:bg-[#007AFF]/[0.18] active:scale-[0.97] dark:bg-[#0A84FF]/[0.22] dark:text-[#64B5FF] dark:hover:bg-[#0A84FF]/[0.3]"
          >
            {seg.surface}
          </button>
        );
      })}
    </span>
  );
}

function PlainEnglishTokens({
  text,
  onQuickGloss
}: {
  text: string;
  onQuickGloss: (surface: string) => void;
}) {
  const parts = text.split(ENGLISH_WORD_REGEX);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (i % 2 === 1) {
          return (
            <span
              key={i}
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                onQuickGloss(part);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onQuickGloss(part);
                }
              }}
              className="cursor-pointer rounded px-[1px] decoration-black/25 decoration-dotted underline-offset-4 transition-colors hover:bg-black/[0.06] hover:underline active:bg-black/[0.1] dark:decoration-white/25 dark:hover:bg-white/[0.1]"
            >
              {part}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
