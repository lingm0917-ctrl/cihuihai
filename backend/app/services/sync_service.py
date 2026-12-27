from __future__ import annotations

import re
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    Episode,
    User,
    UserEpisodeCompletion,
    UserWordProgress,
    VocabWord,
)
from app.schemas.contracts import (
    SyncDeltaRequest,
    SyncDeltaResponse,
    UserStatsPayload,
    VocabWordOut,
    WordProgressDTO,
)

RANK_ORDER = {"S": 3, "A": 2, "B": 1}


def _slugify(val: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", val.lower()).strip("_")


def _parse_cursor(cursor: str | None) -> datetime | None:
    if not cursor:
        return None
    try:
        dt = datetime.fromisoformat(cursor.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def _sanitize_preferences(prefs: dict | None) -> dict:
    if not isinstance(prefs, dict):
        return {}
    clean = dict(prefs)
    if isinstance(clean.get("llm"), dict):
        llm = dict(clean["llm"])
        # Never persist user's raw BYOK API key into server database
        llm["apiKey"] = ""
        clean["llm"] = llm
    return clean


async def run_delta_sync(
    db: AsyncSession, user: User, req: SyncDeltaRequest
) -> SyncDeltaResponse:
    since_dt = _parse_cursor(req.sinceCursor)
    now = datetime.now(timezone.utc)

    # 1. Merge incoming word progress (Last-Write-Wins by lastReviewedAt, tie-breaker reps)
    for item in req.wordProgressChanges:
        existing = await db.get(UserWordProgress, (user.id, item.wordId))
        if existing is None:
            db.add(
                UserWordProgress(
                    user_id=user.id,
                    word_id=item.wordId,
                    status=item.status,
                    stability=item.stability,
                    difficulty=item.difficulty,
                    reps=item.reps,
                    lapses=item.lapses,
                    due_at=item.dueAt,
                    last_reviewed_at=item.lastReviewedAt,
                    last_episode_id=item.lastEpisodeId,
                    manual_override=item.manualOverride,
                    version=1,
                    updated_at=now,
                )
            )
        else:
            in_ts = item.lastReviewedAt or 0
            ex_ts = existing.last_reviewed_at or 0
            should_update = (in_ts > ex_ts) or (in_ts == ex_ts and item.reps >= existing.reps)
            if should_update:
                existing.status = item.status
                existing.stability = item.stability
                existing.difficulty = item.difficulty
                existing.reps = item.reps
                existing.lapses = item.lapses
                existing.due_at = item.dueAt
                existing.last_reviewed_at = item.lastReviewedAt
                existing.last_episode_id = item.lastEpisodeId
                existing.manual_override = item.manualOverride
                existing.version += 1
                existing.updated_at = now

    # 2. Merge episode completions (union + best rank + max play count)
    for comp in req.completedEpisodes:
        existing_comp = await db.get(UserEpisodeCompletion, (user.id, comp.episodeId))
        if existing_comp is None:
            db.add(
                UserEpisodeCompletion(
                    user_id=user.id,
                    episode_id=comp.episodeId,
                    best_rank=comp.bestRank,
                    best_accuracy=comp.bestAccuracy,
                    play_count=comp.playCount,
                    completed_at=now,
                    updated_at=now,
                )
            )
        else:
            if RANK_ORDER.get(comp.bestRank, 0) > RANK_ORDER.get(existing_comp.best_rank, 0):
                existing_comp.best_rank = comp.bestRank
            existing_comp.best_accuracy = max(existing_comp.best_accuracy, comp.bestAccuracy)
            existing_comp.play_count = max(existing_comp.play_count, comp.playCount)
            existing_comp.updated_at = now

    # 3. Merge custom user words
    for cw in req.customWords:
        wid = cw.id or f"w_u_{user.id[:8]}_{_slugify(cw.lemma)}"
        existing_w = await db.get(VocabWord, wid)
        if existing_w is None:
            db.add(
                VocabWord(
                    id=wid,
                    chapter_id=cw.chapterId,
                    owner_user_id=user.id,
                    lemma=cw.lemma.strip(),
                    phonetic_uk=cw.phoneticUK,
                    phonetic_us=cw.phoneticUS,
                    pos=cw.pos,
                    core_meaning_zh=cw.coreMeaningZh.strip(),
                    english_cue=cw.englishCue or f"Personal vocabulary: {cw.lemma}",
                    etymology_hint=cw.etymologyHint,
                    ielts_synonyms_json=cw.ieltsSynonyms,
                    collocations_json=cw.collocations,
                    band_level=cw.bandLevel,
                    updated_at=now,
                )
            )
        elif existing_w.owner_user_id == user.id:
            existing_w.core_meaning_zh = cw.coreMeaningZh.strip()
            existing_w.ielts_synonyms_json = cw.ieltsSynonyms
            existing_w.updated_at = now

    # 4. Merge stats & preferences
    if req.stats:
        user.xp = max(user.xp, req.stats.xp)
        user.daily_goal_words = req.stats.dailyGoalWords or user.daily_goal_words
        if req.stats.lastActiveDate and (
            not user.last_active_date or req.stats.lastActiveDate >= user.last_active_date
        ):
            if req.stats.lastActiveDate == user.last_active_date:
                user.daily_words_reviewed = max(
                    user.daily_words_reviewed, req.stats.dailyWordsReviewed
                )
                user.streak_days = max(user.streak_days, req.stats.streakDays)
            else:
                user.last_active_date = req.stats.lastActiveDate
                user.daily_words_reviewed = req.stats.dailyWordsReviewed
                user.streak_days = max(user.streak_days, req.stats.streakDays)

    if req.preferences:
        merged_prefs = dict(user.preferences_json or {})
        merged_prefs.update(_sanitize_preferences(req.preferences))
        user.preferences_json = merged_prefs

    await db.commit()

    # 5. Fetch server delta (or full state when since_dt is None)
    wp_stmt = select(UserWordProgress).where(UserWordProgress.user_id == user.id)
    if since_dt is not None:
        wp_stmt = wp_stmt.where(UserWordProgress.updated_at >= since_dt)
    wp_rows = (await db.scalars(wp_stmt)).all()

    comp_ids = list(
        (
            await db.scalars(
                select(UserEpisodeCompletion.episode_id).where(
                    UserEpisodeCompletion.user_id == user.id
                )
            )
        ).all()
    )

    custom_rows = (
        await db.scalars(select(VocabWord).where(VocabWord.owner_user_id == user.id))
    ).all()

    saved_ep_rows = (
        await db.scalars(
            select(Episode).where(
                Episode.author_user_id == user.id, Episode.source == "ai"
            )
        )
    ).all()

    return SyncDeltaResponse(
        nextCursor=now.isoformat(),
        wordProgress=[
            WordProgressDTO(
                wordId=r.word_id,
                status=r.status,  # type: ignore[arg-type]
                stability=r.stability,
                difficulty=r.difficulty,
                reps=r.reps,
                lapses=r.lapses,
                dueAt=r.due_at,
                lastReviewedAt=r.last_reviewed_at,
                lastEpisodeId=r.last_episode_id,
                manualOverride=r.manual_override,  # type: ignore[arg-type]
            )
            for r in wp_rows
        ],
        completedEpisodeIds=comp_ids,
        customWords=[
            VocabWordOut(
                id=w.id,
                lemma=w.lemma,
                phoneticUK=w.phonetic_uk,
                phoneticUS=w.phonetic_us,
                pos=w.pos,
                coreMeaningZh=w.core_meaning_zh,
                englishCue=w.english_cue,
                etymologyHint=w.etymology_hint,
                ieltsSynonyms=list(w.ielts_synonyms_json or []),
                collocations=list(w.collocations_json or []),
                bandLevel=w.band_level,
                chapterId=w.chapter_id,
                isCustom=True,
            )
            for w in custom_rows
        ],
        savedEpisodes=[ep.script_json for ep in saved_ep_rows],
        stats=UserStatsPayload(
            xp=user.xp,
            streakDays=user.streak_days,
            lastActiveDate=user.last_active_date,
            dailyWordsReviewed=user.daily_words_reviewed,
            dailyGoalWords=user.daily_goal_words,
            completedEpisodeIds=comp_ids,
        ),
        preferences=user.preferences_json or {},
    )
