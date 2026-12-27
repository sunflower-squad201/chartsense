"""Local ChartSense application API."""

import logging
from typing import Annotated, List, Literal, Optional

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .analytics_store import router as analytics_router
from .auth import router as auth_router
from .progress import router as progress_router
from .market_api import router as market_router
from .lab_routes import router as lab_router
from .sarita_routes import router as sarita_router
from .sarita_voice import router as sarita_voice_router
from .guest import router as guest_router
from .recommend import router as recommend_router
from .sarvam_language import AUDIO_CODECS, LANGUAGES, detect_language, transcribe_audio, translate_texts
from .sarvam_provider import ProviderError, generate_reply
from .sarvam_speech import VOICES, speak

logger = logging.getLogger("chartsense")
app = FastAPI(title="ChartSense")


@app.exception_handler(SQLAlchemyError)
async def storage_unavailable(request: Request, exc: SQLAlchemyError):
    """A database failure (unreachable, or a migration not applied) is a 503, never a bare 500.

    Callers fall back (the frontend offers text learning; Sarvam retries a webhook).
    Driver messages can contain a DSN or parameters, so only the error type is logged.
    """
    logger.warning("storage unavailable on %s: %s", request.url.path, type(exc).__name__)
    return JSONResponse({"detail": {"code": "storage_unavailable"}}, status_code=503, headers={"Cache-Control": "no-store"})

app.include_router(market_router)
app.include_router(lab_router)
app.include_router(sarita_router)
app.include_router(sarita_voice_router)
app.include_router(guest_router)
app.include_router(recommend_router)
app.include_router(auth_router)
app.include_router(progress_router)
app.include_router(analytics_router)

PROVIDER_HTTP_STATUS = {
    "not_configured": 503,
    "unsupported_audio": 415,
    "provider_credits": 503,
    "provider_rate_limit": 503,
    "provider_timeout": 504,
}


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


Price = Annotated[float, Field(allow_inf_nan=False)]


def price(value: float) -> str:
    """A currency pair near 1 needs more decimals than a share near 100."""
    return f"{value:.4f}" if abs(value) < 20 else f"{value:.2f}"


class VisibleCandle(BaseModel):
    """One day the learner can already see."""

    model_config = ConfigDict(extra="forbid")

    day: Annotated[int, Field(strict=True, ge=0)]
    open: Price
    high: Price
    low: Price
    close: Price


class InstructorContext(BaseModel):
    """What is on the learner's screen. The client sends only uncovered days."""

    model_config = ConfigDict(extra="forbid")

    lesson: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=1500)]
    visible_candles: Annotated[List[VisibleCandle], Field(max_length=60)]
    timeframe: Optional[Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=20)]] = None
    learner_level: Optional[Price] = None
    learner_stance: Optional[Literal["holds", "breaks", "unsure"]] = None
    days_uncovered_since_call: Annotated[int, Field(strict=True, ge=0)] = 0

    def describe(self) -> str:
        lines = [f"Lesson: {self.lesson}."]
        if self.visible_candles:
            if self.timeframe:
                lines.append(f"Candles the learner can see, {self.timeframe} per candle (number: open high low close):")
            else:
                lines.append("Most recent daily candles the learner can see (day: open high low close):")
            lines += [f"{c.day}: {price(c.open)} {price(c.high)} {price(c.low)} {price(c.close)}" for c in self.visible_candles]
        if self.learner_level is not None:
            lines.append(f"The learner drew their line at {price(self.learner_level)}.")
        if self.learner_stance is not None:
            calls = {"holds": "price will turn at their line", "breaks": "price will go through their line", "unsure": "they are not sure"}
            lines.append(f"The learner's call: {calls[self.learner_stance]}.")
            lines.append(f"Days uncovered since that call: {self.days_uncovered_since_call}.")
        return "\n".join(lines)


class InstructorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: Annotated[
        str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2000)
    ]
    context: Optional[InstructorContext] = None


class InstructorResponse(BaseModel):
    reply: str


@app.get("/health")
def health() -> HealthResponse:
    return HealthResponse()


@app.post("/instructor")
def instructor(request: InstructorRequest) -> InstructorResponse:
    try:
        context = request.context.describe() if request.context else None
        return InstructorResponse(reply=generate_reply(request.message, context=context))
    except ProviderError as error:
        raise HTTPException(
            status_code=PROVIDER_HTTP_STATUS.get(error.code, 502),
            detail={"code": error.code, "message": str(error)},
        ) from None


def provider_failure(error: ProviderError) -> HTTPException:
    return HTTPException(
        status_code=PROVIDER_HTTP_STATUS.get(error.code, 502),
        detail={"code": error.code, "message": str(error)},
    )


LanguageCode = Literal[LANGUAGES]  # type: ignore[valid-type]
ShortText = Annotated[str, StringConstraints(strict=True, max_length=1000)]


class LanguagesResponse(BaseModel):
    languages: List[str]


class TranslateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    texts: Annotated[List[ShortText], Field(max_length=100)]
    to: LanguageCode


class TranslateResponse(BaseModel):
    texts: List[str]


class DetectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2000)]


class DetectResponse(BaseModel):
    language: Optional[str]


@app.get("/api/languages")
def languages() -> LanguagesResponse:
    """Codes the interface and instructor can use. All 23 go through Sarvam translation."""
    return LanguagesResponse(languages=list(LANGUAGES))


@app.post("/api/translate")
def translate(request: TranslateRequest) -> TranslateResponse:
    try:
        return TranslateResponse(texts=translate_texts(request.texts, request.to))
    except ProviderError as error:
        raise provider_failure(error) from None


@app.post("/api/detect-language")
def detect(request: DetectRequest) -> DetectResponse:
    try:
        return DetectResponse(language=detect_language(request.text))
    except ProviderError as error:
        raise provider_failure(error) from None


class SpeakRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=1000)]
    language: Literal[VOICES]  # type: ignore[valid-type]


@app.post("/api/speak", response_class=Response, responses={200: {"content": {"audio/mpeg": {}}}})
def speak_line(request: SpeakRequest) -> Response:
    """One line read aloud, as MP3."""
    try:
        return Response(content=speak(request.text, request.language), media_type="audio/mpeg")
    except ProviderError as error:
        raise provider_failure(error) from None


MAX_AUDIO_BYTES = 2_000_000  # Saaras REST takes up to 30 seconds; compressed browser audio is far smaller.


class TranscribeResponse(BaseModel):
    transcript: str
    language: Optional[str]


@app.post("/api/transcribe")
async def transcribe(request: Request, language: Optional[LanguageCode] = Query(default=None)) -> TranscribeResponse:
    """Raw audio body from the browser recorder, with its Content-Type. Nothing is stored."""
    content_type = request.headers.get("content-type", "")
    if content_type.split(";")[0].strip().lower() not in AUDIO_CODECS:
        raise HTTPException(status_code=415, detail={"code": "unsupported_audio", "message": "Send webm, ogg, mp4, mp3 or wav audio."})
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail={"code": "audio_too_long", "message": "Keep it under 30 seconds."})
    audio = bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio) > MAX_AUDIO_BYTES:
            raise HTTPException(status_code=413, detail={"code": "audio_too_long", "message": "Keep it under 30 seconds."})
    if len(audio) < 200:
        raise HTTPException(status_code=422, detail={"code": "audio_empty", "message": "No audio was recorded."})
    try:
        text, code = await run_in_threadpool(transcribe_audio, bytes(audio), content_type, language)
    except ProviderError as error:
        raise provider_failure(error) from None
    return TranscribeResponse(transcript=text, language=code)
