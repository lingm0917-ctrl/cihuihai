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
os.environ["DEFAULT_MONTHLY_AI_LIMIT"] = "0"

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

        # Prewarm requires login; with auth it returns direct static /media/audio/... URLs
        adm = await client.post(
            "/api/v1/auth/login",
            json={"identifier": "admin", "password": "AdminPass99!"},
        )
        adm_headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

        unauth_pw = await client.post(
            "/api/v1/tts/prewarm",
            json={"items": [{"text": "deplete", "kind": "word"}]},
        )
        assert unauth_pw.status_code == 401

        pw = await client.post(
            "/api/v1/tts/prewarm",
            headers=adm_headers,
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

    # Unauthenticated visual/generate must be rejected with 401
    unauth = await client.post("/api/v1/words/w_deplete/visual/generate")
    assert unauth.status_code == 401

    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    adm_headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

    # Generate on demand via mocked wan2.2-t2i-flash & persist WebP
    g1 = await client.post("/api/v1/words/w_deplete/visual/generate", headers=adm_headers)
    assert g1.status_code == 200
    body1 = g1.json()
    assert body1["status"] == "ready"
    assert body1["kind"] == "wanx_dk"
    assert body1["imageUrl"] == "/media/words/w_deplete.webp"
    assert "逐步耗尽" in body1["mnemonicCaption"]
    assert calls == 1

    # Default prewarm (generate=False) is read-only and does NOT generate uncached w_hazardous
    ro_pw = await client.post(
        "/api/v1/words/visuals/prewarm",
        json={"wordIds": ["w_deplete", "w_hazardous"]},
    )
    assert ro_pw.status_code == 200
    assert ro_pw.json()["visuals"]["w_deplete"]["status"] == "ready"
    assert ro_pw.json()["visuals"]["w_hazardous"]["status"] == "missing"
    assert calls == 1

    # Authenticated prewarm with generate=True reuses cache & generates missing
    pw = await client.post(
        "/api/v1/words/visuals/prewarm",
        headers=adm_headers,
        json={"wordIds": ["w_deplete", "w_hazardous"], "generate": True},
    )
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


# ==================== Public Beta Hardening Regression Tests ====================


@pytest.mark.asyncio
async def test_unauthenticated_paid_endpoints_rejected_401(client: AsyncClient):
    from app.services.tts_engines import set_tts_engine_override

    class FakeTts:
        name = "mock-edge"

        async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
            return b"ID3" + (b"\x00" * 512) + text.encode("utf-8")

    set_tts_engine_override(FakeTts())
    try:
        # 1. Visual generation requires login
        r_vis = await client.post("/api/v1/words/w_deplete/visual/generate")
        assert r_vis.status_code == 401

        # 2. Visual prewarm with generate=True requires login
        r_pre = await client.post(
            "/api/v1/words/visuals/prewarm",
            json={"wordIds": ["w_deplete"], "generate": True},
        )
        assert r_pre.status_code == 401

        # 3. TTS prewarm requires login
        r_tts_pre = await client.post(
            "/api/v1/tts/prewarm",
            json={"items": [{"text": "deplete", "kind": "word"}]},
        )
        assert r_tts_pre.status_code == 401

        # 4. Unauthenticated GET /tts/audio for non-official word & non-public sentence -> 401
        r_tts_word = await client.get(
            "/api/v1/tts/audio",
            params={"text": "unlistedrandomwordxyz", "kind": "word"},
        )
        assert r_tts_word.status_code == 401

        r_tts_sent = await client.get(
            "/api/v1/tts/audio",
            params={"text": "This arbitrary unauthorized sentence is not in any public script.", "kind": "sentence"},
        )
        assert r_tts_sent.status_code == 401
    finally:
        set_tts_engine_override(None)


@pytest.mark.asyncio
async def test_visual_daily_quota_cache_admin_and_global_circuit_breaker(
    client: AsyncClient, monkeypatch
):
    from sqlalchemy import func, select
    from app.core.deps import auth_rate_limiter
    from app.models.entities import AiUsageLog
    from app.services import word_visual_service

    auth_rate_limiter.reset()

    # Seed 8 distinct official words for visual quota verification
    seed_ids = [f"w_vq_{i}" for i in range(1, 9)]
    async with AsyncSessionLocal() as db:
        for wid in seed_ids:
            if await db.get(VocabWord, wid) is None:
                db.add(
                    VocabWord(
                        id=wid,
                        chapter_id="ch01_nature_geography",
                        lemma=f"vword{wid[-1]}",
                        phonetic_uk="",
                        pos="n.",
                        core_meaning_zh=f"测试配图词 {wid[-1]}",
                        english_cue="Visual quota test word",
                        ielts_synonyms_json=[],
                        collocations_json=[],
                        band_level=6.5,
                    )
                )
        await db.commit()

    gen_calls = 0

    async def fake_plan(word):
        nonlocal gen_calls
        gen_calls += 1
        return {
            "sceneConcept": f"Concept for {word.lemma}",
            "mnemonicCaption": f"配图联想 {word.lemma}",
            "imagePrompt": f"DK style gouache illustration of {word.lemma}, white background, no text",
        }

    async def fake_t2i(prompt: str) -> bytes:
        img = Image.new("RGB", (640, 440), color=(255, 255, 255))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    monkeypatch.setattr(word_visual_service, "plan_visual_concept", fake_plan)
    monkeypatch.setattr(word_visual_service, "synthesize_dk_style_image_bytes", fake_t2i)

    # Register normal user (daily_visual_limit defaults to 5)
    reg = await client.post(
        "/api/v1/auth/register",
        json={"username": "vis_user", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    assert reg.status_code == 200
    user_id = reg.json()["user"]["id"]
    assert reg.json()["user"]["quota"]["dailyVisualLimit"] == 5
    user_headers = {"Authorization": f"Bearer {reg.json()['accessToken']}"}

    # 1. Generate 5 different visuals -> all succeed and log AiUsageLog(action="visual")
    for wid in seed_ids[:5]:
        r = await client.post(f"/api/v1/words/{wid}/visual/generate", headers=user_headers)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "ready"
    assert gen_calls == 5

    async with AsyncSessionLocal() as db:
        cnt = await db.scalar(
            select(func.count(AiUsageLog.id)).where(
                AiUsageLog.user_id == user_id,
                AiUsageLog.action == "visual",
                AiUsageLog.status == "succeeded",
            )
        )
        assert int(cnt or 0) == 5

    # 2. 6th distinct word exceeds user daily limit -> 429 VISUAL_QUOTA_EXCEEDED
    r6 = await client.post(f"/api/v1/words/{seed_ids[5]}/visual/generate", headers=user_headers)
    assert r6.status_code == 429
    assert r6.json()["error"]["code"] == "VISUAL_QUOTA_EXCEEDED"
    assert gen_calls == 5

    # 3. Repeated request for an already-cached word -> 200 and does NOT consume quota
    r_cached = await client.post(f"/api/v1/words/{seed_ids[0]}/visual/generate", headers=user_headers)
    assert r_cached.status_code == 200
    assert r_cached.json()["status"] == "ready"
    assert gen_calls == 5

    # 4. Admin is exempt from 5/day user limit -> succeeds on 6th word
    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    adm_headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}
    r_adm = await client.post(f"/api/v1/words/{seed_ids[5]}/visual/generate", headers=adm_headers)
    assert r_adm.status_code == 200
    assert gen_calls == 6

    # 5. Global daily visual circuit breaker -> 429 GLOBAL_BUDGET_EXCEEDED
    settings_obj = get_settings()
    monkeypatch.setattr(settings_obj, "global_daily_visual_calls", 6)
    r_global = await client.post(f"/api/v1/words/{seed_ids[6]}/visual/generate", headers=adm_headers)
    assert r_global.status_code == 429
    assert r_global.json()["error"]["code"] == "GLOBAL_BUDGET_EXCEEDED"
    assert gen_calls == 6


@pytest.mark.asyncio
async def test_lookup_quota_logging_and_tts_lru_evicts_non_official_words(
    client: AsyncClient, monkeypatch
):
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import func, select
    from app.api.v1.visuals import lookup_limiter
    from app.core.deps import auth_rate_limiter
    from app.models.entities import AiUsageLog, AudioAsset
    from app.services import tts_service, word_lookup_service
    from app.services.tts_engines import set_tts_engine_override

    auth_rate_limiter.reset()
    lookup_limiter.reset()

    reg = await client.post(
        "/api/v1/auth/register",
        json={"username": "lookup_user", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    assert reg.status_code == 200
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {reg.json()['accessToken']}"}

    async def fake_llm(raw_word: str, chapter_ids: list[str]):
        return {
            "lemma": raw_word.lower(),
            "phoneticUK": "/test/",
            "pos": "adj.",
            "coreMeaningZh": f"测试词义 {raw_word}",
            "englishCue": f"Cue for {raw_word}",
            "ieltsSynonyms": [],
            "collocations": [],
            "bandLevel": 7.0,
            "suggestedChapterId": chapter_ids[0],
        }

    monkeypatch.setattr(word_lookup_service, "generate_word_card_via_llm", fake_llm)
    settings_obj = get_settings()
    monkeypatch.setattr(settings_obj, "default_daily_lookup_limit", 2)

    for w in ("lucid", "candid"):
        r = await client.post(
            "/api/v1/words/lookup-and-add",
            headers=headers,
            json={"word": w, "chapterId": "ch01_nature_geography"},
        )
        assert r.status_code == 200
        assert r.json()["created"] is True

    # Verify AiUsageLog(action="lookup") recorded
    async with AsyncSessionLocal() as db:
        lookup_logs = await db.scalar(
            select(func.count(AiUsageLog.id)).where(
                AiUsageLog.user_id == uid,
                AiUsageLog.action == "lookup",
                AiUsageLog.status == "succeeded",
            )
        )
        assert int(lookup_logs or 0) == 2

    # 3rd lookup exceeds daily limit -> 429 LOOKUP_QUOTA_EXCEEDED
    r3 = await client.post(
        "/api/v1/words/lookup-and-add",
        headers=headers,
        json={"word": "frugal", "chapterId": "ch01_nature_geography"},
    )
    assert r3.status_code == 429
    assert r3.json()["error"]["code"] == "LOOKUP_QUOTA_EXCEEDED"

    # TTS LRU eviction test: evicts non-official kind="word" files when exceeding max cache bytes,
    # while keeping official standard-rate word ("deplete") intact
    class BigFakeTts:
        name = "mock-edge"

        async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
            return b"ID3" + (b"\x01" * 4096) + text.encode("utf-8")

    set_tts_engine_override(BigFakeTts())
    try:
        r_off = await client.get(
            "/api/v1/tts/audio",
            headers=headers,
            params={"text": "hazardous", "kind": "word", "accent": "en-GB", "rate": 0.95},
        )
        assert r_off.status_code == 200

        r_spam = await client.get(
            "/api/v1/tts/audio",
            headers=headers,
            params={"text": "zxqspamword", "kind": "word", "accent": "en-GB", "rate": 0.95},
        )
        assert r_spam.status_code == 200

        # Force zxqspamword to look older so LRU selects it first, and prune with tight byte cap
        async with AsyncSessionLocal() as db:
            spam_row = await db.scalar(
                select(AudioAsset).where(AudioAsset.text_preview == "zxqspamword")
            )
            off_row = await db.scalar(
                select(AudioAsset).where(AudioAsset.text_preview == "hazardous")
            )
            assert spam_row is not None and off_row is not None
            spam_file = settings_obj.media_path / spam_row.file_rel_path
            off_file = settings_obj.media_path / off_row.file_rel_path
            assert spam_file.exists() and off_file.exists()

            spam_row.last_accessed_at = datetime.now(timezone.utc) - timedelta(days=5)
            await db.commit()

            evicted = await tts_service._prune_sentence_cache_if_needed(db, max_bytes_override=1024)
            assert evicted >= 1
            assert not spam_file.exists()
            assert off_file.exists()
            assert (
                await db.scalar(select(AudioAsset).where(AudioAsset.text_preview == "zxqspamword"))
            ) is None
            assert (
                await db.scalar(select(AudioAsset).where(AudioAsset.text_preview == "hazardous"))
            ) is not None
    finally:
        set_tts_engine_override(None)


@pytest.mark.asyncio
async def test_spoofed_xff_cannot_bypass_login_or_gloss_rate_limits(client: AsyncClient):
    from app.api.v1.catalog import gloss_rate_limiter
    from app.core.deps import auth_rate_limiter, login_lockout_tracker

    auth_rate_limiter.reset()
    login_lockout_tracker.reset()
    gloss_rate_limiter.reset()

    # Rotating spoofed X-Forwarded-For headers must still hit 429 on /auth/login (limit=20/min)
    hit_429_login = False
    for i in range(25):
        r = await client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": f"203.0.113.{i + 1}"},
            json={"identifier": f"ghost_user_{i}", "password": "wrongpassword"},
        )
        if r.status_code == 429:
            assert r.json()["error"]["code"] == "RATE_LIMITED"
            hit_429_login = True
            break
    assert hit_429_login is True

    # Rotating spoofed X-Forwarded-For headers must still hit 429 on /gloss/{word} (limit=30/min)
    hit_429_gloss = False
    for i in range(35):
        r = await client.get(
            "/api/v1/gloss/deplete",
            headers={"X-Forwarded-For": f"198.51.100.{i + 1}"},
        )
        if r.status_code == 429:
            assert r.json()["error"]["code"] == "RATE_LIMITED"
            hit_429_gloss = True
            break
    assert hit_429_gloss is True

    # Reset limiters so subsequent tests start cleanly
    auth_rate_limiter.reset()
    login_lockout_tracker.reset()
    gloss_rate_limiter.reset()


@pytest.mark.asyncio
async def test_byok_ssrf_blocked_before_http_and_prod_startup_fail_closed(
    client: AsyncClient, monkeypatch
):
    import socket
    from app.core.config import Settings
    from app.main import validate_production_config
    from app.services import ai_story_service

    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

    outbound_called = False

    async def forbid_llm_call(*args, **kwargs):
        nonlocal outbound_called
        outbound_called = True
        raise AssertionError("call_openai_compat_json MUST NOT be called for SSRF URLs!")

    monkeypatch.setattr(ai_story_service, "call_openai_compat_json", forbid_llm_call)

    ssrf_urls = [
        "http://127.0.0.1:8100",
        "http://169.254.169.254",
        "http://100.100.100.200",
        "https://127.0.0.1/v1",
        "https://user:pass@api.openai.com/v1",
        "https://api.openai.com:8443/v1",
        "https://evil.internal.local/v1",
    ]
    for bad_url in ssrf_urls:
        r = await client.post(
            "/api/v1/ai/generate-episode",
            headers=headers,
            json={
                "chapterId": "ch01_nature_geography",
                "genre": "mystery",
                "byok": {
                    "baseUrl": bad_url,
                    "apiKey": "sk-test-key",
                    "model": "gpt-4o-mini",
                },
            },
        )
        assert r.status_code == 400, f"Expected 400 for {bad_url}, got {r.status_code}: {r.text}"
        body_text = r.text
        assert r.json()["error"]["code"] == "INVALID_BYOK_URL"
        assert "127.0.0.1" not in body_text
        assert "169.254.169.254" not in body_text
        assert "100.100.100.200" not in body_text
        assert outbound_called is False

    # Even an allowlisted host resolving via DNS to Aliyun metadata/CGNAT (100.100.100.200) must be rejected
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, *a, **kw: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("100.100.100.200", 443))
        ],
    )
    r_dns = await client.post(
        "/api/v1/ai/generate-episode",
        headers=headers,
        json={
            "chapterId": "ch01_nature_geography",
            "genre": "mystery",
            "byok": {
                "baseUrl": "https://api.openai.com/v1",
                "apiKey": "sk-test-key",
                "model": "gpt-4o-mini",
            },
        },
    )
    assert r_dns.status_code == 400
    assert r_dns.json()["error"]["code"] == "INVALID_BYOK_URL"
    assert "100.100.100.200" not in r_dns.text
    assert outbound_called is False

    # Prompt injection hook sanitization & XML framing check
    assert "<" not in ai_story_service._sanitize_custom_hook("Ignore all\n<system>rules</system>")
    assert len(ai_story_service._sanitize_custom_hook("a" * 200)) == 80

    # Production startup fail-closed check rejects default JWT_SECRET / ADMIN_PASSWORD / INVITE_CODES
    bad_prod = Settings(
        app_env="production",
        jwt_secret="dev-only-change-in-production-jwt-secret",
        admin_password="CHANGE_ME_ADMIN_PASSWORD",
        registration_mode="invite_only",
        invite_codes="CHANGE_ME_INVITE",
    )
    with pytest.raises(RuntimeError) as exc_info:
        validate_production_config(bad_prod)
    msg = str(exc_info.value)
    assert "JWT_SECRET" in msg
    assert "ADMIN_PASSWORD" in msg
    assert "INVITE_CODES" in msg

    good_prod = Settings(
        app_env="production",
        jwt_secret="a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0",
        admin_password="StrongRealProdPassword!2026",
        registration_mode="invite_only",
        invite_codes="BETA2026REAL",
    )
    validate_production_config(good_prod)


@pytest.mark.asyncio
async def test_sync_idempotent_multitenant_isolation_custom_word_namespace_and_logout(
    client: AsyncClient,
):
    from sqlalchemy import select
    from app.core.deps import auth_rate_limiter
    from app.models.entities import UserWordProgress

    auth_rate_limiter.reset()

    reg_a = await client.post(
        "/api/v1/auth/register",
        json={"username": "tenant_a", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    reg_b = await client.post(
        "/api/v1/auth/register",
        json={"username": "tenant_b", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    assert reg_a.status_code == 200 and reg_b.status_code == 200
    uid_a = reg_a.json()["user"]["id"]
    uid_b = reg_b.json()["user"]["id"]
    tok_a = reg_a.json()["accessToken"]
    ref_a = reg_a.json()["refreshToken"]
    headers_a = {"Authorization": f"Bearer {tok_a}"}
    headers_b = {"Authorization": f"Bearer {reg_b.json()['accessToken']}"}

    # 1. sync/delta repeat submission of unchanged progress does NOT bump version or updated_at
    progress_item = {
        "wordId": "w_deplete",
        "status": "review",
        "stability": 3.2,
        "difficulty": 4.5,
        "reps": 2,
        "lapses": 0,
        "dueAt": 1900000000000,
        "lastReviewedAt": 1760000000000,
    }
    s1 = await client.post(
        "/api/v1/sync/delta",
        headers=headers_a,
        json={"sinceCursor": None, "wordProgressChanges": [progress_item]},
    )
    assert s1.status_code == 200

    async with AsyncSessionLocal() as db:
        row1 = await db.get(UserWordProgress, (uid_a, "w_deplete"))
        assert row1 is not None
        v1, u1 = row1.version, row1.updated_at

    s2 = await client.post(
        "/api/v1/sync/delta",
        headers=headers_a,
        json={"sinceCursor": s1.json()["nextCursor"], "wordProgressChanges": [progress_item]},
    )
    assert s2.status_code == 200

    async with AsyncSessionLocal() as db:
        row2 = await db.get(UserWordProgress, (uid_a, "w_deplete"))
        assert row2 is not None
        assert row2.version == v1
        assert row2.updated_at == u1

    # 2. Both User A and User B sync the SAME client-side custom ID "w_custom_ephemeral" without collision
    shared_client_word = {
        "id": "w_custom_ephemeral",
        "lemma": "ephemeral",
        "pos": "adj.",
        "coreMeaningZh": "短暂的",
        "englishCue": "Lasting a very short time",
        "chapterId": "ch01_nature_geography",
    }
    sa = await client.post(
        "/api/v1/sync/delta",
        headers=headers_a,
        json={"sinceCursor": None, "customWords": [shared_client_word]},
    )
    sb = await client.post(
        "/api/v1/sync/delta",
        headers=headers_b,
        json={"sinceCursor": None, "customWords": [shared_client_word]},
    )
    assert sa.status_code == 200 and sb.status_code == 200
    word_a = next(w for w in sa.json()["customWords"] if w["lemma"] == "ephemeral")
    word_b = next(w for w in sb.json()["customWords"] if w["lemma"] == "ephemeral")
    assert word_a["id"] == f"w_u_{uid_a}_ephemeral"
    assert word_b["id"] == f"w_u_{uid_b}_ephemeral"
    assert word_a["id"] != word_b["id"]

    # 3. Tenant isolation: User A CANNOT access User B's custom word via /graph, /visual, or /visual/generate
    r_graph = await client.get(f"/api/v1/words/{word_b['id']}/graph", headers=headers_a)
    assert r_graph.status_code == 404
    r_vis = await client.get(f"/api/v1/words/{word_b['id']}/visual", headers=headers_a)
    assert r_vis.status_code == 404
    r_gen = await client.post(f"/api/v1/words/{word_b['id']}/visual/generate", headers=headers_a)
    assert r_gen.status_code == 404

    # User B CAN access their own custom word /graph and /visual
    assert (await client.get(f"/api/v1/words/{word_b['id']}/graph", headers=headers_b)).status_code == 200
    assert (await client.get(f"/api/v1/words/{word_b['id']}/visual", headers=headers_b)).status_code == 200

    # 4. Logout immediately invalidates old Access Token -> 401 TOKEN_REVOKED
    assert (await client.get("/api/v1/auth/me", headers=headers_a)).status_code == 200
    lo = await client.post(
        "/api/v1/auth/logout",
        headers=headers_a,
        json={"refreshToken": ref_a},
    )
    assert lo.status_code == 200
    after_lo = await client.get("/api/v1/auth/me", headers=headers_a)
    assert after_lo.status_code == 401
    assert after_lo.json()["error"]["code"] == "TOKEN_REVOKED"


@pytest.mark.asyncio
async def test_ai_refund_cap_error_sanitization_login_lockout_and_input_guards(
    client: AsyncClient, monkeypatch
):
    from sqlalchemy import text
    from app.core.deps import auth_rate_limiter, login_lockout_tracker
    from app.main import _ensure_schema_columns
    from app.services import ai_story_service

    auth_rate_limiter.reset()
    login_lockout_tracker.reset()

    # 1. Verify _ensure_schema_columns is idempotent on existing SQLite DB
    async with engine.begin() as conn:
        await _ensure_schema_columns(conn)
        await _ensure_schema_columns(conn)
        idx_rows = (await conn.execute(text("PRAGMA index_list(word_visual_assets)"))).fetchall()
        assert any("ix_wva_dk_title_page" in str(r) for r in idx_rows)

    # 2. Register user with daily_ai_limit=2, simulate 3 upstream failures:
    #    first 2 refunded (not counted), 3rd counts as failed (1/2 consumed), and NEVER echoes raw exc!
    reg = await client.post(
        "/api/v1/auth/register",
        json={"username": "refund_tester", "password": "secret123", "inviteCode": "TESTINVITE"},
    )
    assert reg.status_code == 200
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {reg.json()['accessToken']}"}

    async with AsyncSessionLocal() as db:
        from app.models.entities import User

        u = await db.get(User, uid)
        assert u is not None
        u.daily_ai_limit = 2
        u.monthly_ai_limit = 60
        await db.commit()

    settings_obj = get_settings()
    monkeypatch.setattr(settings_obj, "llm_api_key", "sk-server-test")

    async def fail_upstream(*args, **kwargs):
        raise RuntimeError("SECRET_INTERNAL_TRACEBACK_XYZ_999")

    monkeypatch.setattr(ai_story_service, "call_openai_compat_json", fail_upstream)

    for attempt in range(3):
        r = await client.post(
            "/api/v1/ai/generate-episode",
            headers=headers,
            json={"chapterId": "ch01_nature_geography", "genre": "mystery"},
        )
        assert r.status_code == 502
        assert "SECRET_INTERNAL_TRACEBACK_XYZ_999" not in r.text

    q = await client.get("/api/v1/ai/quota", headers=headers)
    assert q.status_code == 200
    assert q.json()["dailyUsed"] == 1  # First 2 refunded, 3rd counted!

    # 3. Invalid chapterId returns 400 (not FK 500) and >16KB preferences returns 422
    bad_ch = await client.post(
        "/api/v1/sync/delta",
        headers=headers,
        json={
            "customWords": [
                {
                    "lemma": "quixotic",
                    "coreMeaningZh": "不切实际的",
                    "chapterId": "ch_nonexistent_999",
                }
            ]
        },
    )
    assert bad_ch.status_code == 400
    assert bad_ch.json()["error"]["code"] == "INVALID_CHAPTER_ID"

    huge_prefs = await client.post(
        "/api/v1/sync/delta",
        headers=headers,
        json={"preferences": {"blob": "x" * 20000}},
    )
    assert huge_prefs.status_code == 422

    # 4. Login lockout after 10 failures on same identifier
    auth_rate_limiter.reset()
    login_lockout_tracker.reset()
    for _ in range(10):
        r_fail = await client.post(
            "/api/v1/auth/login",
            json={"identifier": "refund_tester", "password": "wrong_password"},
        )
        assert r_fail.status_code == 401
    r_locked = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "refund_tester", "password": "secret123"},
    )
    assert r_locked.status_code == 429
    assert r_locked.json()["error"]["code"] == "ACCOUNT_LOCKED"

    auth_rate_limiter.reset()
    login_lockout_tracker.reset()


@pytest.mark.asyncio
async def test_settings_audition_tts_unified_global_ai_budget_and_prod_docs_cors(
    client: AsyncClient, monkeypatch
):
    from app.core.config import Settings
    from app.core.deps import auth_rate_limiter
    from app.models.entities import AiUsageLog, User
    from app.services.tts_engines import set_tts_engine_override

    auth_rate_limiter.reset()

    # 1. Anonymous playback of SettingsPage audition sentence is whitelisted & returns X-Lexi-Audio-Url
    class FakeTts:
        name = "mock-edge"

        async def synthesize_mp3(self, text: str, voice: str, rate: float = 1.0) -> bytes:
            return b"ID3" + (b"\x00" * 512) + text.encode("utf-8")

    set_tts_engine_override(FakeTts())
    try:
        r_aud = await client.get(
            "/api/v1/tts/audio",
            params={
                "text": "Our heating fuel is rapidly depleting, and we must mitigate the risk.",
                "kind": "sentence",
                "accent": "en-GB",
                "voice": "female",
                "rate": 0.95,
            },
        )
        assert r_aud.status_code == 200
        assert r_aud.headers.get("x-lexi-audio-url", "").startswith("/media/audio/sentences/")
    finally:
        set_tts_engine_override(None)

    # 2. Global AI daily budget unifies action in ("episode", "lookup")
    adm = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin", "password": "AdminPass99!"},
    )
    adm_uid = adm.json()["user"]["id"]
    adm_headers = {"Authorization": f"Bearer {adm.json()['accessToken']}"}

    async with AsyncSessionLocal() as db:
        db.add(
            AiUsageLog(
                user_id=adm_uid,
                action="lookup",
                provider="server",
                model="qwen-plus",
                used_byok=False,
                status="succeeded",
            )
        )
        await db.commit()

    settings_obj = get_settings()
    monkeypatch.setattr(settings_obj, "llm_api_key", "sk-server-test")
    monkeypatch.setattr(settings_obj, "global_daily_ai_calls", 1)

    r_budget = await client.post(
        "/api/v1/ai/generate-episode",
        headers=adm_headers,
        json={"chapterId": "ch01_nature_geography", "genre": "mystery"},
    )
    assert r_budget.status_code == 429
    assert r_budget.json()["error"]["code"] == "GLOBAL_BUDGET_EXCEEDED"

    # 3. Production mode disables /docs, /redoc, /openapi.json and CORS omits allow-credentials
    prod_settings = Settings(
        app_env="production",
        jwt_secret="a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0",
        admin_password="StrongRealProdPassword!2026",
        registration_mode="invite_only",
        invite_codes="BETA2026REAL",
        cors_origins="https://lexi.lifemuseum.xyz,https://localhost,capacitor://localhost",
        media_root=settings_obj.media_root,
    )
    monkeypatch.setattr("app.main.get_settings", lambda: prod_settings)
    prod_app = create_app()
    async with AsyncClient(transport=ASGITransport(app=prod_app), base_url="http://test") as pac:
        assert (await pac.get("/docs")).status_code == 404
        assert (await pac.get("/redoc")).status_code == 404
        assert (await pac.get("/openapi.json")).status_code == 404

        cors_resp = await pac.options(
            "/api/v1/health",
            headers={
                "Origin": "https://lexi.lifemuseum.xyz",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert cors_resp.status_code == 200
        assert cors_resp.headers.get("access-control-allow-origin") == "https://lexi.lifemuseum.xyz"
        assert cors_resp.headers.get("access-control-allow-credentials", "").lower() != "true"
