"""Public synthetic Market Twins preview; not a blind historical assessment.

No private scout report, future bars, answer label or model credentials is sent.
The replay cursor is intentionally client-controlled for this ungraded demo.
Historical assessments require a server-owned durable cursor and review gate.
"""
import json
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .lab_teacher import BudgetExceeded, ModelBudget, TeachingEvent, decide_event, teacher_context
from .market_scout import discover, load_csv, market_twins, write_synthetic_demo
from .scenario_architect import draft_scenario, learner_view
from .sarvam_provider import ProviderError, generate_reply

router = APIRouter(prefix="/api/lab", tags=["market laboratory"])
# Process-local safety valve; NOT a shared rate limit across serverless workers.
model_budget = ModelBudget()
_NO_STORE = {"Cache-Control": "no-store"}
ChartIndex = Annotated[int, Field(strict=True, ge=0, le=1)]
ReplayCursor = Annotated[int, Field(strict=True, ge=0, le=64)]


@lru_cache(maxsize=1)
def demo_pair():
    with TemporaryDirectory() as temp:
        path = Path(temp) / "synthetic.csv"
        write_synthetic_demo(path)
        dataset = load_csv(path, instrument="DEMO/USD", timeframe="15m",
                           source="ChartSense generated synthetic twin fixture", data_kind="synthetic")
    candidates = discover(dataset)
    pairs = market_twins(candidates)
    if not pairs:
        raise ValueError("no twin discovered")
    pair = pairs[0]
    by_id = {candidate.id: candidate for candidate in candidates}
    # Fixed chronological order, NOT outcome ordering.
    selected = sorted((by_id[pair.left_id], by_id[pair.right_id]), key=lambda c: c.observation_start)
    drafts = tuple(draft_scenario(dataset, candidate) for candidate in selected)
    return dataset, drafts


def _fail(status: int, detail, *, retry_after: int | None = None) -> HTTPException:
    headers = dict(_NO_STORE)
    if retry_after is not None:
        headers["Retry-After"] = str(retry_after)
    return HTTPException(status_code=status, detail=detail, headers=headers)


def _checked_pair(reveal: int):
    """Check the shared replay boundary once before any projection/model admission."""
    try:
        dataset, drafts = demo_pair()
        # Defense in depth: these routes must never serve historical data.
        if dataset.series.metadata.data_kind != "synthetic" or len(drafts) != 2:
            raise ValueError("only a synthetic pair can be served")
        limit = min(d.candidate.outcome_end - d.candidate.observation_end for d in drafts)
    except (ValueError, OSError, KeyError):
        raise _fail(503, "Synthetic scenario discovery unavailable") from None
    if not 0 <= reveal <= limit:
        raise _fail(422, "Replay boundary exceeded")
    return dataset, drafts


def _checked_context(chart: int, reveal: int) -> dict:
    dataset, drafts = _checked_pair(reveal)
    try:
        return teacher_context(dataset, drafts[chart], reveal)
    except ValueError:
        raise _fail(503, "Synthetic scenario discovery unavailable") from None


@router.get("/twins")
def synthetic_twins(response: Response, reveal: int = Query(default=0, ge=0, le=64)):
    response.headers.update(_NO_STORE)
    dataset, drafts = _checked_pair(reveal)
    try:
        return {"data_kind": "synthetic", "scenarios": [learner_view(dataset, draft, synthetic_demo=True, reveal=reveal) for draft in drafts]}
    except ValueError:
        raise _fail(503, "Synthetic scenario discovery unavailable") from None


class LabQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    chart: ChartIndex
    reveal: ReplayCursor
    message: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2000)]


class LabEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    chart: ChartIndex
    reveal: ReplayCursor
    event: TeachingEvent


@router.post("/twins/event")
def teaching_event(request: LabEvent, response: Response):
    """Bounded, deterministic teacher action. This never calls a model."""
    response.headers.update(_NO_STORE)
    context = _checked_context(request.chart, request.reveal)
    decision = decide_event(request.event, context)
    return {"action": decision.action, "message": decision.message}


@router.post("/twins/ask")
def ask_about_twin(request: LabQuestion, response: Response):
    """Respond only when asked, reconstruct visible context server-side.

    Cursor remains guest-controlled for this synthetic demo, not a graded assessment.
    The existing provider supplies a finite timeout and does not retry failed calls.
    """
    response.headers.update(_NO_STORE)
    context = _checked_context(request.chart, request.reveal)
    try:
        with model_budget.admit():
            reply = generate_reply(
                request.message,
                context="Synthetic Market Twins practice. Use only the visible evidence, not predictions. "
                        "For candle references, day and visible_reaction_indices are zero-based local chart indices. "
                        "Do not claim to know hidden candles, learner history, external events or assessment results. "
                        "Chart context: " + json.dumps(context, separators=(",", ":"), allow_nan=False),
            )
    except BudgetExceeded as exc:
        raise _fail(429, {"code": "lab_busy"}, retry_after=exc.retry_after) from None
    except ProviderError as exc:
        # Existing public provider error code; never expose underlying provider body.
        raise _fail(503, {"code": exc.code}) from None
    if not isinstance(reply, str) or not reply.strip() or len(reply) > 4000:
        raise _fail(503, {"code": "provider_payload"})
    return {"reply": reply.strip()}
