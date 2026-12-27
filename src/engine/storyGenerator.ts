import type { LlmConfig } from "../domain/settings";
import type { EpisodeScript } from "../domain/story";
import type { StoryGenre, VocabWord } from "../domain/vocab";
import type { ILlmProvider } from "../adapters/openaiCompatLlm";
import { validateEpisodeScript } from "./scriptValidator";

export interface StoryGenerationRequest {
  chapterId: string;
  chapterTitle: string;
  genre: StoryGenre;
  newWords: VocabWord[];
  reviewWords: VocabWord[];
  sceneCatalog: Array<{ key: string; description: string }>;
  userCustomHook?: string;
}

export interface IStoryGenerator {
  generateEpisode(
    req: StoryGenerationRequest,
    config: LlmConfig,
    signal?: AbortSignal
  ): Promise<EpisodeScript>;
}

const GENRE_GUIDE: Record<StoryGenre, string> = {
  survival: "极地/荒岛极限求生，节奏紧凑、具象画面强、带有团队协作危机",
  mystery: "高智商悬疑推理/密室解谜，线索环环相扣、充满反转张力",
  scifi: "近未来科幻/赛博都市危机，科技细节克制而有电影感",
  sitcom: "英伦留学/美剧轻喜剧，对话机智幽默、贴近校园与生活糗事",
  business: "初创公司/商业博弈与公关危机，对话利落干脆"
};

export class AiStoryGenerator implements IStoryGenerator {
  constructor(private readonly llm: ILlmProvider) {}

  async generateEpisode(
    req: StoryGenerationRequest,
    config: LlmConfig,
    signal?: AbortSignal
  ): Promise<EpisodeScript> {
    const allWords = [...req.newWords, ...req.reviewWords];
    const validWordIds = new Set(allWords.map((w) => w.id));
    const validSceneKeys = new Set(req.sceneCatalog.map((s) => s.key));

    const systemPrompt = buildSystemPrompt();
    const userPrompt = buildUserPrompt(req);

    let candidate = await this.llm.completeJson<EpisodeScript>({
      config,
      systemPrompt,
      userPrompt,
      signal
    });

    candidate = normalizeCandidate(candidate, req);
    let validation = validateEpisodeScript(candidate, { validWordIds, validSceneKeys });

    if (!validation.valid) {
      // Single deterministic repair round with explicit validator error list
      const repairPrompt = [
        "你刚才输出的 EpisodeScript JSON 存在以下结构或图校验错误，请修复并返回完整合法 JSON（不要输出 Markdown 围栏以外的任何说明文字）：",
        ...validation.errors.map((e, i) => `${i + 1}. ${e}`),
        "",
        "原始 JSON：",
        JSON.stringify(candidate)
      ].join("\n");

      candidate = await this.llm.completeJson<EpisodeScript>({
        config,
        systemPrompt,
        userPrompt: repairPrompt,
        signal
      });
      candidate = normalizeCandidate(candidate, req);
      validation = validateEpisodeScript(candidate, { validWordIds, validSceneKeys });
    }

    if (!validation.valid) {
      throw new Error(`AI 剧本校验失败：${validation.errors.join("；")}`);
    }

    return candidate;
  }
}

function normalizeCandidate(raw: EpisodeScript, req: StoryGenerationRequest): EpisodeScript {
  return {
    ...raw,
    schemaVersion: "1.0",
    id: raw.id || `ai_${req.chapterId}_${Date.now()}`,
    chapterId: req.chapterId,
    source: "ai",
    genre: req.genre,
    estimatedMinutes: raw.estimatedMinutes || 3,
    targetWordIds: req.newWords.map((w) => w.id),
    reviewWordIds: req.reviewWords.map((w) => w.id)
  };
}

function buildSystemPrompt(): string {
  return `You are an award-winning interactive micro-fiction narrative designer & IELTS lexical coach.
Output STRICTLY a single valid JSON object matching EpisodeScript v1.0 (no extra prose outside JSON).

CRITICAL RULES:
1. Every target/review IELTS word used inside ANY bilingualMixed or englishFull string MUST use the inline anchor syntax: {{v:wordId|surfaceForm}} (e.g. {{v:w_deplete|depleting}}). Never omit {{v:...}}.
2. Every text field must have BOTH:
   - "bilingualMixed": Natural Chinese narrative/dialogue smoothly embedding the {{v:wordId|surface}} English words.
   - "englishFull": Idiomatic, vivid full English micro-fiction embedding the exact same {{v:wordId|surface}} anchors.
   - "zhTranslation": Concise full Chinese reference translation.
3. Build a compact 3-minute episode with:
   - 2~3 NarrationNodes (each with 2~3 punchy mobile chat beats, <=35 words per English beat)
   - 2 ChoiceNodes (challengeKind: "synonym_puzzle" or "decision"), each with 3 options (1 "optimal", 1 "acceptable" or "trap", 1 "trap").
   - Anti-spoiler rule for ChoiceOption.label: show ONLY the target word/short action phrase (e.g. "使用 {{v:w_hazardous|hazardous}} 发出警告" / "Warn them it is {{v:w_hazardous|hazardous}}"), NEVER include Chinese definitions or XP numbers in option labels!
   - 1~2 EndingNodes reachable from ALL paths (no broken nextNodeId, no infinite loops).
4. Pick sceneKey ONLY from the provided Scene Catalog keys.`;
}

function buildUserPrompt(req: StoryGenerationRequest): string {
  const wordLines = [...req.newWords, ...req.reviewWords]
    .map(
      (w) =>
        `- id="${w.id}" | lemma="${w.lemma}" (${w.pos}) | zh="${w.coreMeaningZh}" | IELTS synonyms=[${w.ieltsSynonyms.join(", ")}]`
    )
    .join("\n");

  const sceneLines = req.sceneCatalog
    .map((s) => `- key="${s.key}": ${s.description}`)
    .join("\n");

  return `Create an interactive IELTS RPG EpisodeScript JSON:
- Chapter: ${req.chapterTitle} (${req.chapterId})
- Genre style: ${req.genre} (${GENRE_GUIDE[req.genre]})
- Custom user hook: ${req.userCustomHook?.trim() || "None (surprise the learner with a vivid cinematic opening)"}

Target & Review Words (use ALL of them naturally with {{v:id|surface}}):
${wordLines}

Available Scene Catalog (choose sceneKey ONLY from this list):
${sceneLines}

Return ONLY the EpisodeScript JSON object matching this exact schema:
{
  "schemaVersion": "1.0",
  "id": "ai_ep_unique",
  "chapterId": "${req.chapterId}",
  "source": "ai",
  "genre": "${req.genre}",
  "title": "中文剧场标题",
  "subtitle": "Short English subtitle",
  "estimatedMinutes": 3,
  "targetWordIds": [...],
  "reviewWordIds": [...],
  "entryNodeId": "n1",
  "nodes": {
    "n1": {
      "id": "n1",
      "type": "narration",
      "beats": [
        {
          "id": "b1",
          "speaker": { "name": "旁白", "role": "narrator" },
          "sceneKey": "<from Scene Catalog>",
          "mood": "tense",
          "text": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." }
        }
      ],
      "nextNodeId": "c1"
    },
    "c1": {
      "id": "c1",
      "type": "choice",
      "challengeKind": "synonym_puzzle",
      "sceneKey": "<from Scene Catalog>",
      "mood": "clue",
      "synonymTargetCue": "short English paraphrase cue",
      "prompt": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." },
      "options": [
        {
          "id": "opt1",
          "linkedWordId": "<wordId>",
          "label": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." },
          "outcome": "optimal",
          "feedback": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." },
          "nextNodeId": "e1"
        }
      ]
    },
    "e1": {
      "id": "e1",
      "type": "ending",
      "endingTitle": "结局标题",
      "endingRank": "S",
      "sceneKey": "<from Scene Catalog>",
      "mood": "relief",
      "epilogue": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." }
    }
  }
}`;
}
