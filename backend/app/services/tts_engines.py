from __future__ import annotations

from typing import Protocol
import edge_tts
import httpx

from app.core.config import get_settings

VOICE_PRESETS: dict[tuple[str, str], dict[str, str]] = {
    ("en-GB", "female"): {
        "voiceName": "en-GB-SoniaNeural",
        "labelZh": "标准英音 · 女声 (Sonia)",
        "accent": "en-GB",
        "gender": "female",
    },
    ("en-GB", "male"): {
        "voiceName": "en-GB-RyanNeural",
        "labelZh": "标准英音 · 男声 (Ryan)",
        "accent": "en-GB",
        "gender": "male",
    },
    ("en-US", "female"): {
        "voiceName": "en-US-JennyNeural",
        "labelZh": "标准美音 · 女声 (Jenny)",
        "accent": "en-US",
        "gender": "female",
    },
    ("en-US", "male"): {
        "voiceName": "en-US-GuyNeural",
        "labelZh": "标准美音 · 男声 (Guy)",
        "accent": "en-US",
        "gender": "male",
    },
}


def resolve_voice_name(accent: str, voice_gender: str) -> str:
    a = "en-US" if accent == "en-US" else "en-GB"
    g = "male" if voice_gender == "male" else "female"
    return VOICE_PRESETS[(a, g)]["voiceName"]


def rate_to_edge_percent(rate: float) -> str:
    clamped = max(0.75, min(1.25, rate))
    pct = round((clamped - 1.0) * 100)
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


class ITtsEngine(Protocol):
    name: str

    async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes: ...


class EdgeTtsEngine:
    """Free Microsoft Neural TTS via edge-tts (zero API key, natural IELTS British/US voices)."""

    name = "edge"

    async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
        comm = edge_tts.Communicate(
            text=text,
            voice=voice,
            rate=rate_to_edge_percent(rate),
        )
        buf = bytearray()
        async for chunk in comm.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                buf.extend(chunk["data"])
        if len(buf) < 128:
            raise RuntimeError("Edge TTS returned empty audio stream.")
        return bytes(buf)


class BailianCompatTtsEngine:
    """Optional pluggable OpenAI-compatible / Aliyun Bailian TTS endpoint."""

    name = "bailian"

    async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
        settings = get_settings()
        if not settings.llm_api_key.strip():
            raise RuntimeError("TTS_PROVIDER=bailian requires LLM_API_KEY configured.")
        endpoint = settings.llm_base_url.rstrip("/") + "/audio/speech"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                endpoint,
                headers={
                    "Authorization": f"Bearer {settings.llm_api_key.strip()}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": "cosyvoice-v1",
                    "voice": voice,
                    "input": text,
                    "speed": max(0.75, min(1.25, rate)),
                    "response_format": "mp3",
                },
            )
        if resp.status_code >= 400 or len(resp.content) < 128:
            raise RuntimeError(f"Bailian TTS HTTP {resp.status_code}")
        return resp.content


_engine_override: ITtsEngine | None = None


def set_tts_engine_override(engine: ITtsEngine | None) -> None:
    global _engine_override
    _engine_override = engine


def get_tts_engine() -> ITtsEngine:
    if _engine_override is not None:
        return _engine_override
    provider = get_settings().tts_provider.strip().lower()
    if provider == "bailian":
        return BailianCompatTtsEngine()
    return EdgeTtsEngine()
