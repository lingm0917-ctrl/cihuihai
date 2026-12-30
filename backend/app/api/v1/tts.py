from __future__ import annotations

from typing import Literal
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import (
    SlidingWindowLimiter,
    client_ip,
    get_current_user,
    get_optional_user,
    require_admin,
)
from app.models.entities import User
from app.services.tts_engines import VOICE_PRESETS, get_tts_engine
from app.services.tts_service import ensure_audio_cached, prewarm_builtin_episodes_audio

router = APIRouter(tags=["tts"])
tts_rate_limiter = SlidingWindowLimiter(max_hits=60, window_seconds=60)
tts_prewarm_limiter = SlidingWindowLimiter(max_hits=10, window_seconds=60)


class PrewarmItem(BaseModel):
    text: str = Field(min_length=1, max_length=420)
    kind: Literal["word", "sentence"] = "word"


class PrewarmRequest(BaseModel):
    items: list[PrewarmItem] = Field(min_length=1, max_length=12)
    accent: Literal["en-GB", "en-US"] = "en-GB"
    voice: Literal["female", "male"] = "female"
    rate: float = Field(default=0.95, ge=0.75, le=1.25)


@router.get("/tts/voices")
async def list_voices():
    engine = get_tts_engine()
    return {
        "provider": engine.name,
        "online": True,
        "maxCacheMb": get_settings().tts_max_cache_mb,
        "voices": list(VOICE_PRESETS.values()),
    }


@router.get("/tts/audio")
async def stream_tts_audio(
    request: Request,
    text: str = Query(..., min_length=1, max_length=420),
    kind: Literal["word", "sentence"] = Query(default="word"),
    accent: Literal["en-GB", "en-US"] = Query(default="en-GB"),
    voice: Literal["female", "male"] = Query(default="female"),
    rate: float = Query(default=0.95, ge=0.75, le=1.25),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    tts_rate_limiter.check(f"tts:{user.id if user else client_ip(request)}")
    abs_path, media_url, was_cached = await ensure_audio_cached(
        db,
        raw_text=text,
        kind=kind,
        accent=accent,
        voice_gender=voice,
        rate=rate,
        user=user,
    )
    return FileResponse(
        path=str(abs_path),
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "public, max-age=2592000, immutable",
            "Accept-Ranges": "bytes",
            "X-Lexi-Audio-Cache": "HIT" if was_cached else "MISS",
            "X-Lexi-Audio-Url": media_url,
        },
    )


@router.post("/tts/prewarm")
async def prewarm_tts_items(
    req: PrewarmRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    tts_prewarm_limiter.check(f"tts_prewarm:{user.id}")
    urls: dict[str, str] = {}
    for item in req.items[:12]:
        try:
            _, media_url, _ = await ensure_audio_cached(
                db,
                raw_text=item.text,
                kind=item.kind,
                accent=req.accent,
                voice_gender=req.voice,
                rate=req.rate,
                user=user,
            )
            urls[item.text] = media_url
        except Exception:
            continue
    return {"urls": urls}


@router.post("/admin/tts/prewarm-builtin")
async def admin_prewarm_builtin(
    accent: Literal["en-GB", "en-US"] = Query(default="en-GB"),
    voice: Literal["female", "male"] = Query(default="female"),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await prewarm_builtin_episodes_audio(db, accent=accent, voice_gender=voice)
