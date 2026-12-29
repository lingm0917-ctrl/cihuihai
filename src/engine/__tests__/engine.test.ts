import { describe, expect, it } from "vitest";
import { BUILTIN_EPISODES } from "../../data/episodes/builtinEpisodes";
import { BUILTIN_VOCAB, BUILTIN_VOCAB_MAP } from "../../data/vocab/builtinVocab";
import { assetResolver } from "../../data/assetManifest";
import {
  generateLemmaCandidates,
  lookupQuickGlossSync
} from "../../adapters/quickGlossLookup";
import { extractWordIds, parseVocabMarkup, stripVocabMarkup } from "../markupParser";
import { buildLocalConstellation, buildWordBacklinkIndex } from "../knowledgeGraph";
import { validateEpisodeScript } from "../scriptValidator";
import {
  applyManualOverride,
  createInitialWordProgress,
  deriveRatingFromSignal,
  scheduleNextReview
} from "../srsScheduler";
import { StoryRuntimeEngine } from "../storyRuntime";
import { parseCustomVocabImport } from "../../adapters/vocabImporter";

describe("markupParser", () => {
  it("parses surface-form inflections and strips markup cleanly", () => {
    const raw = "Fuel is {{v:w_deplete|depleting}} while {{v:w_permafrost}} thaws.";
    const segments = parseVocabMarkup(raw, BUILTIN_VOCAB_MAP);
    expect(segments).toEqual([
      { type: "text", text: "Fuel is " },
      { type: "vocab", wordId: "w_deplete", surface: "depleting" },
      { type: "text", text: " while " },
      { type: "vocab", wordId: "w_permafrost", surface: "permafrost" },
      { type: "text", text: " thaws." }
    ]);
    expect(stripVocabMarkup(raw, BUILTIN_VOCAB_MAP)).toBe(
      "Fuel is depleting while permafrost thaws."
    );
    expect(extractWordIds(raw)).toEqual(["w_deplete", "w_permafrost"]);
  });
});

describe("scriptValidator", () => {
  it("validates all built-in episodes with zero errors and zero warnings", () => {
    const validWordIds = new Set(Object.keys(BUILTIN_VOCAB_MAP));
    const validSceneKeys = assetResolver.getValidSceneKeys();

    for (const ep of BUILTIN_EPISODES) {
      const res = validateEpisodeScript(ep, { validWordIds, validSceneKeys });
      expect(res.errors, `Errors in ${ep.id}`).toEqual([]);
      expect(res.warnings, `Warnings in ${ep.id}`).toEqual([]);
      expect(res.valid).toBe(true);
    }
  });

  it("rejects dangling transitions and inescapable cycles", () => {
    const broken = {
      ...BUILTIN_EPISODES[0],
      nodes: {
        n1: {
          id: "n1",
          type: "narration" as const,
          beats: [{ id: "b1", text: { bilingualMixed: "hi", englishFull: "hi" } }],
          nextNodeId: "n1"
        }
      },
      entryNodeId: "n1"
    };
    const res = validateEpisodeScript(broken);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("EndingNode"))).toBe(true);
  });
});

describe("StoryRuntimeEngine & implicit FSRS", () => {
  it("runs a full episode to Rank S and computes implicit ratings accurately", () => {
    const engine = new StoryRuntimeEngine();
    const ep = BUILTIN_EPISODES[0];
    let snap = engine.startEpisode(ep, "bilingual_mixed");
    expect(snap.status).toBe("playing");
    expect(snap.activeSceneKey).toBe("ch01_polar_camp");

    // Inspect w_deplete only at stage 1 (English cue + audio)
    engine.recordWordInspect("w_deplete", 1, true);
    // Peek Chinese on w_permafrost (stage 2 -> should yield Hard rating = 2)
    engine.recordWordInspect("w_permafrost", 2, true);

    // Advance through opening narration beats into Choice 1
    while (snap.status === "playing") {
      snap = engine.advanceBeat();
    }
    expect(snap.status).toBe("awaiting_choice");
    expect(snap.activeSceneKey).toBe("ch01_polar_chasm");

    // Pick optimal choices across all 3 choice nodes
    const optimalIds = ["opt_c1_hazardous", "opt_c2_mitigate", "opt_c3_persevere"];
    for (const optId of optimalIds) {
      while (snap.status === "playing") {
        snap = engine.advanceBeat();
      }
      expect(snap.status).toBe("awaiting_choice");
      snap = engine.submitChoice(optId).snapshot;
      expect(snap.status).toBe("showing_feedback");
      snap = engine.continueAfterFeedback();
    }

    expect(snap.status).toBe("completed");
    const { report, updatedProgress } = engine.finalizeSession({}, 1_700_000_000_000);
    expect(report.endingRank).toBe("S");
    expect(report.accuracyPercent).toBe(100);
    expect(updatedProgress.length).toBeGreaterThanOrEqual(8);

    const hazardous = report.wordsEncountered.find((w) => w.wordId === "w_hazardous");
    const permafrost = report.wordsEncountered.find((w) => w.wordId === "w_permafrost");
    expect(hazardous?.derivedRating).toBe(4); // Easy: untouched + optimal
    expect(permafrost?.derivedRating).toBe(2); // Hard: stage-2 Chinese reveal
  });

  it("supports manual slash and mark-hard overrides", () => {
    const now = 1_700_000_000_000;
    const base = createInitialWordProgress("w_deplete", now);
    const slashed = applyManualOverride(base, "slashed", now);
    expect(slashed.status).toBe("mastered");
    expect(slashed.stability).toBe(180);

    const hard = applyManualOverride(slashed, "hard", now);
    expect(hard.status).toBe("learning");
    expect(hard.dueAt).toBe(now);

    const trapRating = deriveRatingFromSignal({
      wordId: "w_hazardous",
      maxHintStageUsed: 1,
      audioPlayed: true,
      choiceResults: ["trap"]
    });
    expect(trapRating).toBe(1);
    const rescheduled = scheduleNextReview(base, trapRating, now);
    expect(rescheduled.lapses).toBe(1);
    expect(rescheduled.status).toBe("learning");
  });
});

describe("vocabImporter", () => {
  it("parses CSV custom vocabulary records", () => {
    const csv = `lemma,pos,coreMeaningZh,ieltsSynonyms,englishCue,bandLevel,chapterId
resilient,adj.,有韧性的,tough|adaptable,Able to recover rapidly from hardship,7.0,ch01_nature_geography`;
    const imported = parseCustomVocabImport(csv);
    expect(imported).toHaveLength(1);
    expect(imported[0].lemma).toBe("resilient");
    expect(imported[0].ieltsSynonyms).toEqual(["tough", "adaptable"]);
    expect(imported[0].bandLevel).toBe(7.0);
  });
});

describe("quickGlossLookup", () => {
  it("normalizes English inflections and finds offline story annotations", () => {
    expect(generateLemmaCandidates("sputters")).toContain("sputter");
    expect(generateLemmaCandidates("trapped")).toContain("trap");
    expect(generateLemmaCandidates("thawing")).toContain("thaw");

    const aurora = lookupQuickGlossSync("aurora", BUILTIN_VOCAB);
    expect(aurora?.source).toBe("offline_dict");
    expect(aurora?.zh).toContain("极光");

    const sputters = lookupQuickGlossSync("sputters", BUILTIN_VOCAB);
    expect(sputters?.lemma).toBe("sputter");
    expect(sputters?.zh).toBeTruthy();

    const glacier = lookupQuickGlossSync("glaciers", BUILTIN_VOCAB);
    expect(glacier?.source).toBe("ielts_bank");
    expect(glacier?.lemma).toBe("glacier");
  });
});

describe("knowledgeGraph", () => {
  it("builds episode backlinks with real dialogue snippets and 1-hop constellation nodes", () => {
    const backlinks = buildWordBacklinkIndex(BUILTIN_EPISODES, BUILTIN_VOCAB_MAP);
    const depLinks = backlinks["w_deplete"] ?? [];
    expect(depLinks.length).toBeGreaterThanOrEqual(1);
    expect(depLinks[0].episodeId).toBe("ep_ch01_polar_survival");
    expect(depLinks[0].snippetEn.toLowerCase()).toContain("depleting");

    const center = BUILTIN_VOCAB_MAP["w_deplete"];
    const nodes = buildLocalConstellation({
      center,
      candidatePool: BUILTIN_VOCAB,
      backlinks: depLinks,
      progressMap: {},
      maxNodes: 8
    });
    expect(nodes.length).toBeGreaterThanOrEqual(4);
    expect(nodes.length).toBeLessThanOrEqual(8);
    expect(nodes.some((n) => n.kind === "synonym")).toBe(true);
    expect(nodes.some((n) => n.kind === "episode")).toBe(true);
  });

  it("enforces strict POS gate so adjectives never connect to unrelated nouns", () => {
    const abnormal = {
      id: "w_abnormal",
      lemma: "abnormal",
      phoneticUK: "/æbˈnɔːməl/",
      pos: "adj." as const,
      coreMeaningZh: "不正常的，反常的",
      englishCue: "Not normal or typical",
      ieltsSynonyms: [],
      collocations: [],
      bandLevel: 6.5 as const,
      chapterId: "ch01_nature_geography"
    };
    const pool = [
      abnormal,
      ...BUILTIN_VOCAB.filter((w) => w.chapterId === "ch01_nature_geography")
    ];

    // Without graphData: fallback peers MUST strictly match adj., never nouns like glacier/altitude
    const fallbackNodes = buildLocalConstellation({
      center: abnormal,
      candidatePool: pool,
      backlinks: [],
      progressMap: {},
      maxNodes: 6
    });
    expect(fallbackNodes.every((n) => !n.word || n.word.pos === "adj.")).toBe(true);

    // With graphData: synonyms, antonyms, and wordFamily populate cleanly
    const richNodes = buildLocalConstellation({
      center: abnormal,
      candidatePool: pool,
      backlinks: [],
      progressMap: {},
      graphData: {
        wordId: "w_abnormal",
        synonyms: ["unusual", "atypical", "irregular"],
        antonyms: ["normal", "typical"],
        wordFamily: ["abnormality"],
        collocations: ["abnormal weather"],
        dkSceneTitle: null,
        dkScenePeers: [],
        hydratedWords: []
      },
      maxNodes: 6
    });
    expect(richNodes.filter((n) => n.kind === "synonym")).toHaveLength(3);
    expect(richNodes.filter((n) => n.kind === "antonym")).toHaveLength(2);
    expect(richNodes.filter((n) => n.kind === "word_family")).toHaveLength(1);
  });
});
