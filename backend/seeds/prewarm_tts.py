from __future__ import annotations

import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.core.database import AsyncSessionLocal, Base, engine
from app.services.tts_service import prewarm_builtin_episodes_audio


async def main() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        summary = await prewarm_builtin_episodes_audio(db, accent="en-GB", voice_gender="female")
    print("Prewarm summary (en-GB female):", summary)


if __name__ == "__main__":
    asyncio.run(main())
