"""Local ChartSense application API."""

from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints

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


class InstructorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: Annotated[
        str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2000)
    ]


class InstructorResponse(BaseModel):
    reply: str


@app.get("/health")
def health() -> HealthResponse:
    return HealthResponse()


@app.post("/instructor")
def instructor(request: InstructorRequest) -> InstructorResponse:
    try:
        return InstructorResponse(reply=generate_reply(request.message))
    except ProviderError as error:
        raise HTTPException(
            status_code=PROVIDER_HTTP_STATUS.get(error.code, 502),
            detail={"code": error.code, "message": str(error)},
        ) from None
