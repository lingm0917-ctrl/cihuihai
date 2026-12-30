from __future__ import annotations

from datetime import datetime, timezone
import logging
import re
import time
from typing import Any

from fastapi import status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error
from app.models.entities import AiUsageLog, Chapter, User, VocabWord
from app.services.ai_story_service import call_openai_compat_json
from app.services.gloss_service import lemma_candidates, lookup_gloss

logger = logging.getLogger(__name__)

ALLOWED_WORD_RE = re.compile(r"^[A-Za-z][A-Za-z\s'-]{0,62}[A-Za-z]$")
MAX_CUSTOM_WORDS_PER_USER = 500


def build_user_word_id(user_id: str, lemma: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", lemma.strip().lower()).strip("_")[:48] or "word"
    return f"w_u_{user_id}_{slug}"


def _clean_word_input(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", raw.strip())
    cleaned = cleaned.replace("’", "'")
    if len(cleaned) < 2 or not ALLOWED_WORD_RE.match(cleaned):
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_ENGLISH_WORD",
            "请输入合法的英文单词或短语（仅限英文字母、空格或连字符）。",
        )
    return cleaned


async def generate_word_card_via_llm(
    raw_word: str, chapter_ids: list[str]
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.llm_api_key.strip():
        raise RuntimeError("Server LLM API key not configured.")

    sys_prompt = (
        "You are an expert IELTS lexicographer.\n"
        "Given an English word or phrase, return STRICTLY a single JSON object:\n"
        "{\n"
        '  "lemma": "canonical lowercase dictionary form",\n'
        '  "phoneticUK": "/.../",\n'
        '  "phoneticUS": "/.../",\n'
        '  "pos": "n. | v. | adj. | adv. | phr.",\n'
        '  "coreMeaningZh": "concise accurate Chinese meaning (<=28 chars)",\n'
        '  "englishCue": "vivid 10-20 word English clue without giving away the word itself",\n'
        '  "etymologyHint": "1 short Chinese memory hook or root breakdown (<=36 chars)",\n'
        '  "ieltsSynonyms": ["syn1", "syn2", "syn3"],\n'
        '  "collocations": ["collocation 1", "collocation 2"],\n'
        '  "bandLevel": 6.5,\n'
        '  "suggestedChapterId": "<choose closest chapterId from provided list>"\n'
        "}\n"
    )
    user_prompt = (
        f"Word to analyze for IELTS learning: {raw_word}\n"
        f"Available chapterIds: {', '.join(chapter_ids)}\n"
        "Return ONLY valid JSON."
    )
    data, _, _ = await call_openai_compat_json(
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key,
        model=settings.llm_model,
        system_prompt=sys_prompt,
        user_prompt=user_prompt,
        temperature=0.25,
        timeout_s=30,
    )
    return data


async def lookup_and_persist_word(
    db: AsyncSession,
    user: User,
    raw_word: str,
    preferred_chapter_id: str | None = None,
) -> tuple[VocabWord, bool, str]:
    cleaned = _clean_word_input(raw_word)
    cands = lemma_candidates(cleaned) or [cleaned.lower()]
    if cleaned.lower() not in cands:
        cands.insert(0, cleaned.lower())

    user_id = user.id
    user_role = user.role

    # 1. Check if already in official book bank or this user's personal words (free, no quota)
    existing = (
        await db.scalars(
            select(VocabWord).where(
                VocabWord.lemma.in_(cands),
                or_(VocabWord.owner_user_id.is_(None), VocabWord.owner_user_id == user_id),
            )
        )
    ).first()
    if existing is not None:
        return existing, False, "existing_db"

    # 2. Validate per-user custom word cap (500)
    custom_count = await db.scalar(
        select(func.count(VocabWord.id)).where(VocabWord.owner_user_id == user_id)
    )
    if int(custom_count or 0) >= MAX_CUSTOM_WORDS_PER_USER:
        raise api_error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "CUSTOM_WORD_LIMIT_EXCEEDED",
            f"个人自定义词库已达上限（{MAX_CUSTOM_WORDS_PER_USER} 词）。",
        )

    # 3. Validate daily lookup quota (20/day, admin exempt) & global daily AI budget
    settings = get_settings()
    now = datetime.now(timezone.utc)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    if settings.global_daily_ai_calls > 0:
        global_used = await db.scalar(
            select(func.count(AiUsageLog.id)).where(
                AiUsageLog.action.in_(["episode", "lookup"]),
                AiUsageLog.used_byok.is_(False),
                AiUsageLog.status.in_(["pending", "succeeded", "failed"]),
                AiUsageLog.created_at >= day_start,
            )
        )
        if int(global_used or 0) >= settings.global_daily_ai_calls:
            raise api_error(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "GLOBAL_BUDGET_EXCEEDED",
                "今日全站 AI 调用额度已达上限，请明日再试。",
            )

    if user_role != "admin" and settings.default_daily_lookup_limit > 0:
        daily_lookup_used = await db.scalar(
            select(func.count(AiUsageLog.id)).where(
                AiUsageLog.user_id == user_id,
                AiUsageLog.action == "lookup",
                AiUsageLog.status.in_(["pending", "succeeded"]),
                AiUsageLog.created_at >= day_start,
            )
        )
        if int(daily_lookup_used or 0) >= settings.default_daily_lookup_limit:
            raise api_error(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "LOOKUP_QUOTA_EXCEEDED",
                f"今日查词入库次数已用完（{int(daily_lookup_used or 0)}/{settings.default_daily_lookup_limit}），明日重置。",
            )

    chapters = (await db.scalars(select(Chapter).order_by(Chapter.order_num.asc()))).all()
    all_chapter_ids = [c.id for c in chapters]
    ielts_chapter_ids = [c.id for c in chapters if c.book_source == "ielts_22"] or all_chapter_ids
    if preferred_chapter_id and preferred_chapter_id not in all_chapter_ids:
        raise api_error(status.HTTP_400_BAD_REQUEST, "INVALID_CHAPTER_ID", "指定章节不存在。")
    default_ch = (
        preferred_chapter_id
        if preferred_chapter_id and preferred_chapter_id in all_chapter_ids
        else (ielts_chapter_ids[0] if ielts_chapter_ids else "ch01_nature_geography")
    )

    # 4. Reserve quota & release SQLite transaction BEFORE external slow HTTP
    usage_log = AiUsageLog(
        user_id=user_id,
        action="lookup",
        provider="server",
        model=settings.llm_model,
        used_byok=False,
        status="pending",
    )
    db.add(usage_log)
    await db.commit()
    usage_log_id = usage_log.id

    t0 = time.monotonic()
    enriched: dict[str, Any] | None = None
    source = "ai_lexicographer"
    try:
        enriched = await generate_word_card_via_llm(cleaned, ielts_chapter_ids)
    except Exception:
        logger.info("LLM lexicographer unavailable for '%s', falling back to gloss", cleaned)
        gloss = await lookup_gloss(db, cleaned)
        source = gloss.source
        enriched = {
            "lemma": gloss.lemma or cleaned.lower(),
            "phoneticUK": gloss.phonetic or "",
            "phoneticUS": gloss.phonetic or "",
            "pos": gloss.pos or "n.",
            "coreMeaningZh": gloss.zh or gloss.en or f"自选生词：{cleaned}",
            "englishCue": gloss.en or f"Recall the meaning of '{cleaned}' in context.",
            "etymologyHint": None,
            "ieltsSynonyms": gloss.ieltsSynonyms or [],
            "collocations": [],
            "bandLevel": 6.5,
            "suggestedChapterId": default_ch,
        }

    lemma = str(enriched.get("lemma") or cleaned).strip().lower()
    if not lemma:
        lemma = cleaned.lower()

    # Re-check canonical lemma in DB to avoid duplicate entries (strictly scoped to official + owner)
    dup = (
        await db.scalars(
            select(VocabWord).where(
                VocabWord.lemma == lemma,
                or_(VocabWord.owner_user_id.is_(None), VocabWord.owner_user_id == user_id),
            )
        )
    ).first()
    if dup is not None:
        log_row = await db.get(AiUsageLog, usage_log_id)
        if log_row is not None:
            log_row.status = "succeeded"
            log_row.provider = source
            log_row.latency_ms = int((time.monotonic() - t0) * 1000)
            await db.commit()
        return dup, False, "existing_db"

    suggested_ch = str(enriched.get("suggestedChapterId") or "").strip()
    chapter_id = (
        preferred_chapter_id
        if preferred_chapter_id and preferred_chapter_id in all_chapter_ids
        else (suggested_ch if suggested_ch in ielts_chapter_ids else default_ch)
    )

    wid = build_user_word_id(user_id, lemma)
    existing_id = await db.get(VocabWord, wid)
    if existing_id is not None and (
        existing_id.owner_user_id is None or existing_id.owner_user_id == user_id
    ):
        log_row = await db.get(AiUsageLog, usage_log_id)
        if log_row is not None:
            log_row.status = "succeeded"
            log_row.provider = source
            log_row.latency_ms = int((time.monotonic() - t0) * 1000)
            await db.commit()
        return existing_id, False, "existing_db"

    try:
        band = float(enriched.get("bandLevel") or 6.5)
        band = max(5.0, min(9.0, round(band * 2) / 2))
    except (TypeError, ValueError):
        band = 6.5

    syns = [str(s).strip() for s in (enriched.get("ieltsSynonyms") or []) if str(s).strip()][:5]
    colls = [str(s).strip() for s in (enriched.get("collocations") or []) if str(s).strip()][:4]

    word = VocabWord(
        id=wid,
        chapter_id=chapter_id,
        owner_user_id=user_id,
        lemma=lemma,
        phonetic_uk=str(enriched.get("phoneticUK") or "").strip()[:90],
        phonetic_us=str(enriched.get("phoneticUS") or "").strip()[:90] or None,
        pos=str(enriched.get("pos") or "n.").strip()[:16],
        core_meaning_zh=str(enriched.get("coreMeaningZh") or lemma).strip()[:250],
        english_cue=str(enriched.get("englishCue") or f"Recall '{lemma}' in context.").strip(),
        etymology_hint=str(enriched.get("etymologyHint") or "").strip()[:240] or None,
        ielts_synonyms_json=syns,
        collocations_json=colls,
        band_level=band,
    )
    db.add(word)
    log_row = await db.get(AiUsageLog, usage_log_id)
    if log_row is not None:
        log_row.status = "succeeded"
        log_row.provider = source
        log_row.latency_ms = int((time.monotonic() - t0) * 1000)
    await db.commit()
    await db.refresh(word)
    return word, True, source
