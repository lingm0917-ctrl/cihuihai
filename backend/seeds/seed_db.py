from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

# Allow running directly via `python seeds/seed_db.py` from backend/
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.database import AsyncSessionLocal, Base, engine
from app.models.entities import Chapter, Episode, SceneAsset, VocabWord
from app.services.auth_service import ensure_initial_admin
from app.validators.script_validator import validate_episode_script

SEEDS_DIR = Path(__file__).resolve().parent

COVER_OVERRIDES = {
    "ch01_nature_geography": "ch01_polar_camp",
    "ch05_education_campus": "ch05_campus_library",
    "ch06_tech_innovation": "ch06_cyber_lab",
}


async def seed_all() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    chapters_data = json.loads((SEEDS_DIR / "chapters_22.json").read_text(encoding="utf-8"))
    scenes_data = json.loads((SEEDS_DIR / "scenes_25.json").read_text(encoding="utf-8"))
    ocr_words = json.loads((SEEDS_DIR / "vocab_22_clean.json").read_text(encoding="utf-8"))
    curated_path = SEEDS_DIR / "curated_vocab.json"
    curated_words = json.loads(curated_path.read_text(encoding="utf-8")) if curated_path.exists() else []
    episodes_path = SEEDS_DIR / "episodes_builtin.json"
    episodes_data = json.loads(episodes_path.read_text(encoding="utf-8")) if episodes_path.exists() else []

    # Merge: OCR 22-chapter book words as base + curated high-detail IELTS words take precedence
    merged_words: dict[str, dict] = {}
    for w in ocr_words:
        merged_words[w["id"]] = w
    for w in curated_words:
        merged_words[w["id"]] = w

    async with AsyncSessionLocal() as db:
        await ensure_initial_admin(db)

        # 1. Upsert 22 Chapters
        for ch in chapters_data:
            cid = ch["id"]
            cover_key = COVER_OVERRIDES.get(cid, ch["coverSceneKey"])
            existing = await db.get(Chapter, cid)
            if existing is None:
                db.add(
                    Chapter(
                        id=cid,
                        order_num=ch["order"],
                        title_zh=ch["titleZh"],
                        title_en=ch["titleEn"],
                        subtitle_genre=ch["subtitleGenre"],
                        cover_scene_key=cover_key,
                        recommended_genres_json=ch["recommendedGenres"],
                        theme_accent=ch["themeAccent"],
                        playable=True,
                    )
                )
            else:
                existing.order_num = ch["order"]
                existing.title_zh = ch["titleZh"]
                existing.title_en = ch["titleEn"]
                existing.subtitle_genre = ch["subtitleGenre"]
                existing.cover_scene_key = cover_key
                existing.recommended_genres_json = ch["recommendedGenres"]
                existing.theme_accent = ch["themeAccent"]
                existing.playable = True

        # 2. Upsert 25 Scene Assets
        for sc in scenes_data:
            existing = await db.get(SceneAsset, sc["key"])
            url = sc.get("mediaUrl") or sc["url"]
            if existing is None:
                db.add(
                    SceneAsset(
                        key=sc["key"],
                        chapter_id=sc["chapterId"],
                        media_url=url,
                        prompt_summary=sc["promptSummary"],
                        mood_affinity=sc.get("moodAffinity", "neutral"),
                        fallback_gradient=sc["fallbackGradient"],
                    )
                )
            else:
                existing.chapter_id = sc["chapterId"]
                existing.media_url = url
                existing.prompt_summary = sc["promptSummary"]
                existing.mood_affinity = sc.get("moodAffinity", "neutral")
                existing.fallback_gradient = sc["fallbackGradient"]

        # 3. Upsert all 22-chapter vocabulary words
        for w in merged_words.values():
            existing = await db.get(VocabWord, w["id"])
            if existing is None:
                db.add(
                    VocabWord(
                        id=w["id"],
                        chapter_id=w["chapterId"],
                        owner_user_id=None,
                        lemma=w["lemma"],
                        phonetic_uk=w.get("phoneticUK", ""),
                        phonetic_us=w.get("phoneticUS"),
                        pos=w.get("pos", "n."),
                        core_meaning_zh=w["coreMeaningZh"],
                        english_cue=w.get("englishCue", ""),
                        etymology_hint=w.get("etymologyHint"),
                        ielts_synonyms_json=w.get("ieltsSynonyms", []),
                        collocations_json=w.get("collocations", []),
                        band_level=float(w.get("bandLevel", 6.5)),
                    )
                )
            elif existing.owner_user_id is None:
                existing.chapter_id = w["chapterId"]
                existing.lemma = w["lemma"]
                existing.phonetic_uk = w.get("phoneticUK", "") or existing.phonetic_uk
                existing.phonetic_us = w.get("phoneticUS") or existing.phonetic_us
                existing.pos = w.get("pos", "n.")
                existing.core_meaning_zh = w["coreMeaningZh"]
                existing.english_cue = w.get("englishCue", "") or existing.english_cue
                existing.etymology_hint = w.get("etymologyHint") or existing.etymology_hint
                if w.get("ieltsSynonyms"):
                    existing.ielts_synonyms_json = w["ieltsSynonyms"]
                if w.get("collocations"):
                    existing.collocations_json = w["collocations"]
                existing.band_level = float(w.get("bandLevel", 6.5))

        # 4. Upsert validated built-in episodes
        valid_word_ids = set(merged_words.keys())
        valid_scene_keys = {s["key"] for s in scenes_data}
        ep_ok = 0
        for ep in episodes_data:
            val = validate_episode_script(ep, valid_word_ids, valid_scene_keys)
            if not val.valid:
                raise RuntimeError(f"Invalid builtin episode {ep.get('id')}: {val.errors}")
            existing = await db.get(Episode, ep["id"])
            if existing is None:
                db.add(
                    Episode(
                        id=ep["id"],
                        chapter_id=ep["chapterId"],
                        author_user_id=None,
                        source="builtin",
                        visibility="public",
                        genre=ep["genre"],
                        title=ep["title"],
                        subtitle=ep.get("subtitle", ""),
                        estimated_minutes=int(ep.get("estimatedMinutes", 3)),
                        target_word_ids_json=ep.get("targetWordIds", []),
                        review_word_ids_json=ep.get("reviewWordIds", []),
                        script_json=ep,
                    )
                )
            else:
                existing.script_json = ep
                existing.title = ep["title"]
                existing.subtitle = ep.get("subtitle", "")
                existing.target_word_ids_json = ep.get("targetWordIds", [])
            ep_ok += 1

        await db.commit()

    print(
        f"Seeded successfully: {len(chapters_data)} chapters, {len(scenes_data)} scenes, "
        f"{len(merged_words)} IELTS words, {ep_ok} verified playable episodes."
    )


if __name__ == "__main__":
    asyncio.run(seed_all())
