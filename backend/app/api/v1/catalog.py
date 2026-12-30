from __future__ import annotations

import asyncio
import hashlib
import re
from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import case, func, literal_column, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    SlidingWindowLimiter,
    api_error,
    client_ip,
    get_current_user,
    get_optional_user,
    get_visible_word,
)
from app.models.entities import Chapter, Episode, SceneAsset, User, VocabWord, WordVisualAsset
from app.schemas.contracts import (
    CatalogBootstrapResponse,
    ChapterOut,
    CustomVocabImportRequest,
    GlossResponse,
    SceneAssetOut,
    VocabWordOut,
    WordGraphResponse,
)
from app.services.gloss_service import lookup_gloss
from app.services.word_lookup_service import MAX_CUSTOM_WORDS_PER_USER, build_user_word_id

router = APIRouter(tags=["catalog"])
gloss_rate_limiter = SlidingWindowLimiter(max_hits=30, window_seconds=60)

# Read-only in-memory reverse relation index for /words/{id}/graph (replaces JSON ILIKE full-table scan)
# Maps referenced_lemma_lower -> list[(source_word_id, source_lemma, source_pos, rel_kind)]
_REVERSE_GRAPH_LOCK = asyncio.Lock()
_REVERSE_GRAPH_CACHE: tuple[int, dict[str, list[tuple[str, str, str, str]]]] | None = None


def invalidate_reverse_graph_index() -> None:
    global _REVERSE_GRAPH_CACHE
    _REVERSE_GRAPH_CACHE = None


async def _get_reverse_graph_index(
    db: AsyncSession,
) -> dict[str, list[tuple[str, str, str, str]]]:
    global _REVERSE_GRAPH_CACHE
    official_count = int(
        (
            await db.scalar(
                select(func.count(VocabWord.id)).where(VocabWord.owner_user_id.is_(None))
            )
        )
        or 0
    )
    cached = _REVERSE_GRAPH_CACHE
    if cached is not None and cached[0] == official_count:
        return cached[1]

    async with _REVERSE_GRAPH_LOCK:
        cached = _REVERSE_GRAPH_CACHE
        if cached is not None and cached[0] == official_count:
            return cached[1]

        rows = (
            await db.execute(
                select(
                    VocabWord.id,
                    VocabWord.lemma,
                    VocabWord.pos,
                    VocabWord.ielts_synonyms_json,
                    VocabWord.relations_json,
                ).where(VocabWord.owner_user_id.is_(None))
            )
        ).all()

        index: dict[str, list[tuple[str, str, str, str]]] = {}
        for wid, lemma, pos, syns_raw, rels_raw in rows:
            for s in syns_raw or []:
                key = str(s).strip().lower()
                if key:
                    index.setdefault(key, []).append((wid, lemma, pos, "syn"))
            ants, fams = _parse_relations(rels_raw)
            for a in ants:
                key = a.lower()
                if key:
                    index.setdefault(key, []).append((wid, lemma, pos, "ant"))
            for f in fams:
                key = f.lower()
                if key:
                    index.setdefault(key, []).append((wid, lemma, pos, "fam"))

        _REVERSE_GRAPH_CACHE = (official_count, index)
        return index


_ZH_STOP = set("的地得了与和或使被把在对为之一个种性化有关")


def _zh_overlap(a: str, b: str) -> int:
    ca = {ch for ch in (a or "") if "\u4e00" <= ch <= "\u9fff" and ch not in _ZH_STOP}
    if not ca:
        return 0
    return sum(1 for ch in set(b or "") if ch in ca)


def _en_stem_overlap(a: str, b: str) -> int:
    ta = {t[:5] for t in re.findall(r"[a-z]{4,}", (a or "").lower())}
    tb = {t[:5] for t in re.findall(r"[a-z]{4,}", (b or "").lower())}
    return len(ta & tb)


def _parse_relations(raw) -> tuple[list[str], list[str]]:
    if not isinstance(raw, dict):
        return [], []
    ants = [str(x).strip() for x in (raw.get("antonyms") or []) if str(x).strip()]
    fams = [str(x).strip() for x in (raw.get("wordFamily") or []) if str(x).strip()]
    return ants, fams


def _word_to_out(w: VocabWord) -> VocabWordOut:
    antonyms, word_family = _parse_relations(w.relations_json)
    return VocabWordOut(
        id=w.id,
        lemma=w.lemma,
        phoneticUK=w.phonetic_uk,
        phoneticUS=w.phonetic_us,
        pos=w.pos,
        coreMeaningZh=w.core_meaning_zh,
        englishCue=w.english_cue,
        etymologyHint=w.etymology_hint,
        ieltsSynonyms=list(w.ielts_synonyms_json or []),
        antonyms=antonyms,
        wordFamily=word_family,
        collocations=list(w.collocations_json or []),
        bandLevel=w.band_level,
        chapterId=w.chapter_id,
        isCustom=w.owner_user_id is not None,
    )


@router.get("/catalog/bootstrap", response_model=CatalogBootstrapResponse)
async def catalog_bootstrap(
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    chapters = (await db.scalars(select(Chapter).order_by(Chapter.order_num.asc()))).all()
    scenes = (await db.scalars(select(SceneAsset))).all()

    count_stmt = (
        select(VocabWord.chapter_id, func.count(VocabWord.id))
        .where(
            or_(
                VocabWord.owner_user_id.is_(None),
                VocabWord.owner_user_id == user.id if user else False,
            )
        )
        .group_by(VocabWord.chapter_id)
    )
    word_counts = dict((await db.execute(count_stmt)).all())

    sig_src = "|".join(
        [f"{c.id}:{c.book_source}:{word_counts.get(c.id, 0)}" for c in chapters]
        + [f"{s.key}:{s.media_url}" for s in scenes]
    )
    version_hash = hashlib.sha1(sig_src.encode("utf-8")).hexdigest()[:12]

    return CatalogBootstrapResponse(
        catalogVersion=version_hash,
        registrationMode=settings.registration_mode,
        chapters=[
            ChapterOut(
                id=c.id,
                order=c.order_num,
                bookSource=c.book_source if c.book_source in ("ielts_22", "dk_10000") else "ielts_22",
                titleZh=c.title_zh,
                titleEn=c.title_en,
                subtitleGenre=c.subtitle_genre,
                coverSceneKey=c.cover_scene_key,
                recommendedGenres=list(c.recommended_genres_json or []),
                themeAccent=c.theme_accent,
                wordCount=int(word_counts.get(c.id, 0)),
                playable=c.playable,
            )
            for c in chapters
        ],
        scenes=[
            SceneAssetOut(
                key=s.key,
                chapterId=s.chapter_id,
                url=s.media_url,
                promptSummary=s.prompt_summary,
                moodAffinity=s.mood_affinity,
                fallbackGradient=s.fallback_gradient,
            )
            for s in scenes
        ],
    )


@router.get("/chapters/{chapter_id}/words", response_model=list[VocabWordOut])
async def list_chapter_words(
    chapter_id: str,
    limit: int = Query(default=500, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(VocabWord)
        .where(
            VocabWord.chapter_id == chapter_id,
            or_(
                VocabWord.owner_user_id.is_(None),
                VocabWord.owner_user_id == user.id if user else False,
            ),
        )
        .order_by(VocabWord.id.asc())
        .offset(offset)
        .limit(limit)
    )
    rows = (await db.scalars(stmt)).all()
    return [_word_to_out(w) for w in rows]


@router.get("/words", response_model=list[VocabWordOut])
async def search_all_words(
    q: str | None = None,
    book: str | None = None,
    chapterId: str | None = None,
    ids: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(VocabWord).where(
        or_(
            VocabWord.owner_user_id.is_(None),
            VocabWord.owner_user_id == user.id if user else False,
        )
    )
    if book and book.strip() in ("ielts_22", "dk_10000"):
        stmt = stmt.join(Chapter, VocabWord.chapter_id == Chapter.id).where(
            Chapter.book_source == book.strip()
        )
    if ids and ids.strip():
        id_list = [x.strip() for x in ids.split(",") if x.strip()][:100]
        if id_list:
            stmt = stmt.where(VocabWord.id.in_(id_list))
    if chapterId:
        stmt = stmt.where(VocabWord.chapter_id == chapterId)
    if q and q.strip():
        q_clean = q.strip()
        like = f"%{q_clean}%"
        stmt = stmt.where(
            or_(VocabWord.lemma.ilike(like), VocabWord.core_meaning_zh.ilike(like))
        )
        rank = case(
            (func.lower(VocabWord.lemma) == q_clean.lower(), 0),
            (VocabWord.lemma.ilike(f"{q_clean}%"), 1),
            else_=2,
        )
        stmt = stmt.order_by(rank.asc(), VocabWord.lemma.asc(), VocabWord.id.asc())
    else:
        stmt = stmt.order_by(VocabWord.chapter_id.asc(), VocabWord.lemma.asc(), VocabWord.id.asc())
    rows = (await db.scalars(stmt.offset(offset).limit(limit))).all()
    return [_word_to_out(w) for w in rows]


@router.get("/words/{word_id}/graph", response_model=WordGraphResponse)
async def get_word_graph(
    word_id: str,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    word = await get_visible_word(db, word_id, user)

    synonyms = [str(x).strip() for x in (word.ielts_synonyms_json or []) if str(x).strip()]
    antonyms, word_family = _parse_relations(word.relations_json)
    collocations = [str(x).strip() for x in (word.collocations_json or []) if str(x).strip()]

    # O(1) bidirectional reverse lookup from in-memory official index (zero LLM cost, zero table scan)
    if not synonyms and not antonyms and not word_family:
        lemma_low = word.lemma.strip().lower()
        rev_index = await _get_reverse_graph_index(db)
        for src_id, src_lemma, src_pos, rel_kind in rev_index.get(lemma_low, ()):
            if src_id == word.id:
                continue
            if rel_kind == "syn" and (word.pos == "phr." or src_pos == word.pos):
                if src_lemma not in synonyms and len(synonyms) < 3:
                    synonyms.append(src_lemma)
            elif rel_kind == "ant" and (word.pos == "phr." or src_pos == word.pos):
                if src_lemma not in antonyms and len(antonyms) < 2:
                    antonyms.append(src_lemma)
            elif rel_kind == "fam":
                if src_lemma not in word_family and len(word_family) < 2:
                    word_family.append(src_lemma)

    # Hydrate any synonym / antonym / wordFamily terms that exist in our 7,737-word DB
    lookup_terms = list({t.lower() for t in (synonyms + antonyms + word_family) if t})
    hydrated_rows: list[VocabWord] = []
    if lookup_terms:
        h_stmt = select(VocabWord).where(
            func.lower(VocabWord.lemma).in_(lookup_terms),
            or_(
                VocabWord.owner_user_id.is_(None),
                VocabWord.owner_user_id == user.id if user else False,
            ),
        )
        hydrated_rows = list((await db.scalars(h_stmt)).all())

    # Guard against unambiguous cross-POS mismatches on hydrated synonyms/antonyms
    poses_by_lemma: dict[str, set[str]] = {}
    for hw in hydrated_rows:
        poses_by_lemma.setdefault(hw.lemma.lower(), set()).add(hw.pos)

    def _filter_same_pos(terms: list[str]) -> list[str]:
        if word.pos == "phr.":
            return terms
        cleaned: list[str] = []
        for t in terms:
            known = poses_by_lemma.get(t.lower())
            if known and word.pos not in known and "phr." not in known:
                continue
            cleaned.append(t)
        return cleaned

    synonyms = _filter_same_pos(synonyms)
    antonyms = _filter_same_pos(antonyms)

    # DK Same-Scene Visual Plate Peers ranked by same-page + semantic overlap + book spatial proximity
    dk_scene_title: str | None = None
    dk_peers: list[VocabWord] = []
    vis = await db.get(WordVisualAsset, word.id)
    if vis and vis.dk_title:
        dk_scene_title = vis.dk_title
        target_rowid = await db.scalar(
            select(literal_column("rowid")).select_from(VocabWord).where(VocabWord.id == word.id)
        )
        peer_stmt = (
            select(VocabWord, WordVisualAsset.dk_page, literal_column("vocab_words.rowid"))
            .join(WordVisualAsset, WordVisualAsset.word_id == VocabWord.id)
            .where(
                WordVisualAsset.dk_title == vis.dk_title,
                VocabWord.id != word.id,
                or_(
                    VocabWord.owner_user_id.is_(None),
                    VocabWord.owner_user_id == user.id if user else False,
                ),
            )
        )
        candidates = (await db.execute(peer_stmt)).all()

        def _score_dk_peer(row_tuple) -> tuple[float, int, str]:
            peer_w, peer_page, peer_rowid = row_tuple
            score = 0.0
            # 1. Strongly lock onto the exact same sub-page (never mix p.169 university with p.170 library aisle)
            if vis.dk_page is not None and peer_page == vis.dk_page:
                score += 100.0
            # 2. Chinese meaning semantic overlap (e.g. dorms <-> halls of residence, dining hall <-> refectory)
            score += _zh_overlap(word.core_meaning_zh, peer_w.core_meaning_zh) * 38.0
            # 3. English stem/token overlap (e.g. oven glove <-> oven mitt, graduation ceremony <-> ceremony)
            score += _en_stem_overlap(word.lemma, peer_w.lemma) * 28.0
            # 4. Same part of speech preference
            if peer_w.pos == word.pos:
                score += 12.0
            # 5. Original DK visual diagram spatial sub-cluster proximity via contiguous SQLite rowid
            if target_rowid is not None and peer_rowid is not None:
                dist = abs(int(peer_rowid) - int(target_rowid))
                if dist <= 30:
                    score += 36.0 / (1.0 + dist * 0.45)
            return (-score, abs(int(peer_rowid or 0) - int(target_rowid or 0)), peer_w.lemma.lower())

        ranked = sorted(candidates, key=_score_dk_peer)
        dk_peers = [row_tuple[0] for row_tuple in ranked[:8]]

    return WordGraphResponse(
        wordId=word.id,
        synonyms=synonyms,
        antonyms=antonyms,
        wordFamily=word_family,
        collocations=collocations,
        dkSceneTitle=dk_scene_title,
        dkScenePeers=[_word_to_out(w) for w in dk_peers],
        hydratedWords=[_word_to_out(w) for w in hydrated_rows],
    )


@router.get("/episodes")
async def list_episodes(
    chapterId: str | None = None,
    source: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Episode).where(
        or_(
            Episode.visibility == "public",
            Episode.author_user_id == user.id if user else False,
        )
    )
    if chapterId:
        stmt = stmt.where(Episode.chapter_id == chapterId)
    if source:
        stmt = stmt.where(Episode.source == source)
    rows = (
        await db.scalars(stmt.order_by(Episode.created_at.desc()).offset(offset).limit(limit))
    ).all()
    return [r.script_json for r in rows]


@router.get("/episodes/{episode_id}")
async def get_episode(
    episode_id: str,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    ep = await db.get(Episode, episode_id)
    if not ep or (ep.visibility != "public" and (not user or ep.author_user_id != user.id)):
        raise api_error(status.HTTP_404_NOT_FOUND, "EPISODE_NOT_FOUND", "剧本不存在或无权访问。")
    return ep.script_json


@router.delete("/episodes/{episode_id}")
async def delete_episode(
    episode_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ep = await db.get(Episode, episode_id)
    if not ep:
        raise api_error(status.HTTP_404_NOT_FOUND, "EPISODE_NOT_FOUND", "剧本不存在。")
    if ep.author_user_id != user.id and user.role != "admin":
        raise api_error(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "只能删除自己生成的私有剧本。")
    await db.delete(ep)
    await db.commit()
    return {"ok": True}


@router.post("/custom-words/import")
async def import_custom_words(
    req: CustomVocabImportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not req.words:
        return {"imported": 0}

    valid_chapter_ids = set((await db.scalars(select(Chapter.id))).all())
    for item in req.words:
        if item.chapterId not in valid_chapter_ids:
            raise api_error(
                status.HTTP_400_BAD_REQUEST,
                "INVALID_CHAPTER_ID",
                f"指定章节不存在：{item.chapterId}",
            )

    existing_count = int(
        (
            await db.scalar(
                select(func.count(VocabWord.id)).where(VocabWord.owner_user_id == user.id)
            )
        )
        or 0
    )

    candidate_ids = [build_user_word_id(user.id, item.lemma) for item in req.words]
    existing_map = {
        w.id: w
        for w in (
            await db.scalars(select(VocabWord).where(VocabWord.id.in_(list(set(candidate_ids)))))
        ).all()
    }

    imported = 0
    added_new = 0
    for item in req.words:
        wid = build_user_word_id(user.id, item.lemma)
        existing = existing_map.get(wid)
        if existing is None:
            if existing_count + added_new >= MAX_CUSTOM_WORDS_PER_USER:
                raise api_error(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    "CUSTOM_WORD_LIMIT_EXCEEDED",
                    f"个人自定义词库已达上限（{MAX_CUSTOM_WORDS_PER_USER} 词）。",
                )
            word = VocabWord(
                id=wid,
                chapter_id=item.chapterId,
                owner_user_id=user.id,
                lemma=item.lemma.strip(),
                phonetic_uk=item.phoneticUK,
                phonetic_us=item.phoneticUS,
                pos=item.pos,
                core_meaning_zh=item.coreMeaningZh.strip(),
                english_cue=item.englishCue or f"Personal vocabulary: {item.lemma}",
                etymology_hint=item.etymologyHint,
                ielts_synonyms_json=item.ieltsSynonyms,
                collocations_json=item.collocations,
                band_level=item.bandLevel,
            )
            db.add(word)
            existing_map[wid] = word
            added_new += 1
            imported += 1
        elif existing.owner_user_id == user.id:
            existing.chapter_id = item.chapterId
            existing.core_meaning_zh = item.coreMeaningZh.strip()
            existing.ielts_synonyms_json = item.ieltsSynonyms
            imported += 1
    await db.commit()
    return {"imported": imported}


@router.get("/gloss/{word}", response_model=GlossResponse)
async def get_gloss(
    word: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    gloss_rate_limiter.check(f"gloss:{client_ip(request)}")
    return await lookup_gloss(db, word)
