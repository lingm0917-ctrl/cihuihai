from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error
from app.models.entities import AudioAsset, Episode, User, VocabWord
from app.services.gloss_service import lemma_candidates
from app.services.tts_engines import get_tts_engine, resolve_voice_name

logger = logging.getLogger(__name__)

TOKEN_REGEX = re.compile(r"\{\{v:([a-zA-Z0-9_-]+)(?:\|([^}]+))?\}\}")
CJK_REGEX = re.compile(r"[\u4e00-\u9fff]")
LATIN_REGEX = re.compile(r"[A-Za-z]")

# Fixed UI audition sentences permitted for anonymous playback
ANONYMOUS_ALLOWED_SENTENCES = frozenset(
    {
        "our heating fuel is rapidly depleting, and we must mitigate the risk.",
    }
)

_synth_locks: dict[str, asyncio.Lock] = {}
# In-memory hit aggregation to avoid synchronous SQLite write locks on hot GET cache hits
_pending_audio_hits: dict[str, tuple[int, datetime]] = {}
_public_sentences_cache: tuple[int, set[str]] | None = None


def _get_lock(key: str) -> asyncio.Lock:
    if len(_synth_locks) > 5000:
        idle = [k for k, lk in _synth_locks.items() if not lk.locked()]
        for k in idle[:1000]:
            _synth_locks.pop(k, None)
    lock = _synth_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _synth_locks[key] = lock
    return lock


def strip_vocab_markup(raw: str) -> str:
    def _repl(m: re.Match[str]) -> str:
        surface = (m.group(2) or "").strip()
        if surface:
            return surface
        return m.group(1).removeprefix("w_").replace("_", " ")

    cleaned = TOKEN_REGEX.sub(_repl, raw or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def validate_tts_text(raw_text: str, kind: Literal["word", "sentence"]) -> str:
    clean = strip_vocab_markup(raw_text)
    if not clean:
        raise api_error(status.HTTP_400_BAD_REQUEST, "TTS_EMPTY_TEXT", "朗读文本不能为空。")
    max_len = 48 if kind == "word" else 420
    if len(clean) > max_len:
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "TTS_TEXT_TOO_LONG",
            f"朗读文本超出上限（{kind} 最多 {max_len} 字符）。",
        )
    if not LATIN_REGEX.search(clean):
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "TTS_ENGLISH_ONLY",
            "语音接口仅支持英文单词与英文剧场台词朗读。",
        )
    # Anti-abuse guard: reject bulk Chinese text
    if len(CJK_REGEX.findall(clean)) > 8:
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "TTS_ENGLISH_ONLY",
            "语音接口仅支持英文内容，不支持大段中文朗读。",
        )
    return clean


def build_cache_identity(
    *,
    clean_text: str,
    kind: Literal["word", "sentence"],
    accent: str,
    voice_gender: str,
    rate: float,
) -> tuple[str, str, str, str]:
    """Return (cache_key, voice_name, file_rel_path, media_url)."""
    settings = get_settings()
    norm_accent = "en-US" if accent == "en-US" else "en-GB"
    norm_gender = "male" if voice_gender == "male" else "female"
    voice_name = resolve_voice_name(norm_accent, norm_gender)
    # Quantize rate to 0.05 increments so cache reuse stays super high
    q_rate = round(max(0.75, min(1.25, rate)) * 20) / 20
    rate_tag = f"r{int(round(q_rate * 100))}"

    if kind == "word" and q_rate in (0.90, 0.95, 1.00):
        slug = re.sub(r"[^a-z0-9]+", "_", clean_text.lower()).strip("_")[:40] or "word"
        # Share standard natural speed for words so cache hits approach 100%
        cache_key = f"word:{norm_accent}:{voice_name}:{slug}"
        rel_path = f"audio/words/{norm_accent}_{norm_gender}/{slug}.mp3"
    else:
        digest = hashlib.sha1(
            f"{kind}|{norm_accent}|{voice_name}|{rate_tag}|{clean_text}".encode("utf-8")
        ).hexdigest()[:20]
        cache_key = f"{kind}:{norm_accent}:{voice_name}:{rate_tag}:{digest}"
        rel_path = f"audio/sentences/{norm_accent}_{norm_gender}/{digest}.mp3"

    media_url = f"{settings.public_media_prefix.rstrip('/')}/{rel_path}"
    return cache_key, voice_name, rel_path, media_url


def _collect_episode_sentences(script: dict) -> set[str]:
    out: set[str] = set()
    for node in (script.get("nodes") or {}).values():
        if not isinstance(node, dict):
            continue
        ntype = node.get("type")
        if ntype == "narration":
            for beat in node.get("beats") or []:
                en = (beat.get("text") or {}).get("englishFull")
                if en:
                    out.add(strip_vocab_markup(en).lower())
        elif ntype == "choice":
            en_prompt = (node.get("prompt") or {}).get("englishFull")
            if en_prompt:
                out.add(strip_vocab_markup(en_prompt).lower())
            for opt in node.get("options") or []:
                for fld in ("label", "feedback"):
                    en = (opt.get(fld) or {}).get("englishFull")
                    if en:
                        out.add(strip_vocab_markup(en).lower())
        elif ntype == "ending":
            en_epi = (node.get("epilogue") or {}).get("englishFull")
            if en_epi:
                out.add(strip_vocab_markup(en_epi).lower())
    return out


async def _is_allowed_anonymous_tts(
    db: AsyncSession, clean_text: str, kind: Literal["word", "sentence"]
) -> bool:
    """Allow anonymous synthesis ONLY for official vocabulary words or public episode lines."""
    global _public_sentences_cache
    low = clean_text.strip().lower()
    if kind == "word":
        cands = lemma_candidates(clean_text) or [low]
        if low not in cands:
            cands.insert(0, low)
        hit = await db.scalar(
            select(VocabWord.id)
            .where(
                VocabWord.owner_user_id.is_(None),
                func.lower(VocabWord.lemma).in_(cands),
            )
            .limit(1)
        )
        return hit is not None

    if low in ANONYMOUS_ALLOWED_SENTENCES:
        return True

    pub_count = int(
        (await db.scalar(select(func.count(Episode.id)).where(Episode.visibility == "public")))
        or 0
    )
    if _public_sentences_cache is None or _public_sentences_cache[0] != pub_count:
        eps = (await db.scalars(select(Episode).where(Episode.visibility == "public"))).all()
        sentences: set[str] = set()
        for ep in eps:
            sentences.update(_collect_episode_sentences(ep.script_json or {}))
        _public_sentences_cache = (pub_count, sentences)
    return low in _public_sentences_cache[1]


def _record_audio_hit_in_memory(cache_key: str, now: datetime) -> None:
    if len(_pending_audio_hits) > 5000:
        _pending_audio_hits.clear()
    prev = _pending_audio_hits.get(cache_key)
    _pending_audio_hits[cache_key] = ((prev[0] if prev else 0) + 1, now)


async def _flush_pending_audio_hits(db: AsyncSession) -> None:
    if not _pending_audio_hits:
        return
    batch = dict(_pending_audio_hits)
    _pending_audio_hits.clear()
    rows = (
        await db.scalars(select(AudioAsset).where(AudioAsset.cache_key.in_(list(batch.keys()))))
    ).all()
    for row in rows:
        inc, ts = batch[row.cache_key]
        row.hit_count = int(row.hit_count or 0) + inc
        row.last_accessed_at = ts


async def ensure_audio_cached(
    db: AsyncSession,
    *,
    raw_text: str,
    kind: Literal["word", "sentence"] = "word",
    accent: str = "en-GB",
    voice_gender: str = "female",
    rate: float = 0.95,
    user: User | None = None,
    allow_anonymous_any: bool = False,
) -> tuple[Path, str, bool]:
    """Ensure MP3 exists on disk and in DB. Returns (abs_path, media_url, was_cached)."""
    clean_text = validate_tts_text(raw_text, kind)
    cache_key, voice_name, rel_path, media_url = build_cache_identity(
        clean_text=clean_text,
        kind=kind,
        accent=accent,
        voice_gender=voice_gender,
        rate=rate,
    )
    settings = get_settings()
    abs_path = settings.media_path / rel_path
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)

    # Fast path: file already cached on disk — zero SQLite write on hot read path!
    if abs_path.exists() and abs_path.stat().st_size >= 128:
        _record_audio_hit_in_memory(cache_key, now)
        return abs_path, media_url, True

    # Anonymous synthesis guard: only official bank words or public episode lines allowed on cache miss
    if user is None and not allow_anonymous_any:
        allowed = await _is_allowed_anonymous_tts(db, clean_text, kind)
        if not allowed:
            raise api_error(
                status.HTTP_401_UNAUTHORIZED,
                "AUTH_REQUIRED",
                "未登录用户仅可播放已缓存音频或官方词库/公开剧本朗读，请先登录。",
            )

    # Singleflight synthesis per cache_key
    lock = _get_lock(cache_key)
    async with lock:
        if abs_path.exists() and abs_path.stat().st_size >= 128:
            _record_audio_hit_in_memory(cache_key, now)
            return abs_path, media_url, True

        # Release any SQLite read snapshot before slow external TTS synthesis
        await db.rollback()

        engine = get_tts_engine()
        synth_rate = 0.95 if kind == "word" and rate in (0.90, 0.95, 1.00) else rate
        try:
            mp3_bytes = await engine.synthesize_mp3(clean_text, voice_name, synth_rate)
        except Exception:
            logger.exception("TTS synthesis failed (provider=%s, kind=%s)", engine.name, kind)
            raise api_error(
                status.HTTP_502_BAD_GATEWAY,
                "TTS_SYNTHESIS_FAILED",
                "语音合成暂时不可用，请稍后重试。",
            )

        tmp_path = abs_path.with_suffix(".mp3.tmp")
        tmp_path.write_bytes(mp3_bytes)
        tmp_path.replace(abs_path)

        size_bytes = len(mp3_bytes)
        await _flush_pending_audio_hits(db)
        rec = await db.get(AudioAsset, cache_key)
        if rec is None:
            db.add(
                AudioAsset(
                    cache_key=cache_key,
                    kind=kind,
                    accent="en-US" if accent == "en-US" else "en-GB",
                    voice_name=voice_name,
                    text_preview=clean_text[:150],
                    file_rel_path=rel_path,
                    media_url=media_url,
                    size_bytes=size_bytes,
                    hit_count=1,
                    created_at=now,
                    last_accessed_at=now,
                )
            )
        else:
            rec.size_bytes = size_bytes
            rec.last_accessed_at = now
        await db.commit()

        await _prune_sentence_cache_if_needed(db)

        return abs_path, media_url, False


async def _prune_sentence_cache_if_needed(
    db: AsyncSession, *, max_bytes_override: int | None = None
) -> int:
    """
    Evict oldest audio files (both kind='sentence' and non-official/non-standard kind='word')
    by last_accessed_at LRU whenever total cache exceeds tts_max_cache_mb.
    Only official vocabulary words at standard speed (audio/words/...) are protected.
    Returns number of evicted entries.
    """
    settings = get_settings()
    max_bytes = (
        max_bytes_override
        if max_bytes_override is not None
        else max(1, settings.tts_max_cache_mb) * 1024 * 1024
    )
    total = await db.scalar(select(func.coalesce(func.sum(AudioAsset.size_bytes), 0)))
    if not total or int(total) <= max_bytes:
        return 0

    target_free = int(total) - int(max_bytes * 0.85)
    freed = 0
    evicted = 0

    official_lemmas = {
        str(lem).strip().lower()
        for lem in (
            await db.scalars(
                select(VocabWord.lemma).where(VocabWord.owner_user_id.is_(None))
            )
        ).all()
    }

    offset = 0
    batch_size = 200
    while freed < target_free:
        old_rows = (
            await db.scalars(
                select(AudioAsset)
                .order_by(AudioAsset.last_accessed_at.asc())
                .offset(offset)
                .limit(batch_size)
            )
        ).all()
        if not old_rows:
            break

        deleted_in_batch = 0
        for row in old_rows:
            if freed >= target_free:
                break
            is_protected_official_word = (
                row.kind == "word"
                and row.file_rel_path.startswith("audio/words/")
                and row.text_preview.strip().lower() in official_lemmas
            )
            if is_protected_official_word:
                continue
            f = settings.media_path / row.file_rel_path
            if f.exists():
                try:
                    f.unlink()
                except OSError:
                    pass
            freed += int(row.size_bytes or 0)
            await db.delete(row)
            evicted += 1
            deleted_in_batch += 1

        if deleted_in_batch > 0:
            await db.commit()
        else:
            offset += batch_size

    return evicted


async def prewarm_builtin_episodes_audio(
    db: AsyncSession, accent: str = "en-GB", voice_gender: str = "female"
) -> dict[str, int]:
    """Pre-generate MP3s for all target words and English beats across public builtin episodes."""
    episodes = (
        await db.scalars(
            select(Episode).where(Episode.source == "builtin", Episode.visibility == "public")
        )
    ).all()

    word_ids: set[str] = set()
    sentences: list[str] = []

    for ep in episodes:
        for wid in ep.target_word_ids_json or []:
            word_ids.add(wid)
        script = ep.script_json or {}
        for node in (script.get("nodes") or {}).values():
            ntype = node.get("type")
            if ntype == "narration":
                for beat in node.get("beats") or []:
                    en = (beat.get("text") or {}).get("englishFull")
                    if en:
                        sentences.append(en)
            elif ntype == "choice":
                en_prompt = (node.get("prompt") or {}).get("englishFull")
                if en_prompt:
                    sentences.append(en_prompt)
            elif ntype == "ending":
                en_epi = (node.get("epilogue") or {}).get("englishFull")
                if en_epi:
                    sentences.append(en_epi)

    words_rows = (
        await db.scalars(select(VocabWord).where(VocabWord.id.in_(list(word_ids))))
    ).all()
    lemmas = sorted({w.lemma for w in words_rows})
    unique_sentences = list(dict.fromkeys(sentences))

    generated = 0
    cached = 0
    failed = 0

    for lemma in lemmas:
        try:
            _, _, was_cached = await ensure_audio_cached(
                db,
                raw_text=lemma,
                kind="word",
                accent=accent,
                voice_gender=voice_gender,
                rate=0.95,
                allow_anonymous_any=True,
            )
            if was_cached:
                cached += 1
            else:
                generated += 1
        except Exception:
            failed += 1

    for sent in unique_sentences:
        try:
            _, _, was_cached = await ensure_audio_cached(
                db,
                raw_text=sent,
                kind="sentence",
                accent=accent,
                voice_gender=voice_gender,
                rate=0.95,
                allow_anonymous_any=True,
            )
            if was_cached:
                cached += 1
            else:
                generated += 1
        except Exception:
            failed += 1

    return {
        "wordsCount": len(lemmas),
        "sentencesCount": len(unique_sentences),
        "newlyGenerated": generated,
        "alreadyCached": cached,
        "failed": failed,
    }
