from __future__ import annotations

import json
from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorEnvelope(BaseModel):
    error: ErrorBody


# ==================== Auth ====================
class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=6, max_length=128)
    email: str | None = Field(default=None, max_length=160)
    inviteCode: str | None = Field(default=None, max_length=64)
    deviceLabel: str | None = Field(default=None, max_length=128)


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=1, max_length=160)  # username or email
    password: str = Field(min_length=1, max_length=128)
    deviceLabel: str | None = Field(default=None, max_length=128)


class RefreshRequest(BaseModel):
    refreshToken: str = Field(min_length=10)
    deviceLabel: str | None = Field(default=None, max_length=128)


class LogoutRequest(BaseModel):
    refreshToken: str | None = None


class AiQuotaResponse(BaseModel):
    unlimited: bool
    dailyUsed: int
    dailyLimit: int  # 0 means unlimited
    monthlyUsed: int
    monthlyLimit: int  # 0 means unlimited
    dailyVisualUsed: int = 0
    dailyVisualLimit: int = 5
    defaultModel: str
    serverLlmConfigured: bool


class UserStatsPayload(BaseModel):
    xp: int = 0
    streakDays: int = 1
    lastActiveDate: str | None = None
    dailyWordsReviewed: int = 0
    dailyGoalWords: int = 8
    completedEpisodeIds: list[str] = Field(default_factory=list)


class UserProfileResponse(BaseModel):
    id: str
    username: str
    email: str | None
    role: str
    stats: UserStatsPayload
    preferences: dict[str, Any]
    quota: AiQuotaResponse


class TokenResponse(BaseModel):
    accessToken: str
    refreshToken: str
    tokenType: str = "bearer"
    expiresInSeconds: int
    user: UserProfileResponse


# ==================== Catalog & Assets ====================
class ChapterOut(BaseModel):
    id: str
    order: int
    bookSource: Literal["ielts_22", "dk_10000"] = "ielts_22"
    titleZh: str
    titleEn: str
    subtitleGenre: str
    coverSceneKey: str
    recommendedGenres: list[str]
    themeAccent: str
    wordCount: int
    playable: bool


class SceneAssetOut(BaseModel):
    key: str
    chapterId: str
    url: str
    promptSummary: str
    moodAffinity: str
    fallbackGradient: str


class VocabWordOut(BaseModel):
    id: str
    lemma: str
    phoneticUK: str
    phoneticUS: str | None = None
    pos: str
    coreMeaningZh: str
    englishCue: str
    etymologyHint: str | None = None
    ieltsSynonyms: list[str]
    antonyms: list[str] = Field(default_factory=list)
    wordFamily: list[str] = Field(default_factory=list)
    collocations: list[str]
    bandLevel: float
    chapterId: str
    isCustom: bool = False


class WordGraphResponse(BaseModel):
    wordId: str
    synonyms: list[str] = Field(default_factory=list)
    antonyms: list[str] = Field(default_factory=list)
    wordFamily: list[str] = Field(default_factory=list)
    collocations: list[str] = Field(default_factory=list)
    dkSceneTitle: str | None = None
    dkScenePeers: list[VocabWordOut] = Field(default_factory=list)
    hydratedWords: list[VocabWordOut] = Field(default_factory=list)


class CatalogBootstrapResponse(BaseModel):
    catalogVersion: str
    chapters: list[ChapterOut]
    scenes: list[SceneAssetOut]
    registrationMode: str


class CustomVocabItemIn(BaseModel):
    id: str | None = None
    lemma: str = Field(min_length=1, max_length=96)
    phoneticUK: str = ""
    phoneticUS: str | None = None
    pos: str = "n."
    coreMeaningZh: str = Field(min_length=1, max_length=255)
    englishCue: str = ""
    etymologyHint: str | None = None
    ieltsSynonyms: list[str] = Field(default_factory=list)
    collocations: list[str] = Field(default_factory=list)
    bandLevel: float = 6.5
    chapterId: str = "ch01_nature_geography"


class CustomVocabImportRequest(BaseModel):
    words: list[CustomVocabItemIn] = Field(default_factory=list, max_length=200)


# ==================== Sync ====================
class WordProgressDTO(BaseModel):
    wordId: str
    status: Literal["new", "learning", "review", "mastered"] = "new"
    stability: float = 0.4
    difficulty: float = 5.0
    reps: int = 0
    lapses: int = 0
    dueAt: int = 0
    lastReviewedAt: int | None = None
    lastEpisodeId: str | None = None
    manualOverride: Literal["slashed", "hard"] | None = None


class EpisodeCompletionDTO(BaseModel):
    episodeId: str
    bestRank: Literal["S", "A", "B"] = "A"
    bestAccuracy: int = 100
    playCount: int = 1


class SyncDeltaRequest(BaseModel):
    sinceCursor: str | None = None
    wordProgressChanges: list[WordProgressDTO] = Field(default_factory=list, max_length=500)
    completedEpisodes: list[EpisodeCompletionDTO] = Field(default_factory=list, max_length=200)
    customWords: list[CustomVocabItemIn] = Field(default_factory=list, max_length=200)
    stats: UserStatsPayload | None = None
    preferences: dict[str, Any] | None = None

    @field_validator("preferences")
    @classmethod
    def _validate_preferences_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is not None:
            encoded = json.dumps(v, ensure_ascii=False).encode("utf-8")
            if len(encoded) > 16 * 1024:
                raise ValueError("preferences payload exceeds 16 KB limit")
        return v


class SyncDeltaResponse(BaseModel):
    nextCursor: str
    wordProgress: list[WordProgressDTO]
    completedEpisodeIds: list[str]
    customWords: list[VocabWordOut]
    savedEpisodes: list[dict[str, Any]]
    stats: UserStatsPayload
    preferences: dict[str, Any]


class WordOverrideRequest(BaseModel):
    override: Literal["slashed", "hard"]


# ==================== AI Storyteller ====================
class ByokConfig(BaseModel):
    baseUrl: str
    apiKey: str
    model: str
    temperature: float = 0.7


class GenerateEpisodeRequest(BaseModel):
    chapterId: str
    genre: Literal["mystery", "survival", "scifi", "sitcom", "business"] = "mystery"
    userCustomHook: str | None = Field(default=None, max_length=80)
    newWordCount: int = Field(default=6, ge=4, le=10)
    maxReviewCount: int = Field(default=2, ge=0, le=4)
    byok: ByokConfig | None = None


# ==================== Gloss & Word Visuals ====================
class WordVisualOut(BaseModel):
    wordId: str
    status: Literal["ready", "missing"]
    kind: Literal["dk_spot", "dk_plate", "wanx_dk", "text_only"] | None = None
    imageUrl: str | None = None
    plateUrl: str | None = None
    dkTitle: str | None = None
    mnemonicCaption: str | None = None
    sceneConcept: str | None = None


class GlossResponse(BaseModel):
    surface: str
    lemma: str
    pos: str
    zh: str | None = None
    en: str | None = None
    phonetic: str | None = None
    source: str
    ieltsSynonyms: list[str] = Field(default_factory=list)
    visual: WordVisualOut | None = None


# ==================== Word Lookup-and-Add & Visual Prewarm ====================
class WordLookupAndAddRequest(BaseModel):
    word: str = Field(min_length=1, max_length=80)
    chapterId: str | None = Field(default=None, max_length=64)


class WordLookupAndAddResponse(BaseModel):
    word: VocabWordOut
    created: bool
    source: str


class WordVisualPrewarmRequest(BaseModel):
    wordIds: list[str] = Field(min_length=1, max_length=12)
    generate: bool = False


class WordVisualPrewarmResponse(BaseModel):
    visuals: dict[str, WordVisualOut]


# ==================== Admin ====================
class AdminUserOut(BaseModel):
    id: str
    username: str
    email: str | None
    role: str
    isActive: bool
    dailyAiLimit: int
    monthlyAiLimit: int
    xp: int
    createdAt: str


class AdminQuotaUpdateRequest(BaseModel):
    dailyAiLimit: int | None = Field(default=None, ge=0)
    monthlyAiLimit: int | None = Field(default=None, ge=0)
    isActive: bool | None = None


class AdminEpisodeUpsertRequest(BaseModel):
    script: dict[str, Any]
    visibility: Literal["public", "private"] = "public"
