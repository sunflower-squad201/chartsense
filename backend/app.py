"""Local ChartSense application API."""

from typing import Annotated, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .market_api import router as market_router
from .sarvam_language import LANGUAGES, detect_language, translate_texts
from .sarvam_provider import ProviderError, generate_reply

app = FastAPI(title="ChartSense")
app.include_router(market_router)

PROVIDER_HTTP_STATUS = {
    "not_configured": 503,
    "provider_credits": 503,
    "provider_rate_limit": 503,
    "provider_timeout": 504,
}


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


Price = Annotated[float, Field(allow_inf_nan=False)]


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

    lesson: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=600)]
    visible_candles: Annotated[List[VisibleCandle], Field(max_length=60)]
    learner_level: Optional[Price] = None
    learner_stance: Optional[Literal["holds", "breaks", "unsure"]] = None
    days_uncovered_since_call: Annotated[int, Field(strict=True, ge=0)] = 0

    def describe(self) -> str:
        lines = [f"Lesson: {self.lesson}."]
        if self.visible_candles:
            lines.append("Most recent daily candles the learner can see (day: open high low close):")
            lines += [f"{c.day}: {c.open:.2f} {c.high:.2f} {c.low:.2f} {c.close:.2f}" for c in self.visible_candles]
        if self.learner_level is not None:
            lines.append(f"The learner drew their line at {self.learner_level:.2f}.")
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

