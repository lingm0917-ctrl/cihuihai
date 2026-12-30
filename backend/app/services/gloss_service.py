from __future__ import annotations

import re
import time
from urllib.parse import quote

import httpx
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Chapter, GlossCache, VocabWord, utcnow
from app.schemas.contracts import GlossResponse
from app.services.word_visual_service import asset_to_out, get_cached_visual

STRICT_GLOSS_WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'-]{0,40}$")
NEGATIVE_CACHE_TTL_SECONDS = 300.0
MAX_NEGATIVE_CACHE_KEYS = 5_000
MAX_GLOSS_CACHE_ROWS = 50_000

_not_found_cache: dict[str, float] = {}


def _is_negatively_cached(query: str) -> bool:
    now = time.monotonic()
    exp = _not_found_cache.get(query)
    if exp is None:
        return False
    if now >= exp:
        _not_found_cache.pop(query, None)
        return False
    return True


def _mark_negatively_cached(query: str) -> None:
    now = time.monotonic()
    if len(_not_found_cache) >= MAX_NEGATIVE_CACHE_KEYS:
        expired = [k for k, exp in _not_found_cache.items() if exp <= now]
        for k in expired:
            _not_found_cache.pop(k, None)
        if len(_not_found_cache) >= MAX_NEGATIVE_CACHE_KEYS:
            oldest = sorted(_not_found_cache.items(), key=lambda kv: kv[1])
            for k, _ in oldest[: max(1, MAX_NEGATIVE_CACHE_KEYS // 10)]:
                _not_found_cache.pop(k, None)
    _not_found_cache[query] = now + NEGATIVE_CACHE_TTL_SECONDS


def lemma_candidates(raw_surface: str) -> list[str]:
    cleaned = re.sub(r"[’']", "'", raw_surface or "")
    cleaned = re.sub(r"^[^a-zA-Z]+|[^a-zA-Z]+$", "", cleaned)
    cleaned = re.sub(r"'(s|re|ll|ve|d|m|t)$", "", cleaned, flags=re.IGNORECASE).lower()
    if not cleaned or not STRICT_GLOSS_WORD_RE.match(cleaned):
        return []
    out: list[str] = [cleaned]
    if cleaned.endswith("ies") and len(cleaned) > 4:
        out.append(cleaned[:-3] + "y")
    if cleaned.endswith("es") and len(cleaned) > 3:
        out.extend([cleaned[:-2], cleaned[:-1]])
    if cleaned.endswith("s") and len(cleaned) > 2 and not cleaned.endswith("ss"):
        out.append(cleaned[:-1])
    if cleaned.endswith("ied") and len(cleaned) > 4:
        out.append(cleaned[:-3] + "y")
    if cleaned.endswith("ed") and len(cleaned) > 3:
        base = cleaned[:-2]
        out.extend([base, cleaned[:-1]])
        if len(base) >= 3 and base[-1] == base[-2]:
            out.append(base[:-1])
    if cleaned.endswith("ing") and len(cleaned) > 4:
        base = cleaned[:-3]
        out.extend([base, base + "e"])
        if len(base) >= 3 and base[-1] == base[-2]:
            out.append(base[:-1])
    return list(dict.fromkeys([c for c in out if STRICT_GLOSS_WORD_RE.match(c)]))


async def _upsert_gloss_cache(
    db: AsyncSession,
    *,
    lemma: str,
    pos: str,
    en_def: str,
    phonetic: str | None,
) -> None:
    total = int((await db.scalar(select(func.count(GlossCache.lemma)))) or 0)
    if total >= MAX_GLOSS_CACHE_ROWS:
        oldest_lemmas = (
            await db.scalars(
                select(GlossCache.lemma)
                .order_by(GlossCache.updated_at.asc())
                .limit(max(1, total - MAX_GLOSS_CACHE_ROWS + 500))
            )
        ).all()
        if oldest_lemmas:
            await db.execute(delete(GlossCache).where(GlossCache.lemma.in_(list(oldest_lemmas))))

    stmt = (
        sqlite_insert(GlossCache)
        .values(
            lemma=lemma,
            pos=pos,
            zh=None,
            en=en_def,
            phonetic=phonetic,
            source="online_dict",
            updated_at=utcnow(),
        )
        .on_conflict_do_nothing(index_elements=["lemma"])
    )
    await db.execute(stmt)
    await db.commit()


async def lookup_gloss(db: AsyncSession, surface: str) -> GlossResponse:
    cands = lemma_candidates(surface)
    if not cands:
        return GlossResponse(
            surface=surface[:80], lemma=(surface or "").strip().lower()[:41], pos="", source="not_found"
        )

    # 1. Match official vocabulary bank (IELTS 22 + DK 10,000) and attach cached DK/Wanx visual
    word_rows = (
        await db.scalars(
            select(VocabWord).where(
                VocabWord.owner_user_id.is_(None), VocabWord.lemma.in_(cands)
            )
        )
    ).all()
    if word_rows:
        ch_ids = list({r.chapter_id for r in word_rows})
        chapters = (await db.scalars(select(Chapter).where(Chapter.id.in_(ch_ids)))).all()
        book_by_ch = {c.id: c.book_source for c in chapters}
        # Prefer IELTS entry when present, otherwise DK 10,000 visual bank
        word_rows_sorted = sorted(
            word_rows,
            key=lambda r: (0 if book_by_ch.get(r.chapter_id, "ielts_22") == "ielts_22" else 1),
        )
        w = word_rows_sorted[0]
        book_src = book_by_ch.get(w.chapter_id, "ielts_22")
        asset = await get_cached_visual(db, w.id)
        vis_out = asset_to_out(w.id, asset) if asset is not None else None
        if vis_out is not None and vis_out.status != "ready":
            vis_out = None
        return GlossResponse(
            surface=surface,
            lemma=w.lemma,
            pos=w.pos,
            zh=w.core_meaning_zh,
            en=w.english_cue,
            phonetic=w.phonetic_uk,
            source="dk_bank" if book_src == "dk_10000" else "ielts_bank",
            ieltsSynonyms=list(w.ielts_synonyms_json or []),
            visual=vis_out,
        )

    # 2. Match shared gloss_cache table
    cache_rows = (
        await db.scalars(select(GlossCache).where(GlossCache.lemma.in_(cands)))
    ).all()
    if cache_rows:
        c = cache_rows[0]
        return GlossResponse(
            surface=surface,
            lemma=c.lemma,
            pos=c.pos,
            zh=c.zh,
            en=c.en,
            phonetic=c.phonetic,
            source=c.source,
        )

    # 3. Online Free Dictionary API fallback + conflict-safe persist to gloss_cache
    query = cands[0]
    if not STRICT_GLOSS_WORD_RE.match(query) or _is_negatively_cached(query):
        return GlossResponse(surface=surface, lemma=query, pos="", source="not_found")

    # Release SQLite read transaction BEFORE slow external HTTP call
    await db.rollback()

    try:
        safe_query = quote(query, safe="")
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                f"https://api.dictionaryapi.dev/api/v2/entries/en/{safe_query}"
            )
        if resp.status_code == 200:
            data = resp.json()
            first = data[0] if isinstance(data, list) and data else {}
            meanings = first.get("meanings") or []
            m0 = meanings[0] if meanings else {}
            defs = m0.get("definitions") or []
            en_def = defs[0].get("definition") if defs else None
            pos = f"{m0['partOfSpeech'][:4]}." if m0.get("partOfSpeech") else ""
            phonetic = first.get("phonetic")
            if not phonetic:
                for p in first.get("phonetics") or []:
                    if p.get("text"):
                        phonetic = p["text"]
                        break
            if en_def:
                lemma = (first.get("word") or query).strip().lower()[:96]
                await _upsert_gloss_cache(
                    db,
                    lemma=lemma,
                    pos=pos[:24],
                    en_def=en_def,
                    phonetic=phonetic[:96] if phonetic else None,
                )
                return GlossResponse(
                    surface=surface,
                    lemma=lemma,
                    pos=pos,
                    en=en_def,
                    phonetic=phonetic,
                    source="online_dict",
                )
    except Exception:
        pass

    _mark_negatively_cached(query)
    return GlossResponse(surface=surface, lemma=query, pos="", source="not_found")
