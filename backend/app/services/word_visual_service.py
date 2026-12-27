from __future__ import annotations

import asyncio
import io
import re
from pathlib import Path
from typing import Any

import httpx
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.entities import Episode, VocabWord, WordVisualAsset
from app.schemas.contracts import WordVisualOut
from app.services.ai_story_service import call_openai_compat_json

_WORD_LOCKS: dict[str, asyncio.Lock] = {}
_PREWARM_SEMAPHORE = asyncio.Semaphore(3)

DASHSCOPE_T2I_URL = (
    "https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis"
)
DASHSCOPE_TASK_URL = "https://dashscope.aliyuncs.com/api/v1/tasks/{task_id}"

NEGATIVE_PROMPT = (
    "text, letters, words, numbers, digits, typography, label, caption, watermark, "
    "signature, logo, gauge numbers, clock face numbers, signage, book text, "
    "dark background, black background, photo frame, border, blurry, cluttered"
)


def _get_word_lock(word_id: str) -> asyncio.Lock:
    lock = _WORD_LOCKS.get(word_id)
    if lock is None:
        lock = asyncio.Lock()
        _WORD_LOCKS[word_id] = lock
    return lock


def _build_concept_system_prompt() -> str:
    return (
        "You are an art director for DK Illustrated English Dictionary.\n"
        "Given an IELTS vocabulary word, design a crystal-clear, ZERO-TEXT visual metaphor "
        "illustration in the classic DK Visual Dictionary style: clean flat textured gouache / "
        "editorial spot illustration centered on a PURE SOLID WHITE (#FFFFFF) background.\n"
        "Return STRICTLY a single JSON object:\n"
        "{\n"
        '  "sceneConcept": "brief 8-16 word English concept summary",\n'
        '  "mnemonicCaption": "12-22 Chinese chars explaining the visual memory link (e.g. 冰块融化缩水成水洼 → 逐步耗尽)",\n'
        '  "imagePrompt": "detailed English image generation prompt (35-65 words)"\n'
        "}\n\n"
        "CRITICAL RULES FOR imagePrompt:\n"
        "1. NEVER depict anything that naturally contains letters or numbers (NO fuel gauges, NO clocks, NO street signs, NO screens with words, NO labeled diagrams, NO books with text).\n"
        "2. Use concrete visual storytelling: objects, landscapes, cross-sections, weather, plants, animals, or minimalist human silhouettes in action.\n"
        "3. ALWAYS end with: 'DK illustrated visual dictionary style, flat textured gouache editorial spot illustration, crisp clean shapes, generous pure solid white #FFFFFF background, completely text-free, no letters, no numbers.'\n"
        "4. For abstract IELTS words, craft an instant physical metaphor (e.g. mitigate -> wooden umbrella shielding a warm glowing lantern from heavy slanting rain; resilient -> green bamboo bending deeply in wind yet springing upright; coherent -> colorful wooden puzzle pieces clicking tightly together)."
    )


def _build_concept_user_prompt(word: VocabWord) -> str:
    syns = ", ".join(word.ielts_synonyms_json or [])
    return (
        f"Word: {word.lemma} ({word.pos})\n"
        f"Core Chinese meaning: {word.core_meaning_zh}\n"
        f"English clue: {word.english_cue}\n"
        f"Synonyms: {syns or 'N/A'}\n\n"
        "Return ONLY valid JSON."
    )


async def plan_visual_concept(word: VocabWord) -> dict[str, str]:
    settings = get_settings()
    if not settings.llm_api_key.strip():
        raise RuntimeError("Server LLM API key not configured.")
    data, _, _ = await call_openai_compat_json(
        base_url=settings.llm_base_url,
        api_key=settings.llm_api_key,
        model=settings.llm_model,
        system_prompt=_build_concept_system_prompt(),
        user_prompt=_build_concept_user_prompt(word),
        temperature=0.6,
        timeout_s=35,
    )
    return {
        "sceneConcept": str(data.get("sceneConcept") or "").strip()[:240],
        "mnemonicCaption": str(data.get("mnemonicCaption") or "").strip()[:240],
        "imagePrompt": str(data.get("imagePrompt") or "").strip()[:700],
    }


async def synthesize_dk_style_image_bytes(image_prompt: str) -> bytes:
    """Call Aliyun Bailian wan2.2-t2i-flash async endpoint and return raw image bytes."""
    settings = get_settings()
    api_key = settings.llm_api_key.strip()
    if not api_key:
        raise RuntimeError("Bailian API key not configured.")

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-DashScope-Async": "enable",
    }
    payload = {
        "model": settings.image_model,
        "input": {
            "prompt": image_prompt,
            "negative_prompt": NEGATIVE_PROMPT,
        },
        "parameters": {
            "size": "768*512",
            "n": 1,
            "prompt_extend": False,
            "watermark": False,
        },
    }

    async with httpx.AsyncClient(timeout=35.0) as client:
        sub = await client.post(DASHSCOPE_T2I_URL, headers=headers, json=payload)
        if sub.status_code >= 400:
            raise RuntimeError(f"Bailian T2I HTTP {sub.status_code}: {sub.text[:220]}")
        task_id = (sub.json().get("output") or {}).get("task_id")
        if not task_id:
            raise RuntimeError("Bailian T2I returned no task_id.")

        poll_headers = {"Authorization": f"Bearer {api_key}"}
        img_url = ""
        for _ in range(24):
            await asyncio.sleep(1.5)
            pr = await client.get(DASHSCOPE_TASK_URL.format(task_id=task_id), headers=poll_headers)
            if pr.status_code >= 400:
                continue
            out = pr.json().get("output") or {}
            st = out.get("task_status")
            if st == "SUCCEEDED":
                results = out.get("results") or []
                if results and results[0].get("url"):
                    img_url = results[0]["url"]
                break
            if st in ("FAILED", "CANCELED"):
                raise RuntimeError(f"Bailian T2I task {st}: {out.get('message', '')}")

        if not img_url:
            raise RuntimeError("Bailian T2I timed out waiting for image URL.")

        dl = await client.get(img_url)
        if dl.status_code >= 400 or len(dl.content) < 1024:
            raise RuntimeError(f"Failed downloading generated image ({dl.status_code}).")
        return dl.content


def save_word_webp(word_id: str, raw_bytes: bytes) -> str:
    """Compress generated illustration to lightweight 640px WebP and return public URL."""
    settings = get_settings()
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", word_id)
    out_dir = settings.media_path / "words"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{safe_id}.webp"
    tmp_path = out_dir / f".{safe_id}.tmp.webp"

    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    img.thumbnail((640, 440), Image.Resampling.LANCZOS)
    img.save(tmp_path, format="WEBP", quality=84, method=4)
    tmp_path.replace(out_path)
    return f"{settings.public_media_prefix.rstrip('/')}/words/{safe_id}.webp"


async def generate_word_visual_bundle(word: VocabWord) -> dict[str, Any]:
    """
    Generate DK-style flat gouache illustration via Bailian wan2.2-t2i-flash
    + Chinese visual mnemonic caption. Falls back cleanly to text_only caption
    if image synthesis fails (NEVER emits crude SVG).
    """
    concept = await plan_visual_concept(word)
    image_url: str | None = None
    kind = "text_only"
    provider = "qwen_caption"

    if concept["imagePrompt"]:
        try:
            raw_bytes = await synthesize_dk_style_image_bytes(concept["imagePrompt"])
            image_url = save_word_webp(word.id, raw_bytes)
            kind = "wanx_dk"
            provider = get_settings().image_model
        except Exception:
            # Clean graceful fallback to pure caption without ugly placeholder graphics
            kind = "text_only"
            provider = "qwen_caption"

    return {
        "kind": kind,
        "image_url": image_url,
        "plate_url": None,
        "dk_title": None,
        "mnemonic_caption": concept["mnemonicCaption"],
        "scene_concept": concept["sceneConcept"],
        "provider": provider,
    }


def asset_to_out(word_id: str, asset: WordVisualAsset | None) -> WordVisualOut:
    if asset is None:
        return WordVisualOut(wordId=word_id, status="missing")
    # Never expose legacy crude SVG records as ready
    if asset.provider == "qwen-svg" or (asset.kind not in ("dk_spot", "dk_plate", "wanx_dk", "text_only")):
        return WordVisualOut(wordId=word_id, status="missing")
    return WordVisualOut(
        wordId=word_id,
        status="ready",
        kind=asset.kind,  # type: ignore[arg-type]
        imageUrl=asset.image_url,
        plateUrl=asset.plate_url,
        dkTitle=asset.dk_title,
        mnemonicCaption=asset.mnemonic_caption or None,
        sceneConcept=asset.scene_concept or None,
    )


async def get_cached_visual(db: AsyncSession, word_id: str) -> WordVisualAsset | None:
    row = await db.get(WordVisualAsset, word_id)
    if row is None or row.provider == "qwen-svg":
        return None
    return row


async def ensure_word_visual(db: AsyncSession, word: VocabWord) -> WordVisualAsset:
    cached = await get_cached_visual(db, word.id)
    if cached is not None:
        return cached

    lock = _get_word_lock(word.id)
    async with lock:
        cached = await get_cached_visual(db, word.id)
        if cached is not None:
            return cached

        bundle = await generate_word_visual_bundle(word)
        existing = await db.get(WordVisualAsset, word.id)
        if existing is None:
            existing = WordVisualAsset(word_id=word.id)
            db.add(existing)

        existing.kind = bundle["kind"]
        existing.image_url = bundle["image_url"]
        existing.plate_url = bundle["plate_url"]
        existing.dk_title = bundle["dk_title"]
        existing.svg_markup = ""
        existing.mnemonic_caption = bundle["mnemonic_caption"]
        existing.scene_concept = bundle["scene_concept"]
        existing.provider = bundle["provider"]

        await db.commit()
        await db.refresh(existing)
        return existing


async def prewarm_word_visuals(
    db: AsyncSession, word_ids: list[str]
) -> dict[str, WordVisualOut]:
    unique_ids = list(dict.fromkeys([w.strip() for w in word_ids if w.strip()]))[:12]
    if not unique_ids:
        return {}

    words = (await db.scalars(select(VocabWord).where(VocabWord.id.in_(unique_ids)))).all()
    word_map = {w.id: w for w in words}

    existing_rows = (
        await db.scalars(select(WordVisualAsset).where(WordVisualAsset.word_id.in_(unique_ids)))
    ).all()
    existing_map = {a.word_id: a for a in existing_rows if a.provider != "qwen-svg"}

    results: dict[str, WordVisualOut] = {}
    to_generate: list[VocabWord] = []

    for wid in unique_ids:
        if wid in existing_map:
            results[wid] = asset_to_out(wid, existing_map[wid])
        elif wid in word_map:
            to_generate.append(word_map[wid])

    if not to_generate:
        return results

    async def _gen_one(w: VocabWord) -> tuple[VocabWord, dict[str, Any] | None]:
        async with _PREWARM_SEMAPHORE:
            try:
                bundle = await generate_word_visual_bundle(w)
                return (w, bundle)
            except Exception:
                return (w, None)

    generated = await asyncio.gather(*[_gen_one(w) for w in to_generate])

    for w, bundle in generated:
        if bundle is None:
            results[w.id] = WordVisualOut(wordId=w.id, status="missing")
            continue
        lock = _get_word_lock(w.id)
        async with lock:
            row = await db.get(WordVisualAsset, w.id)
            if row is None:
                row = WordVisualAsset(word_id=w.id)
                db.add(row)
            if row.provider in ("dk_book", get_settings().image_model):
                results[w.id] = asset_to_out(w.id, row)
                continue
            row.kind = bundle["kind"]
            row.image_url = bundle["image_url"]
            row.plate_url = bundle["plate_url"]
            row.dk_title = bundle["dk_title"]
            row.svg_markup = ""
            row.mnemonic_caption = bundle["mnemonic_caption"]
            row.scene_concept = bundle["scene_concept"]
            row.provider = bundle["provider"]
            await db.commit()
            await db.refresh(row)
            results[w.id] = asset_to_out(w.id, row)

    return results


async def prewarm_builtin_word_visuals(db: AsyncSession) -> dict[str, int]:
    episodes = (await db.scalars(select(Episode).where(Episode.source == "builtin"))).all()
    all_ids: list[str] = []
    for ep in episodes:
        for wid in ep.target_word_ids_json or []:
            if wid not in all_ids:
                all_ids.append(wid)

    existing_rows = (
        await db.scalars(select(WordVisualAsset).where(WordVisualAsset.word_id.in_(all_ids)))
    ).all()
    ready_ids = {a.word_id for a in existing_rows if a.provider != "qwen-svg" and a.image_url}

    newly_generated = 0
    failed = 0
    missing_ids = [wid for wid in all_ids if wid not in ready_ids]

    for i in range(0, len(missing_ids), 6):
        chunk = missing_ids[i : i + 6]
        out = await prewarm_word_visuals(db, chunk)
        for wid in chunk:
            if out.get(wid) and out[wid].status == "ready" and out[wid].imageUrl:
                newly_generated += 1
            else:
                failed += 1

    return {
        "totalTargetWords": len(all_ids),
        "alreadyCached": len(ready_ids),
        "newlyGenerated": newly_generated,
        "failed": failed,
    }
