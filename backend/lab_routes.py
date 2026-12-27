"""Public synthetic Market Twins preview; not a blind historical assessment.

No private scout report, future bars, answer label or model credentials is sent.
The replay cursor is intentionally client-controlled for this ungraded demo.
"""
import json
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing import Annotated, Literal

from .market_scout import discover, load_csv, market_twins, write_synthetic_demo
from .scenario_architect import draft_scenario, instructor_context, learner_view
from .sarvam_provider import ProviderError, generate_reply

router = APIRouter(prefix="/api/lab", tags=["market laboratory"])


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


@router.get("/twins")
def synthetic_twins(response: Response, reveal: int = Query(default=0, ge=0, le=64)):
    response.headers["Cache-Control"] = "no-store"
    try:
        dataset, drafts = demo_pair()
        limit = min(d.candidate.outcome_end - d.candidate.observation_end for d in drafts)
        if reveal > limit:
            raise HTTPException(status_code=422, detail="Replay boundary exceeded")
        return {"data_kind": "synthetic", "scenarios": [learner_view(dataset, draft, synthetic_demo=True, reveal=reveal) for draft in drafts]}
    except ValueError:
        raise HTTPException(status_code=503, detail="Synthetic scenario discovery unavailable") from None


class LabQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    chart: Literal[0, 1]
    reveal: Annotated[int, Field(strict=True, ge=0, le=64)]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


@router.post("/twins/ask")
def ask_about_twin(request: LabQuestion, response: Response):
    """Respond only when asked, reconstruct visible context server-side.

    Cursor remains guest-controlled for this synthetic demo, not a graded assessment.
    """
    response.headers["Cache-Control"] = "no-store"
    try:
        dataset, drafts = demo_pair()
        context = instructor_context(dataset, drafts[request.chart], synthetic_demo=True, reveal=request.reveal)
    except ValueError:
        raise HTTPException(status_code=422, detail="Replay boundary exceeded") from None
    try:
        reply = generate_reply(request.message, context="Synthetic Market Twins practice. Use only the visible evidence, not predictions. Chart context: " + json.dumps(context, separators=(",", ":")))
        return {"reply": reply}
    except ProviderError as exc:
        raise HTTPException(status_code=503, detail={"code": exc.code}) from None
