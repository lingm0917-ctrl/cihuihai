from __future__ import annotations

from datetime import datetime, timezone
from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import api_error
from app.models.entities import (
    Chapter,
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
from app.services.word_lookup_service import MAX_CUSTOM_WORDS_PER_USER, build_user_word_id

RANK_ORDER = {"S": 3, "A": 2, "B": 1}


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


def _word_progress_has_diff(existing: UserWordProgress, item: WordProgressDTO) -> bool:
    return (
        existing.status != item.status
        or abs(float(existing.stability) - float(item.stability)) > 1e-6
        or abs(float(existing.difficulty) - float(item.difficulty)) > 1e-6
        or int(existing.reps) != int(item.reps)
        or int(existing.lapses) != int(item.lapses)
        or int(existing.due_at) != int(item.dueAt)
        or existing.last_reviewed_at != item.lastReviewedAt
        or existing.last_episode_id != item.lastEpisodeId
        or existing.manual_override != item.manualOverride
    )


async def run_delta_sync(
    db: AsyncSession, user: User, req: SyncDeltaRequest
) -> SyncDeltaResponse:
    since_dt = _parse_cursor(req.sinceCursor)
    now = datetime.now(timezone.utc)

    # 1. Merge custom user words first (strict server-enforced namespace & chapter existence check)
    custom_id_remap: dict[str, str] = {}
    if req.customWords:
        valid_chapter_ids = set((await db.scalars(select(Chapter.id))).all())
        for cw in req.customWords:
            if cw.chapterId not in valid_chapter_ids:
                raise api_error(
                    status.HTTP_400_BAD_REQUEST,
                    "INVALID_CHAPTER_ID",
                    f"指定章节不存在：{cw.chapterId}",
                )

        existing_custom_count = int(
            (
                await db.scalar(
                    select(func.count(VocabWord.id)).where(VocabWord.owner_user_id == user.id)
                )
            )
            or 0
        )

        # Always force server-side user-namespaced PK (ignore client-supplied global PK like w_custom_*)
        namespaced_ids = list({build_user_word_id(user.id, cw.lemma) for cw in req.customWords})
        existing_words_map = {
            w.id: w
            for w in (
                await db.scalars(select(VocabWord).where(VocabWord.id.in_(namespaced_ids)))
            ).all()
        }

        added_custom = 0
        for cw in req.customWords:
            wid = build_user_word_id(user.id, cw.lemma)
            if cw.id and cw.id != wid:
                custom_id_remap[cw.id] = wid
            existing_w = existing_words_map.get(wid)
            if existing_w is None:
                if existing_custom_count + added_custom >= MAX_CUSTOM_WORDS_PER_USER:
                    continue
                new_w = VocabWord(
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
                db.add(new_w)
                existing_words_map[wid] = new_w
                added_custom += 1
            elif existing_w.owner_user_id == user.id:
                new_zh = cw.coreMeaningZh.strip()
                if (
                    existing_w.core_meaning_zh != new_zh
                    or list(existing_w.ielts_synonyms_json or []) != list(cw.ieltsSynonyms)
                    or existing_w.chapter_id != cw.chapterId
                ):
                    existing_w.chapter_id = cw.chapterId
                    existing_w.core_meaning_zh = new_zh
                    existing_w.ielts_synonyms_json = cw.ieltsSynonyms
                    existing_w.updated_at = now

    # 2. Merge incoming word progress in batch (strict diff check — zero write amplification)
    if req.wordProgressChanges:
        normalized_changes: list[tuple[str, WordProgressDTO]] = [
            (custom_id_remap.get(item.wordId, item.wordId), item)
            for item in req.wordProgressChanges
        ]
        incoming_word_ids = list({wid for wid, _ in normalized_changes})
        existing_wp_map = {
            r.word_id: r
            for r in (
                await db.scalars(
                    select(UserWordProgress).where(
                        UserWordProgress.user_id == user.id,
                        UserWordProgress.word_id.in_(incoming_word_ids),
                    )
                )
            ).all()
        }

        for target_wid, item in normalized_changes:
            existing = existing_wp_map.get(target_wid)
            if existing is None:
                rec = UserWordProgress(
                    user_id=user.id,
                    word_id=target_wid,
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
                db.add(rec)
                existing_wp_map[target_wid] = rec
            else:
                in_ts = item.lastReviewedAt or 0
                ex_ts = existing.last_reviewed_at or 0
                has_diff = _word_progress_has_diff(existing, item)
                should_update = has_diff and (
                    (in_ts > ex_ts)
                    or (in_ts == ex_ts and item.reps > existing.reps)
                    or (
                        in_ts == ex_ts
                        and item.reps == existing.reps
                        and item.manualOverride != existing.manual_override
                    )
                )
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

    # 3. Merge episode completions in batch (union + best rank + max play count)
    if req.completedEpisodes:
        comp_ep_ids = list({c.episodeId for c in req.completedEpisodes})
        existing_comp_map = {
            c.episode_id: c
            for c in (
                await db.scalars(
                    select(UserEpisodeCompletion).where(
                        UserEpisodeCompletion.user_id == user.id,
                        UserEpisodeCompletion.episode_id.in_(comp_ep_ids),
                    )
                )
            ).all()
        }
        for comp in req.completedEpisodes:
            existing_comp = existing_comp_map.get(comp.episodeId)
            if existing_comp is None:
                rec = UserEpisodeCompletion(
                    user_id=user.id,
                    episode_id=comp.episodeId,
                    best_rank=comp.bestRank,
                    best_accuracy=comp.bestAccuracy,
                    play_count=comp.playCount,
                    completed_at=now,
                    updated_at=now,
                )
                db.add(rec)
                existing_comp_map[comp.episodeId] = rec
            else:
                changed = False
                if RANK_ORDER.get(comp.bestRank, 0) > RANK_ORDER.get(existing_comp.best_rank, 0):
                    existing_comp.best_rank = comp.bestRank
                    changed = True
                if comp.bestAccuracy > existing_comp.best_accuracy:
                    existing_comp.best_accuracy = comp.bestAccuracy
                    changed = True
                if comp.playCount > existing_comp.play_count:
                    existing_comp.play_count = comp.playCount
                    changed = True
                if changed:
                    existing_comp.updated_at = now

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
        if merged_prefs != (user.preferences_json or {}):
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
