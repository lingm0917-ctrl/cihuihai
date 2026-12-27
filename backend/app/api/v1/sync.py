from __future__ import annotations

import time
from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import User, UserWordProgress
from app.schemas.contracts import (
    SyncDeltaRequest,
    SyncDeltaResponse,
    WordOverrideRequest,
)
from app.services.sync_service import run_delta_sync

router = APIRouter(tags=["sync"])

DAY_MS = 24 * 60 * 60 * 1000


@router.post("/sync/delta", response_model=SyncDeltaResponse)
async def sync_delta(
    req: SyncDeltaRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await run_delta_sync(db, user, req)


@router.put("/words/{word_id}/override")
async def override_word_status(
    word_id: str,
    req: WordOverrideRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now_ms = int(time.time() * 1000)
    now_dt = datetime.now(timezone.utc)
    rec = await db.get(UserWordProgress, (user.id, word_id))
    if rec is None:
        rec = UserWordProgress(user_id=user.id, word_id=word_id)
        db.add(rec)

    if req.override == "slashed":
        rec.status = "mastered"
        rec.stability = 180.0
        rec.difficulty = max(1.0, (rec.difficulty or 5.0) - 1.5)
        rec.reps = max(3, (rec.reps or 0) + 1)
        rec.due_at = now_ms + 180 * DAY_MS
        rec.manual_override = "slashed"
    else:
        rec.status = "learning"
        rec.stability = 0.3
        rec.difficulty = min(10.0, max(7.0, (rec.difficulty or 5.0) + 1.0))
        rec.lapses = (rec.lapses or 0) + 1
        rec.due_at = now_ms
        rec.manual_override = "hard"

    rec.last_reviewed_at = now_ms
    rec.version = (rec.version or 0) + 1
    rec.updated_at = now_dt
    await db.commit()
    return {"ok": True, "wordId": word_id, "override": req.override}
