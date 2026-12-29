from __future__ import annotations

import hashlib
import re
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import api_error, get_current_user, get_optional_user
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

router = APIRouter(tags=["catalog"])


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
    word = await db.get(VocabWord, word_id)
    if not word:
        raise api_error(status.HTTP_404_NOT_FOUND, "WORD_NOT_FOUND", "词条不存在。")

    synonyms = [str(x).strip() for x in (word.ielts_synonyms_json or []) if str(x).strip()]
    antonyms, word_family = _parse_relations(word.relations_json)
    collocations = [str(x).strip() for x in (word.collocations_json or []) if str(x).strip()]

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

    # DK Same-Scene Visual Plate Peers (zero-cost genuine scene-level neighbors!)
    dk_scene_title: str | None = None
    dk_peers: list[VocabWord] = []
    vis = await db.get(WordVisualAsset, word.id)
    if vis and vis.dk_title:
        dk_scene_title = vis.dk_title
        peer_stmt = (
            select(VocabWord)
            .join(WordVisualAsset, WordVisualAsset.word_id == VocabWord.id)
            .where(
                WordVisualAsset.dk_title == vis.dk_title,
                VocabWord.id != word.id,
                or_(
                    VocabWord.owner_user_id.is_(None),
                    VocabWord.owner_user_id == user.id if user else False,
                ),
            )
            .order_by(
                case((VocabWord.pos == word.pos, 0), else_=1),
                VocabWord.lemma.asc(),
            )
            .limit(8)
        )
        dk_peers = list((await db.scalars(peer_stmt)).all())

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
    rows = (await db.scalars(stmt.order_by(Episode.created_at.desc()))).all()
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
    imported = 0
    for item in req.words:
        slug = re.sub(r"[^a-z0-9]+", "_", item.lemma.lower()).strip("_")
        wid = item.id or f"w_u_{user.id[:8]}_{slug}"
        existing = await db.get(VocabWord, wid)
        if existing is None:
            db.add(
                VocabWord(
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
            )
            imported += 1
        elif existing.owner_user_id == user.id:
            existing.core_meaning_zh = item.coreMeaningZh.strip()
            existing.ielts_synonyms_json = item.ieltsSynonyms
            imported += 1
    await db.commit()
    return {"imported": imported}


@router.get("/gloss/{word}", response_model=GlossResponse)
async def get_gloss(word: str, db: AsyncSession = Depends(get_db)):
    return await lookup_gloss(db, word)
