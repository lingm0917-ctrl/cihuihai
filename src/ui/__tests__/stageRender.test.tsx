import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BUILTIN_EPISODES } from "../../data/episodes/builtinEpisodes";
import { BUILTIN_VOCAB, BUILTIN_VOCAB_MAP } from "../../data/vocab/builtinVocab";
import { lookupQuickGlossSync } from "../../adapters/quickGlossLookup";
import { QuickGlossPopover } from "../components/QuickGlossPopover";
import { WordTokenText } from "../components/WordTokenText";

describe("Story text & quick-gloss UI render smoke tests", () => {
  it("renders both amber target words and clickable non-target English words", () => {
    const firstNode = BUILTIN_EPISODES[0].nodes[BUILTIN_EPISODES[0].entryNodeId];
    expect(firstNode.type).toBe("narration");
    if (firstNode.type !== "narration") return;

    const html = renderToString(
      createElement(WordTokenText, {
        text: firstNode.beats[0].text,
        readingMode: "english_full",
        wordMap: BUILTIN_VOCAB_MAP,
        onInspectWord: () => {},
        onQuickGloss: () => {}
      })
    );

    expect(html).toContain("barren");
    expect(html).toContain("kerosene");
    expect(html).toContain("sputters");
    expect(html).toContain('role="button"');
  });

  it("renders QuickGlossPopover cleanly with Chinese gloss and Add-to-Lexicon CTA", () => {
    const hit = lookupQuickGlossSync("kerosene", BUILTIN_VOCAB);
    expect(hit).not.toBeNull();

    const html = renderToString(
      createElement(QuickGlossPopover, {
        surface: "kerosene",
        result: hit,
        loading: false,
        addedToLexicon: false,
        accent: "en-GB",
        speechRate: 0.95,
        onAddToLexicon: () => {},
        onClose: () => {}
      })
    );

    expect(html).toContain("kerosene");
    expect(html).toContain("煤油");
    expect(html).toContain("收入词本");
  });
});
