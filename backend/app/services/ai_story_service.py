from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error, get_user_ai_lock
from app.models.entities import (
    AiUsageLog,
    Chapter,
    Episode,
    SceneAsset,
    User,
    UserWordProgress,
    VocabWord,
)
from app.schemas.contracts import GenerateEpisodeRequest
from app.services.auth_service import build_ai_quota
from app.validators.script_validator import validate_episode_script

GENRE_GUIDE = {
    "survival": "极地/荒岛极限求生，节奏紧凑、具象画面强、带有团队协作危机",
    "mystery": "高智商悬疑推理/密室解谜，线索环环相扣、充满反转张力",
    "scifi": "近未来科幻/赛博都市危机，科技细节克制而有电影感",
    "sitcom": "英伦留学/美剧轻喜剧，对话机智幽默、贴近校园与生活糗事",
    "business": "初创公司/商业博弈与公关危机，对话利落干脆",
}


def extract_json_payload(raw: str) -> dict[str, Any]:
    trimmed = raw.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
    candidate = m.group(1).strip() if m else trimmed
    first = candidate.find("{")
    last = candidate.rfind("}")
    if first != -1 and last > first:
        candidate = candidate[first : last + 1]
    return json.loads(candidate)


async def call_openai_compat_json(
    *,
    base_url: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.7,
    timeout_s: int = 60,
) -> tuple[dict[str, Any], int, int]:
    endpoint = base_url.rstrip("/")
    if not endpoint.endswith("/chat/completions"):
        endpoint = f"{endpoint}/chat/completions"

    body: dict[str, Any] = {
        "model": model.strip(),
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    if "dashscope.aliyuncs.com" in endpoint:
        body["enable_thinking"] = False

    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(
            endpoint,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key.strip()}",
            },
            json=body,
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"Upstream LLM HTTP {resp.status_code}: {resp.text[:200]}")

    payload = resp.json()
    content = payload.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not content:
        raise RuntimeError("Upstream LLM returned empty content.")
    usage = payload.get("usage") or {}
    return (
        extract_json_payload(content),
        int(usage.get("prompt_tokens") or 0),
        int(usage.get("completion_tokens") or 0),
    )


async def generate_ai_episode(
    db: AsyncSession, user: User, req: GenerateEpisodeRequest
) -> dict[str, Any]:
    settings = get_settings()
    use_byok = req.byok is not None and bool(req.byok.apiKey.strip())

    if use_byok and req.byok:
        base_url = req.byok.baseUrl
        api_key = req.byok.apiKey
        model = req.byok.model
        temperature = req.byok.temperature
    else:
        if not settings.llm_api_key.strip():
            raise api_error(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "SERVER_LLM_UNCONFIGURED",
                "服务器暂未配置默认大模型 API Key，请管理员配置环境变量或在设置中填写个人 API Key（BYOK）。",
            )
        base_url = settings.llm_base_url
        api_key = settings.llm_api_key
        model = settings.llm_model
        temperature = 0.7

    # Per-user anti-double-click lock
    lock = get_user_ai_lock(user.id)
    if lock.locked():
        raise api_error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "GENERATION_IN_PROGRESS",
            "你已有一个正在生成中的剧本，请等待几秒完成后再试。",
        )

    async with lock:
        # Check quota only when configured (>0) and not using BYOK
        if not use_byok:
            quota = await build_ai_quota(db, user)
            if quota.dailyLimit > 0 and quota.dailyUsed >= quota.dailyLimit:
                raise api_error(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    "AI_QUOTA_EXCEEDED",
                    f"今日 AI 编剧配额已用完（{quota.dailyUsed}/{quota.dailyLimit}）。",
                    {"dailyUsed": quota.dailyUsed, "dailyLimit": quota.dailyLimit},
                )
            if quota.monthlyLimit > 0 and quota.monthlyUsed >= quota.monthlyLimit:
                raise api_error(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    "AI_MONTHLY_QUOTA_EXCEEDED",
                    f"本月 AI 编剧配额已用完（{quota.monthlyUsed}/{quota.monthlyLimit}）。",
                )

        chapter = await db.get(Chapter, req.chapterId)
        if not chapter:
            raise api_error(status.HTTP_404_NOT_FOUND, "CHAPTER_NOT_FOUND", "指定章节不存在。")

        # Select words strictly within the same bookshelf (IELTS vs DK) so shelves stay cleanly isolated
        same_book_ch_ids = (
            await db.scalars(select(Chapter.id).where(Chapter.book_source == chapter.book_source))
        ).all()
        all_words = (
            await db.scalars(
                select(VocabWord).where(
                    VocabWord.chapter_id.in_(same_book_ch_ids),
                    or_(VocabWord.owner_user_id.is_(None), VocabWord.owner_user_id == user.id),
                )
            )
        ).all()
        chapter_words = [w for w in all_words if w.chapter_id == chapter.id]
        if len(chapter_words) < 4:
            chapter_words = list(all_words)

        prog_rows = (
            await db.scalars(
                select(UserWordProgress).where(UserWordProgress.user_id == user.id)
            )
        ).all()
        prog_map = {r.word_id: r for r in prog_rows}
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)

        due_words = [
            w
            for w in all_words
            if (p := prog_map.get(w.id)) is not None
            and p.status != "new"
            and (p.due_at <= now_ms or p.manual_override == "hard" or p.status == "learning")
        ][: req.maxReviewCount]
        due_ids = {w.id for w in due_words}

        unseen = [
            w
            for w in chapter_words
            if (w.id not in prog_map or prog_map[w.id].status == "new") and w.id not in due_ids
        ]
        fallback = [w for w in chapter_words if w not in unseen and w.id not in due_ids]
        new_words = (unseen + fallback)[: req.newWordCount]

        # Scene catalog for prompt grounding
        scenes = (await db.scalars(select(SceneAsset))).all()
        chapter_scenes = [s for s in scenes if s.chapter_id == chapter.id] or list(scenes)
        valid_scene_keys = {s.key for s in scenes}
        valid_word_ids = {w.id for w in new_words + due_words}

        usage_log = AiUsageLog(
            user_id=user.id,
            provider="byok" if use_byok else "server",
            model=model,
            used_byok=use_byok,
            status="pending",
        )
        db.add(usage_log)
        await db.commit()

        t0 = time.monotonic()
        try:
            sys_prompt = _build_system_prompt()
            usr_prompt = _build_user_prompt(chapter, req, new_words, due_words, chapter_scenes)
            candidate, tok_in, tok_out = await call_openai_compat_json(
                base_url=base_url,
                api_key=api_key,
                model=model,
                system_prompt=sys_prompt,
                user_prompt=usr_prompt,
                temperature=temperature,
                timeout_s=settings.llm_timeout_seconds,
            )
            candidate = _normalize_script(candidate, chapter.id, req.genre, new_words, due_words)
            val = validate_episode_script(candidate, valid_word_ids, valid_scene_keys)

            if not val.valid:
                repair_prompt = (
                    "修复以下 EpisodeScript JSON 校验错误并返回完整合法 JSON：\n"
                    + "\n".join(f"- {e}" for e in val.errors)
                    + "\n\n原 JSON：\n"
                    + json.dumps(candidate, ensure_ascii=False)
                )
                candidate, r_in, r_out = await call_openai_compat_json(
                    base_url=base_url,
                    api_key=api_key,
                    model=model,
                    system_prompt=sys_prompt,
                    user_prompt=repair_prompt,
                    temperature=0.3,
                    timeout_s=settings.llm_timeout_seconds,
                )
                tok_in += r_in
                tok_out += r_out
                candidate = _normalize_script(candidate, chapter.id, req.genre, new_words, due_words)
                val = validate_episode_script(candidate, valid_word_ids, valid_scene_keys)

            if not val.valid:
                raise RuntimeError("AI 生成剧本未通过结构校验：" + "；".join(val.errors))

            ep = Episode(
                id=candidate["id"],
                chapter_id=chapter.id,
                author_user_id=user.id,
                source="ai",
                visibility="private",
                genre=req.genre,
                title=candidate["title"],
                subtitle=candidate.get("subtitle", ""),
                estimated_minutes=int(candidate.get("estimatedMinutes", 3)),
                target_word_ids_json=candidate["targetWordIds"],
                review_word_ids_json=candidate["reviewWordIds"],
                script_json=candidate,
            )
            db.add(ep)
            usage_log.status = "succeeded"
            usage_log.episode_id = ep.id
            usage_log.prompt_tokens = tok_in
            usage_log.completion_tokens = tok_out
            usage_log.latency_ms = int((time.monotonic() - t0) * 1000)
            await db.commit()
            return candidate
        except Exception as exc:
            usage_log.status = "refunded"
            usage_log.error_message = str(exc)[:500]
            usage_log.latency_ms = int((time.monotonic() - t0) * 1000)
            await db.commit()
            raise api_error(
                status.HTTP_502_BAD_GATEWAY,
                "AI_GENERATION_FAILED",
                f"AI 编剧生成失败（已自动退还额度）：{exc}",
            )


def _normalize_script(
    raw: dict[str, Any],
    chapter_id: str,
    genre: str,
    new_words: list[VocabWord],
    due_words: list[VocabWord],
) -> dict[str, Any]:
    out = dict(raw)
    out["schemaVersion"] = "1.0"
    out["id"] = f"ai_{chapter_id}_{int(time.time() * 1000)}"
    out["chapterId"] = chapter_id
    out["source"] = "ai"
    out["genre"] = genre
    out["estimatedMinutes"] = int(out.get("estimatedMinutes") or 3)
    out["targetWordIds"] = [w.id for w in new_words]
    out["reviewWordIds"] = [w.id for w in due_words]
    return out


def _build_system_prompt() -> str:
    return (
        "You are an award-winning interactive micro-fiction narrative designer & IELTS lexical coach.\n"
        "Output STRICTLY a single valid JSON object matching EpisodeScript v1.0 (no markdown outside JSON).\n\n"
        "STRICT RULES:\n"
        "1. Every target/review word inside bilingualMixed & englishFull MUST use {{v:wordId|surfaceForm}} where surfaceForm is ONLY the word/inflection itself (e.g. {{v:w_deplete|depleting}}, {{v:w_press|press}}) — NEVER attach articles or determiners like 'The press' or 'One critic' inside {{v:...}}.\n"
        "2. Every ScriptText object MUST have three distinct fields:\n"
        '   - "bilingualMixed": MUST be 100% idiomatic CHINESE prose embedding ONLY the target English words via {{v:id|surface}} (e.g. "聚光灯扫过看台，{{v:w_press|press}}像抢薯条的海鸥一样蜂拥而至，一位{{v:w_critic|critic}}小声嘟囔。"). NEVER leave untranslated English sentences/clauses outside {{v:...}}!\n'
        '   - "englishFull": 100% natural English prose embedding {{v:id|surface}}.\n'
        '   - "zhTranslation": 100% pure Chinese translation (no {{v:...}} markup).\n'
        "3. Build a punchy 3-minute mobile episode with exactly 2 NarrationNodes (2 concise beats each, <=24 English words per beat), "
        "2 ChoiceNodes (3 short anti-spoiler options each; NEVER put Chinese meanings or XP hints in option labels; at least 1 option with outcome=\"optimal\"; keep feedback to 1 crisp sentence), "
        "and 1 EndingNode reachable from ALL paths (every nextNodeId MUST exist in nodes, no cycles).\n"
        "4. Pick sceneKey ONLY from the provided Scene Catalog keys. Every node key in `nodes` MUST equal `node.id`.\n\n"
        "EXACT JSON SCHEMA EXAMPLE:\n"
        "{\n"
        '  "schemaVersion": "1.0",\n'
        '  "id": "ai_ep_1",\n'
        '  "chapterId": "ch01",\n'
        '  "source": "ai",\n'
        '  "genre": "survival",\n'
        '  "title": "中文剧场标题",\n'
        '  "subtitle": "Short English Subtitle",\n'
        '  "estimatedMinutes": 3,\n'
        '  "targetWordIds": ["w_id1"],\n'
        '  "reviewWordIds": [],\n'
        '  "entryNodeId": "n1",\n'
        '  "nodes": {\n'
        '    "n1": {\n'
        '      "id": "n1",\n'
        '      "type": "narration",\n'
        '      "beats": [\n'
        '        {\n'
        '          "id": "b1",\n'
        '          "speaker": { "name": "旁白", "role": "narrator" },\n'
        '          "sceneKey": "<from Scene Catalog>",\n'
        '          "mood": "tense",\n'
        '          "text": {\n'
        '            "bilingualMixed": "中文叙事自然嵌入 {{v:w_id1|word}}。",\n'
        '            "englishFull": "English micro-fiction embedding {{v:w_id1|word}}.",\n'
        '            "zhTranslation": "完整中文参考翻译。"\n'
        "          }\n"
        "        }\n"
        "      ],\n"
        '      "nextNodeId": "c1"\n'
        "    },\n"
        '    "c1": {\n'
        '      "id": "c1",\n'
        '      "type": "choice",\n'
        '      "challengeKind": "synonym_puzzle",\n'
        '      "sceneKey": "<from Scene Catalog>",\n'
        '      "mood": "clue",\n'
        '      "synonymTargetCue": "short English paraphrase cue",\n'
        '      "prompt": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." },\n'
        '      "options": [\n'
        '        {\n'
        '          "id": "opt1",\n'
        '          "linkedWordId": "w_id1",\n'
        '          "label": { "bilingualMixed": "选择 {{v:w_id1|word}}", "englishFull": "Use {{v:w_id1|word}}", "zhTranslation": "使用该词回应" },\n'
        '          "outcome": "optimal",\n'
        '          "feedback": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." },\n'
        '          "nextNodeId": "e1"\n'
        "        }\n"
        "      ]\n"
        "    },\n"
        '    "e1": {\n'
        '      "id": "e1",\n'
        '      "type": "ending",\n'
        '      "endingTitle": "结局标题",\n'
        '      "endingRank": "S",\n'
        '      "sceneKey": "<from Scene Catalog>",\n'
        '      "mood": "relief",\n'
        '      "epilogue": { "bilingualMixed": "...", "englishFull": "...", "zhTranslation": "..." }\n'
        "    }\n"
        "  }\n"
        "}"
    )


def _build_user_prompt(
    chapter: Chapter,
    req: GenerateEpisodeRequest,
    new_words: list[VocabWord],
    due_words: list[VocabWord],
    scenes: list[SceneAsset],
) -> str:
    word_lines = "\n".join(
        f'- id="{w.id}" | lemma="{w.lemma}" ({w.pos}) | zh="{w.core_meaning_zh}" | synonyms={w.ielts_synonyms_json}'
        for w in [*new_words, *due_words]
    )
    scene_lines = "\n".join(f'- key="{s.key}": {s.prompt_summary}' for s in scenes)
    return (
        f"Chapter: {chapter.title_zh} ({chapter.title_en})\n"
        f"Genre: {req.genre} ({GENRE_GUIDE.get(req.genre, '')})\n"
        f"User custom hook: {req.userCustomHook or 'None'}\n\n"
        f"Words to embed with {{{{v:id|surface}}}}:\n{word_lines}\n\n"
        f"Scene Catalog:\n{scene_lines}\n\n"
        "Return ONLY valid EpisodeScript v1.0 JSON."
    )
