"""Local ChartSense application API."""

from typing import Annotated, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .market_api import router as market_router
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

    lesson: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=200)]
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
