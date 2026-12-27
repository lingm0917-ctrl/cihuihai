from __future__ import annotations

import re
from typing import Any

from fastapi import status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error
from app.models.entities import Chapter, User, VocabWord
from app.services.ai_story_service import call_openai_compat_json
from app.services.gloss_service import lemma_candidates, lookup_gloss

ALLOWED_WORD_RE = re.compile(r"^[A-Za-z][A-Za-z\s'-]{0,62}[A-Za-z]$")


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

    # 1. Check if already in official book bank or this user's personal words
    existing = (
        await db.scalars(
            select(VocabWord).where(
                VocabWord.lemma.in_(cands),
                or_(VocabWord.owner_user_id.is_(None), VocabWord.owner_user_id == user.id),
            )
        )
    ).first()
    if existing is not None:
        return existing, False, "existing_db"

    chapters = (await db.scalars(select(Chapter).order_by(Chapter.order_num.asc()))).all()
    all_chapter_ids = [c.id for c in chapters]
    ielts_chapter_ids = [c.id for c in chapters if c.book_source == "ielts_22"] or all_chapter_ids
    default_ch = (
        preferred_chapter_id
        if preferred_chapter_id and preferred_chapter_id in all_chapter_ids
        else (ielts_chapter_ids[0] if ielts_chapter_ids else "ch01_nature_geography")
    )

    # 2. Enrich via Bailian qwen-plus (with online dict fallback if unavailable)
    enriched: dict[str, Any] | None = None
    source = "ai_lexicographer"
    try:
        enriched = await generate_word_card_via_llm(cleaned, ielts_chapter_ids)
    except Exception:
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

    # Re-check canonical lemma in DB to avoid duplicate entries
    dup = (
        await db.scalars(
            select(VocabWord).where(
                VocabWord.lemma == lemma,
                or_(VocabWord.owner_user_id.is_(None), VocabWord.owner_user_id == user.id),
            )
        )
    ).first()
    if dup is not None:
        return dup, False, "existing_db"

    suggested_ch = str(enriched.get("suggestedChapterId") or "").strip()
    chapter_id = (
        preferred_chapter_id
        if preferred_chapter_id and preferred_chapter_id in all_chapter_ids
        else (suggested_ch if suggested_ch in ielts_chapter_ids else default_ch)
    )

    slug = re.sub(r"[^a-z0-9]+", "_", lemma).strip("_")[:48] or "word"
    wid = f"w_u_{user.id[:8]}_{slug}"
    existing_id = await db.get(VocabWord, wid)
    if existing_id is not None:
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
        owner_user_id=user.id,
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
    await db.commit()
    await db.refresh(word)
    return word, True, source
