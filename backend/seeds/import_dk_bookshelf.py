from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.main import _ensure_schema_columns
from app.models.entities import Chapter, VocabWord, WordVisualAsset


async def main() -> None:
    settings = get_settings()
    dk_dir = settings.media_path / "dk"
    chapters_path = dk_dir / "dk_chapters_14.json"
    vocab_path = dk_dir / "dk_vocab_extra.json"
    manifest_path = dk_dir / "dk_manifest_extra.json"

    for p in (chapters_path, vocab_path, manifest_path):
        if not p.exists():
            raise FileNotFoundError(f"Missing required DK bookshelf file: {p}")

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_columns(conn)

    chapters_data = json.loads(chapters_path.read_text(encoding="utf-8"))
    vocab_data = json.loads(vocab_path.read_text(encoding="utf-8"))
    manifest_data = json.loads(manifest_path.read_text(encoding="utf-8"))

    async with AsyncSessionLocal() as db:
        # 1. Upsert the 14 DK life-scene chapters (book_source="dk_10000")
        ch_upserted = 0
        for item in chapters_data:
            row = await db.get(Chapter, item["id"])
            if row is None:
                row = Chapter(id=item["id"])
                db.add(row)
            row.order_num = int(item["order"])
            row.book_source = "dk_10000"
            row.title_zh = item["titleZh"]
            row.title_en = item["titleEn"]
            row.subtitle_genre = item["subtitleGenre"]
            row.cover_scene_key = item.get("coverSceneKey") or "ch01_polar_camp"
            row.recommended_genres_json = list(item.get("recommendedGenres") or ["sitcom", "mystery"])
            row.theme_accent = item.get("themeAccent") or "#007AFF"
            row.playable = bool(item.get("playable", True))
            ch_upserted += 1
        await db.commit()

        # 2. Collect all official IELTS lemmas so we guarantee zero IELTS overlap
        ielts_ch_ids = set(
            (await db.scalars(select(Chapter.id).where(Chapter.book_source == "ielts_22"))).all()
        )
        ielts_lemmas = {
            lem.strip().lower()
            for lem in (
                await db.scalars(
                    select(VocabWord.lemma).where(
                        VocabWord.owner_user_id.is_(None),
                        VocabWord.chapter_id.in_(ielts_ch_ids),
                    )
                )
            ).all()
        }

        # 3. Upsert DK extra VocabWord rows
        word_upserted = 0
        word_skipped_ielts = 0
        valid_dk_word_ids: set[str] = set()

        for item in vocab_data:
            lemma_low = str(item["lemma"]).strip().lower()
            if not lemma_low or lemma_low in ielts_lemmas:
                word_skipped_ielts += 1
                continue
            wid = item["id"]
            row = await db.get(VocabWord, wid)
            if row is None:
                row = VocabWord(id=wid)
                db.add(row)
            row.chapter_id = item["chapterId"]
            row.owner_user_id = None
            row.lemma = lemma_low
            row.phonetic_uk = item.get("phoneticUK") or ""
            row.phonetic_us = item.get("phoneticUS")
            row.pos = item.get("pos") or "n."
            row.core_meaning_zh = item["coreMeaningZh"]
            row.english_cue = item["englishCue"]
            row.etymology_hint = item.get("etymologyHint")
            row.ielts_synonyms_json = list(item.get("ieltsSynonyms") or [])
            row.collocations_json = list(item.get("collocations") or [])
            row.band_level = float(item.get("bandLevel") or 6.0)
            valid_dk_word_ids.add(wid)
            word_upserted += 1
        await db.commit()

        # 4. Upsert DK extra WordVisualAsset rows
        vis_upserted = 0
        spots = 0
        plates = 0
        for wid, item in manifest_data.items():
            if wid not in valid_dk_word_ids:
                continue
            row = await db.get(WordVisualAsset, wid)
            if row is None:
                row = WordVisualAsset(word_id=wid)
                db.add(row)
            row.kind = item["kind"]
            row.image_url = item["imageUrl"]
            row.plate_url = item["plateUrl"]
            row.dk_title = item.get("dkTitle")
            row.dk_page = item.get("dkPage")
            row.svg_markup = ""
            row.mnemonic_caption = ""
            row.scene_concept = item.get("dkTitle") or "DK Illustrated Dictionary"
            row.provider = "dk_book"
            vis_upserted += 1
            if item["kind"] == "dk_spot":
                spots += 1
            else:
                plates += 1
        await db.commit()

        print(
            f"DK_BOOKSHELF_IMPORT_DONE: chapters={ch_upserted}, "
            f"words={word_upserted} (skipped_ielts_overlap={word_skipped_ielts}), "
            f"visuals={vis_upserted} (dk_spot={spots}, dk_plate={plates})"
        )


if __name__ == "__main__":
    asyncio.run(main())
