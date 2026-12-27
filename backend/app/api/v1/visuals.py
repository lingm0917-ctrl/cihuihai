from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.catalog import _word_to_out
from app.core.database import get_db
from app.core.deps import SlidingWindowLimiter, api_error, client_ip, get_current_user, require_admin
from app.models.entities import User, VocabWord
from app.schemas.contracts import (
    WordLookupAndAddRequest,
    WordLookupAndAddResponse,
    WordVisualOut,
    WordVisualPrewarmRequest,
    WordVisualPrewarmResponse,
)
from app.services.word_lookup_service import lookup_and_persist_word
from app.services.word_visual_service import (
    asset_to_out,
    ensure_word_visual,
    get_cached_visual,
    prewarm_builtin_word_visuals,
    prewarm_word_visuals,
)

router = APIRouter(tags=["words-visuals"])
visual_limiter = SlidingWindowLimiter(max_hits=30, window_seconds=60)
lookup_limiter = SlidingWindowLimiter(max_hits=30, window_seconds=60)


@router.post("/words/lookup-and-add", response_model=WordLookupAndAddResponse)
async def lookup_and_add_word(
    req: WordLookupAndAddRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lookup_limiter.check(f"lookup_add:{user.id}:{client_ip(request)}")
    word, created, source = await lookup_and_persist_word(
        db, user, req.word, preferred_chapter_id=req.chapterId
    )
    return WordLookupAndAddResponse(
        word=_word_to_out(word),
        created=created,
        source=source,
    )


@router.get("/words/{word_id}/visual", response_model=WordVisualOut)
async def get_word_visual(
    word_id: str,
    db: AsyncSession = Depends(get_db),
):
    asset = await get_cached_visual(db, word_id)
    return asset_to_out(word_id, asset)


@router.post("/words/{word_id}/visual/generate", response_model=WordVisualOut)
async def generate_word_visual(
    word_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    visual_limiter.check(f"vis_gen:{client_ip(request)}")
    word = await db.get(VocabWord, word_id)
    if word is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "WORD_NOT_FOUND", "词条不存在。")
    try:
        asset = await ensure_word_visual(db, word)
        return asset_to_out(word.id, asset)
    except Exception as exc:
        raise api_error(
            status.HTTP_502_BAD_GATEWAY,
            "VISUAL_GENERATION_FAILED",
            f"词义联想图生成失败：{exc}",
        )


@router.post("/words/visuals/prewarm", response_model=WordVisualPrewarmResponse)
async def prewarm_visuals(
    req: WordVisualPrewarmRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    visual_limiter.check(f"vis_prewarm:{client_ip(request)}")
    visuals = await prewarm_word_visuals(db, req.wordIds)
    return WordVisualPrewarmResponse(visuals=visuals)


@router.post("/admin/words/visuals/prewarm-builtin")
async def admin_prewarm_builtin_visuals(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await prewarm_builtin_word_visuals(db)
