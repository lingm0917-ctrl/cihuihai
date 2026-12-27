from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

from sqlalchemy import delete, select, text

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.main import _ensure_schema_columns
from app.models.entities import VocabWord, WordVisualAsset
from app.services.word_visual_service import prewarm_builtin_word_visuals


async def main() -> None:
    settings = get_settings()
    manifest_path = settings.media_path / "dk" / "dk_manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Missing DK manifest at {manifest_path}")

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_columns(conn)

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    print(f"Loaded DK manifest with {len(manifest)} entries from {manifest_path}")

    async with AsyncSessionLocal() as db:
        # 1. Remove legacy crude LLM SVG entries so every word gets DK or Wanx DK-style artwork
        del_res = await db.execute(delete(WordVisualAsset).where(WordVisualAsset.provider == "qwen-svg"))
        print(f"Removed {del_res.rowcount} legacy qwen-svg rows.")

        # 2. Fetch valid existing VocabWord IDs so FK constraints are 100% honored
        valid_words = {
            w.id: w for w in (await db.scalars(select(VocabWord))).all()
        }

        upserted = 0
        spots = 0
        plates = 0
        skipped = 0

        for wid, item in manifest.items():
            if wid not in valid_words:
                skipped += 1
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
            upserted += 1
            if item["kind"] == "dk_spot":
                spots += 1
            else:
                plates += 1

        await db.commit()
        print(f"DK visual import complete: upserted={upserted} (dk_spot={spots}, dk_plate={plates}, skipped={skipped})")

        # 3. Prewarm remaining built-in episode words with Bailian wan2.2-t2i-flash DK-style flat gouache
        summary = await prewarm_builtin_word_visuals(db)
        print("Built-in Wanx DK-style visual prewarm summary:", summary)


if __name__ == "__main__":
    asyncio.run(main())
