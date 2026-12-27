from __future__ import annotations

import io
import os
import tempfile
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from PIL import Image

# Configure isolated temporary SQLite database before importing app
_tmp_dir = tempfile.mkdtemp(prefix="lexiquest_test_")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_tmp_dir}/test.db"
os.environ["MEDIA_ROOT"] = os.path.join(_tmp_dir, "media")
os.environ["REGISTRATION_MODE"] = "invite_only"
os.environ["INVITE_CODES"] = "TESTINVITE"
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = "AdminPass99!"
os.environ["DEFAULT_DAILY_AI_LIMIT"] = "0"

from app.core.config import get_settings  # noqa: E402
get_settings.cache_clear()

from app.core.database import AsyncSessionLocal, Base, engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models.entities import Chapter, Episode, SceneAsset, VocabWord  # noqa: E402
from app.services.auth_service import ensure_initial_admin  # noqa: E402
from app.validators.script_validator import validate_episode_script  # noqa: E402

SAMPLE_SCRIPT = {
    "schemaVersion": "1.0",
    "id": "ep_test_polar",
    "chapterId": "ch01_nature_geography",
    "source": "builtin",
    "genre": "survival",
    "title": "Test Polar Survival",
    "subtitle": "Ch.01",
    "estimatedMinutes": 3,
    "targetWordIds": ["w_deplete", "w_hazardous"],
    "reviewWordIds": [],
    "entryNodeId": "n1",
    "nodes": {
        "n1": {
            "id": "n1",
            "type": "narration",
            "beats": [
                {
                    "id": "b1",
                    "sceneKey": "ch01_polar_camp",
                    "text": {
                        "bilingualMixed": "燃料正在 {{v:w_deplete|depleting}}。",
                        "englishFull": "Fuel is {{v:w_deplete|depleting}}.",
                    },
                }
            ],
            "nextNodeId": "c1",
        },
        "c1": {
            "id": "c1",
            "type": "choice",
            "challengeKind": "synonym_puzzle",
            "prompt": {
                "bilingualMixed": "选出危险的同义词",
                "englishFull": "Pick the synonym for dangerous",
            },
            "options": [
                {
                    "id": "o1",
                    "linkedWordId": "w_hazardous",
                    "label": {
                        "bilingualMixed": "{{v:w_hazardous|hazardous}}",
                        "englishFull": "{{v:w_hazardous|hazardous}}",
                    },
                    "outcome": "optimal",
                    "feedback": {
                        "bilingualMixed": "精准！",
                        "englishFull": "Spot-on!",
                    },
                    "nextNodeId": "end1",
                },
                {
                    "id": "o2",
                    "linkedWordId": "w_deplete",
                    "label": {
                        "bilingualMixed": "{{v:w_deplete|deplete}}",
                        "englishFull": "{{v:w_deplete|deplete}}",
                    },
                    "outcome": "trap",
                    "feedback": {
                        "bilingualMixed": "不对",
                        "englishFull": "Not quite",
                    },
                    "nextNodeId": "end1",
                },
            ],
        },
        "end1": {
            "id": "end1",
            "type": "ending",
            "endingTitle": "Victory",
            "endingRank": "S",
            "epilogue": {
                "bilingualMixed": "通关成功",
                "englishFull": "Mission complete",
            },
        },
    },
}


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        await ensure_initial_admin(db)
        db.add(
            Chapter(
                id="ch01_nature_geography",
                order_num=1,
                title_zh="自然地理",
                title_en="Nature & Geography",
                subtitle_genre="极地求生",
                cover_scene_key="ch01_polar_camp",
                recommended_genres_json=["survival"],
                theme_accent="#10B981",
                playable=True,
            )
        )
        db.add(
            SceneAsset(
                key="ch01_polar_camp",
                chapter_id="ch01_nature_geography",
                media_url="/media/scenes/ch01_polar_camp.webp",
                prompt_summary="Arctic tent under aurora",
                mood_affinity="neutral",
                fallback_gradient="linear-gradient(#111,#000)",
            )
        )
        db.add(
            VocabWord(
                id="w_deplete",
                chapter_id="ch01_nature_geography",
                lemma="deplete",
                phonetic_uk="/dɪˈpliːt/",
                pos="v.",
                core_meaning_zh="耗尽",
                english_cue="Use up a vital reserve",
                ielts_synonyms_json=["exhaust", "drain"],
                collocations_json=["deplete resources"],
                band_level=7.0,
            )
        )
        db.add(
            VocabWord(
                id="w_hazardous",
                chapter_id="ch01_nature_geography",
                lemma="hazardous",
                phonetic_uk="/ˈhæzədəs/",
                pos="adj.",
                core_meaning_zh="极其危险的",
                english_cue="Involving serious risk",
                ielts_synonyms_json=["perilous", "risky"],
                collocations_json=["hazardous waste"],
                band_level=6.5,
            )
        )
        db.add(
            Episode(
                id=SAMPLE_SCRIPT["id"],
                chapter_id="ch01_nature_geography",
                source="builtin",
                visibility="public",
                genre="survival",
                title=SAMPLE_SCRIPT["title"],
                subtitle=SAMPLE_SCRIPT["subtitle"],
                estimated_minutes=3,
                target_word_ids_json=SAMPLE_SCRIPT["targetWordIds"],
                review_word_ids_json=[],
                script_json=SAMPLE_SCRIPT,
            )
        )
        await db.commit()

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.mark.asyncio
async def test_health_and_catalog_bootstrap(client: AsyncClient):
    r = await client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    boot = await client.get("/api/v1/catalog/bootstrap")
    assert boot.status_code == 200
    body = boot.json()
    assert len(body["chapters"]) == 1
    assert body["chapters"][0]["wordCount"] == 2
    assert body["registrationMode"] == "invite_only"


@pytest.mark.asyncio
async def test_auth_register_invite_refresh_and_sync(client: AsyncClient):
    # Reject missing invite code
    bad = await client.post(
        "/api/v1/auth/register",
        json={"username": "alice", "password": "secret123"},
    )
    assert bad.status_code == 403
    assert bad.json()["error"]["code"] == "INVALID_INVITE_CODE"

    # Register with valid invite code
    reg = await client.post(
        "/api/v1/auth/register",
        json={"username": "alice", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    assert reg.status_code == 200
    tokens = reg.json()
    assert tokens["user"]["quota"]["unlimited"] is True
    access = tokens["accessToken"]
    refresh = tokens["refreshToken"]

    # Rotate refresh token; old refresh token must fail
    ref = await client.post("/api/v1/auth/refresh", json={"refreshToken": refresh})
    assert ref.status_code == 200
    new_access = ref.json()["accessToken"]
    replay = await client.post("/api/v1/auth/refresh", json={"refreshToken": refresh})
    assert replay.status_code == 401

    # Delta sync push & pull
    headers = {"Authorization": f"Bearer {new_access}"}
    sync1 = await client.post(
        "/api/v1/sync/delta",
        headers=headers,
        json={
            "sinceCursor": None,
            "wordProgressChanges": [
                {
                    "wordId": "w_deplete",
                    "status": "review",
                    "stability": 2.5,
                    "difficulty": 4.8,
                    "reps": 1,
                    "lapses": 0,
                    "dueAt": 1800000000000,
                    "lastReviewedAt": 1750000000000,
                }
            ],
            "completedEpisodes": [
                {"episodeId": "ep_test_polar", "bestRank": "S", "bestAccuracy": 100, "playCount": 1}
            ],
            "stats": {
                "xp": 180,
                "streakDays": 2,
                "lastActiveDate": "2026-12-27",
                "dailyWordsReviewed": 8,
                "dailyGoalWords": 8,
                "completedEpisodeIds": ["ep_test_polar"],
            },
        },
    )
    assert sync1.status_code == 200
    sbody = sync1.json()
    assert sbody["stats"]["xp"] == 180
    assert "ep_test_polar" in sbody["completedEpisodeIds"]
    assert any(w["wordId"] == "w_deplete" for w in sbody["wordProgress"])

    # Older timestamp should NOT overwrite newer progress
    sync_older = await client.post(
        "/api/v1/sync/delta",
        headers=headers,
        json={
            "sinceCursor": None,
            "wordProgressChanges": [
                {
                    "wordId": "w_deplete",
                    "status": "learning",
                    "stability": 0.4,
                    "difficulty": 7.0,
                    "reps": 0,
                    "lapses": 1,
                    "dueAt": 1700000000000,
                    "lastReviewedAt": 1700000000000,
                }
            ],
        },
    )
    assert sync_older.status_code == 200
    deplete_row = next(w for w in sync_older.json()["wordProgress"] if w["wordId"] == "w_deplete")
    assert deplete_row["status"] == "review"


@pytest.mark.asyncio
async def test_gloss_and_admin_scene_upload(client: AsyncClient):
    # Gloss lookup against official IELTS table with inflection
    g = await client.get("/api/v1/gloss/depleting")
    assert g.status_code == 200
    assert g.json()["source"] == "ielts_bank"
    assert g.json()["lemma"] == "deplete"

    # Admin login & WebP scene upload
    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    assert adm.status_code == 200
    adm_headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

    img = Image.new("RGB", (1600, 900), color=(20, 30, 50))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    up = await client.post(
        "/api/v1/admin/scenes/upload",
        headers=adm_headers,
        data={
            "key": "ch01_test_upload",
            "chapterId": "ch01_nature_geography",
            "promptSummary": "Uploaded test scene",
            "moodAffinity": "tense",
        },
        files={"file": ("scene.png", buf.getvalue(), "image/png")},
    )
    assert up.status_code == 200
    assert up.json()["url"].endswith("/scenes/ch01_test_upload.webp")


def test_python_script_validator():
    res = validate_episode_script(SAMPLE_SCRIPT, {"w_deplete", "w_hazardous"}, {"ch01_polar_camp"})
    assert res.valid is True
    assert res.errors == []

    # Reject English-polluted bilingualMixed (like lazy LLM output outside {{v:...}})
    polluted = {
        **SAMPLE_SCRIPT,
        "nodes": {
            **SAMPLE_SCRIPT["nodes"],
            "n1": {
                **SAMPLE_SCRIPT["nodes"]["n1"],
                "beats": [
                    {
                        "id": "b1",
                        "sceneKey": "ch01_polar_camp",
                        "text": {
                            "bilingualMixed": "聚光灯扫过——{{v:w_deplete|depleting}} swarmed like seagulls after chips and disaster.",
                            "englishFull": "Fuel is {{v:w_deplete|depleting}}.",
                        },
                    }
                ],
            },
        },
    }
    res_polluted = validate_episode_script(polluted, {"w_deplete", "w_hazardous"}, {"ch01_polar_camp"})
    assert res_polluted.valid is False
    assert any("untranslated plain English" in e for e in res_polluted.errors)

    broken = dict(SAMPLE_SCRIPT, nodes={"n1": {"id": "n1", "type": "narration", "beats": [{"id": "b1", "text": {"bilingualMixed": "a", "englishFull": "a"}}], "nextNodeId": "n1"}})
    res_bad = validate_episode_script(broken)
    assert res_bad.valid is False


@pytest.mark.asyncio
async def test_tts_audio_stream_cache_and_guard(client: AsyncClient):
    from app.services.tts_engines import set_tts_engine_override

    class FakeTtsEngine:
        name = "mock-edge"
        calls = 0

        async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
            self.calls += 1
            return b"ID3" + (b"\x00" * 512) + text.encode("utf-8")

    fake = FakeTtsEngine()
    set_tts_engine_override(fake)
    try:
        v = await client.get("/api/v1/tts/voices")
        assert v.status_code == 200
        assert v.json()["online"] is True
        assert len(v.json()["voices"]) == 4

        # Anti-abuse: reject Chinese-only text
        bad = await client.get("/api/v1/tts/audio", params={"text": "这是一大段用于测试防白嫖限制的纯中文句子", "kind": "sentence"})
        assert bad.status_code == 400
        assert bad.json()["error"]["code"] == "TTS_ENGLISH_ONLY"

        # First synthesis = MISS, second call = HIT without invoking upstream again
        r1 = await client.get("/api/v1/tts/audio", params={"text": "deplete", "kind": "word", "accent": "en-GB"})
        assert r1.status_code == 200
        assert r1.headers["content-type"].startswith("audio/mpeg")
        assert r1.headers.get("x-lexi-audio-cache") == "MISS"
        assert fake.calls == 1

        r2 = await client.get("/api/v1/tts/audio", params={"text": "deplete", "kind": "word", "accent": "en-GB"})
        assert r2.status_code == 200
        assert r2.headers.get("x-lexi-audio-cache") == "HIT"
        assert fake.calls == 1

        # Prewarm returns direct static /media/audio/... URLs
        pw = await client.post(
            "/api/v1/tts/prewarm",
            json={"items": [{"text": "deplete", "kind": "word"}, {"text": "Fuel is {{v:w_deplete|depleting}}.", "kind": "sentence"}]},
        )
        assert pw.status_code == 200
        urls = pw.json()["urls"]
        assert urls["deplete"].endswith("/audio/words/en-GB_female/deplete.mp3")
        assert urls["Fuel is {{v:w_deplete|depleting}}."].startswith("/media/audio/sentences/")
    finally:
        set_tts_engine_override(None)


@pytest.mark.asyncio
async def test_dk_and_wanx_word_visual_cache(client: AsyncClient, monkeypatch):
    from app.services import word_visual_service

    calls = 0

    async def fake_plan(word):
        nonlocal calls
        calls += 1
        return {
            "sceneConcept": "Melting ice shrinking into puddles",
            "mnemonicCaption": "冰块融化缩水成水洼 → 逐步耗尽",
            "imagePrompt": "DK illustrated visual dictionary flat gouache spot illustration of melting ice, white background, no text",
        }

    async def fake_t2i(prompt: str) -> bytes:
        img = Image.new("RGB", (768, 512), color=(255, 255, 255))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    monkeypatch.setattr(word_visual_service, "plan_visual_concept", fake_plan)
    monkeypatch.setattr(word_visual_service, "synthesize_dk_style_image_bytes", fake_t2i)

    # Initially missing
    g0 = await client.get("/api/v1/words/w_deplete/visual")
    assert g0.status_code == 200
    assert g0.json()["status"] == "missing"

    # Generate on demand via mocked wan2.2-t2i-flash & persist WebP
    g1 = await client.post("/api/v1/words/w_deplete/visual/generate")
    assert g1.status_code == 200
    body1 = g1.json()
    assert body1["status"] == "ready"
    assert body1["kind"] == "wanx_dk"
    assert body1["imageUrl"] == "/media/words/w_deplete.webp"
    assert "逐步耗尽" in body1["mnemonicCaption"]
    assert calls == 1

    # Second call & prewarm reuse cache without invoking upstream again
    pw = await client.post("/api/v1/words/visuals/prewarm", json={"wordIds": ["w_deplete", "w_hazardous"]})
    assert pw.status_code == 200
    vis = pw.json()["visuals"]
    assert vis["w_deplete"]["status"] == "ready"
    assert vis["w_hazardous"]["status"] == "ready"
    assert vis["w_hazardous"]["imageUrl"] == "/media/words/w_hazardous.webp"
    assert calls == 2


@pytest.mark.asyncio
async def test_lookup_and_add_new_word_to_db(client: AsyncClient, monkeypatch):
    from app.services import word_lookup_service

    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

    async def fake_llm(raw_word: str, chapter_ids: list[str]):
        return {
            "lemma": "ephemeral",
            "phoneticUK": "/ɪˈfem.ər.əl/",
            "phoneticUS": "/ɪˈfem.ər.əl/",
            "pos": "adj.",
            "coreMeaningZh": "短暂的；转瞬即逝的",
            "englishCue": "Lasting for a very short period of time like morning dew.",
            "etymologyHint": "epi(在…上) + hemera(一天) → 朝生暮死",
            "ieltsSynonyms": ["fleeting", "transient", "short-lived"],
            "collocations": ["ephemeral beauty", "ephemeral trend"],
            "bandLevel": 7.5,
            "suggestedChapterId": chapter_ids[0],
        }

    monkeypatch.setattr(word_lookup_service, "generate_word_card_via_llm", fake_llm)

    r1 = await client.post(
        "/api/v1/words/lookup-and-add",
        headers=headers,
        json={"word": "ephemeral", "chapterId": "ch01_nature_geography"},
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["created"] is True
    assert d1["word"]["lemma"] == "ephemeral"
    assert "短暂的" in d1["word"]["coreMeaningZh"]
    assert "fleeting" in d1["word"]["ieltsSynonyms"]

    # Second call returns existing record idempotently
    r2 = await client.post(
        "/api/v1/words/lookup-and-add",
        headers=headers,
        json={"word": "ephemeral"},
    )
    assert r2.status_code == 200
    assert r2.json()["created"] is False
    assert r2.json()["word"]["id"] == d1["word"]["id"]


@pytest.mark.asyncio
async def test_dual_bookshelf_search_and_dk_gloss_visual(client: AsyncClient):
    from app.models.entities import WordVisualAsset

    async with AsyncSessionLocal() as db:
        db.add(
            Chapter(
                id="dk06_food",
                order_num=106,
                book_source="dk_10000",
                title_zh="美食与餐饮",
                title_en="Food & Dining",
                subtitle_genre="食材果蔬与餐厅点单",
                cover_scene_key="ch01_polar_camp",
                recommended_genres_json=["sitcom"],
                theme_accent="#34C759",
                playable=True,
            )
        )
        db.add(
            VocabWord(
                id="w_dk_broccoli",
                chapter_id="dk06_food",
                lemma="broccoli",
                phonetic_uk="",
                pos="n.",
                core_meaning_zh="西蓝花",
                english_cue="DK visual scene vocabulary (美食与餐饮)",
                ielts_synonyms_json=[],
                collocations_json=[],
                band_level=6.0,
            )
        )
        db.add(
            WordVisualAsset(
                word_id="w_dk_broccoli",
                kind="dk_spot",
                image_url="/media/dk/spots/w_dk_broccoli.webp",
                plate_url="/media/dk/plates/p122.webp",
                dk_title="DK 058 · 蔬菜",
                dk_page=122,
                svg_markup="",
                mnemonic_caption="",
                scene_concept="DK 058 · 蔬菜",
                provider="dk_book",
            )
        )
        await db.commit()

    # 1. Bootstrap reports bookSource cleanly for both shelves
    boot = await client.get("/api/v1/catalog/bootstrap")
    assert boot.status_code == 200
    ch_map = {c["id"]: c for c in boot.json()["chapters"]}
    assert ch_map["ch01_nature_geography"]["bookSource"] == "ielts_22"
    assert ch_map["dk06_food"]["bookSource"] == "dk_10000"
    assert ch_map["dk06_food"]["wordCount"] == 1

    # 2. Server-side search stays strictly isolated by ?book=
    r_dk = await client.get("/api/v1/words", params={"book": "dk_10000", "q": "broc"})
    assert r_dk.status_code == 200
    assert [w["lemma"] for w in r_dk.json()] == ["broccoli"]

    r_ielts = await client.get("/api/v1/words", params={"book": "ielts_22", "q": "broc"})
    assert r_ielts.status_code == 200
    assert r_ielts.json() == []

    # 3. QuickGloss shares DK bank + DK visual automatically during IELTS reading
    g = await client.get("/api/v1/gloss/broccoli")
    assert g.status_code == 200
    gb = g.json()
    assert gb["source"] == "dk_bank"
    assert gb["zh"] == "西蓝花"
    assert gb["visual"]["status"] == "ready"
    assert gb["visual"]["kind"] == "dk_spot"
    assert gb["visual"]["imageUrl"] == "/media/dk/spots/w_dk_broccoli.webp"
    assert gb["visual"]["plateUrl"] == "/media/dk/plates/p122.webp"
