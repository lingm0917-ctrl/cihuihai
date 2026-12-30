from __future__ import annotations

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.catalog import _word_to_out
from app.core.database import get_db
from app.core.deps import (
    SlidingWindowLimiter,
    api_error,
    client_ip,
    get_current_user,
    get_optional_user,
    get_visible_word,
    require_admin,
)
from app.models.entities import User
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
    get_cached_visuals_batch,
    prewarm_builtin_word_visuals,
    prewarm_word_visuals,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["words-visuals"])
visual_limiter = SlidingWindowLimiter(max_hits=30, window_seconds=60)
lookup_limiter = SlidingWindowLimiter(max_hits=10, window_seconds=3600)


@router.post("/words/lookup-and-add", response_model=WordLookupAndAddResponse)
async def lookup_and_add_word(
    req: WordLookupAndAddRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lookup_limiter.check(f"lookup_add:{user.id}")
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
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    await get_visible_word(db, word_id, user)
    asset = await get_cached_visual(db, word_id)
    return asset_to_out(word_id, asset)


@router.post("/words/{word_id}/visual/generate", response_model=WordVisualOut)
async def generate_word_visual(
    word_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    visual_limiter.check(f"vis_gen:{user.id}")
    word = await get_visible_word(db, word_id, user)
    try:
        asset = await ensure_word_visual(db, word, user=user)
        return asset_to_out(word.id, asset)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed generating visual for word %s (user=%s)", word.id, user.id)
        raise api_error(
            status.HTTP_502_BAD_GATEWAY,
            "VISUAL_GENERATION_FAILED",
            "词义联想图生成暂时不可用，请稍后重试。",
        )


@router.post("/words/visuals/batch", response_model=WordVisualPrewarmResponse)
async def batch_cached_visuals(
    req: WordVisualPrewarmRequest,
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    visual_limiter.check(f"vis_batch:{user.id if user else client_ip(request)}")
    visuals = await get_cached_visuals_batch(db, req.wordIds, user=user)
    return WordVisualPrewarmResponse(visuals=visuals)


@router.post("/words/visuals/prewarm", response_model=WordVisualPrewarmResponse)
async def prewarm_visuals(
    req: WordVisualPrewarmRequest,
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if req.generate:
        if user is None:
            raise api_error(status.HTTP_401_UNAUTHORIZED, "AUTH_REQUIRED", "请先登录后再生成联想配图。")
        visual_limiter.check(f"vis_prewarm:{user.id}")
    else:
        visual_limiter.check(f"vis_batch:{user.id if user else client_ip(request)}")

    visuals = await prewarm_word_visuals(db, req.wordIds, user=user, generate=req.generate)
    return WordVisualPrewarmResponse(visuals=visuals)


@router.post("/admin/words/visuals/prewarm-builtin")
async def admin_prewarm_builtin_visuals(
    admin_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await prewarm_builtin_word_visuals(db, admin_user=admin_user)
