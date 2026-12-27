"""Constrained scenario authoring, validation and learner-safe projections.

The scout owns numerical discovery. This module owns educational composition.
An optional model may choose a plan from a strict vocabulary, but it may not
supply free-form learner-facing claims, evidence prices or replay boundaries.
No provider calls are made here. Approval is an internal, trusted review action,
not a public endpoint or an authorization mechanism.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any, Callable, Optional

if TYPE_CHECKING:
    from .market_scout import Candidate, Dataset


@dataclass(frozen=True)
class Plan:
    objective: str
    difficulty: str
    tasks: tuple[str, ...]
    hints: tuple[str, ...]
    rubric: tuple[str, ...]
    alternative_interpretations: tuple[str, ...]


# The selectable language is deliberately narrow until free-form model drafts
# can be reviewed and evaluated. These are not predictions or trading signals.
PLANS = {
    "evidence_before_conclusion": Plan(
        "Distinguish a visible price observation from a conclusion about what happens next.",
        "beginner",
        ("Mark a price area that has been visited more than once.",
         "Describe what the latest visible candle did relative to that area.",
         "Name one other possibility and what additional evidence would help you decide."),
        ("Compare the highs of several earlier candles.",
         "Look at where the body closes, not just where the wick reaches.",
         "Separate what you can see from what might happen next."),
        ("References actual visible candles and a price area supported by at least two reactions.",
         "Distinguishes a close from an intrabar wick.",
         "Expresses uncertainty and identifies relevant new evidence without requiring a correct forecast."),
        ("Further closes beyond the area could suggest persistence.",
         "A return to the area could undermine an initial interpretation.",
         "The visible evidence may be insufficient to prefer either interpretation."),
    ),
    "retest_and_uncertainty": Plan(
        "Investigate whether repeated price reactions provide enough evidence to form a provisional interpretation.",
        "intermediate",
        ("Identify multiple visible price reactions and mark the area they share.",
         "State a provisional interpretation of the latest candle and cite evidence.",
         "Explain what future observation would weaken that interpretation."),
        ("Compare reactions that are separated in time.",
         "Consider the spread of reaction highs rather than assuming one exact price.",
         "A provisional interpretation should be revisable when new candles appear."),
        ("Identifies repeated reactions using visible evidence.",
         "States a falsifiable interpretation without promising an outcome.",
         "Can revise an interpretation when evidence changes."),
        ("The highlighted area may remain relevant or lose relevance.",
         "Temporary movement beyond an area need not imply continued movement.",
         "Choosing to wait for more evidence can be a supported interpretation."),
    ),
}


@dataclass(frozen=True)
class ScenarioDraft:
    scenario_id: str
    dataset_sha256: str
    candidate: Candidate
    plan_id: str
    evidence_indices: tuple[int, ...]
    generation_mode: str


@dataclass(frozen=True)
class Approval:
    scenario_id: str
    content_sha256: str
    reviewer: str
    review_note: str


ModelAdapter = Callable[[dict[str, Any]], dict[str, Any]]


def _canonical_hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def _check_candidate(dataset: Dataset, candidate: Candidate) -> None:
    rows = dataset.series.candles
    if dataset.sha256 != candidate.dataset_sha256:
        raise ValueError("candidate dataset hash mismatch")
    if dataset.series.metadata.data_kind not in {"synthetic", "historical"}:
        raise ValueError("only synthetic or permission-attested historical data may be used")
    if dataset.series.metadata.data_kind == "historical" and not (dataset.permission_ref and dataset.permission_ref.strip()):
        raise ValueError("historical dataset requires permission attestation")
    a, b, c = candidate.observation_start, candidate.observation_end, candidate.outcome_end
    if not all(type(i) is int for i in (a, b, c)) or not 0 <= a < b < c < len(rows):
        raise ValueError("invalid observation or replay boundaries")
    if not all(math.isfinite(x) for x in (candidate.zone_low, candidate.zone_high, candidate.atr)):
        raise ValueError("invalid candidate price fields")
    if candidate.zone_low > candidate.zone_high or candidate.atr <= 0:
        raise ValueError("invalid candidate price range")
    indices = candidate.reaction_indices
    if len(indices) < 2 or tuple(sorted(set(indices))) != tuple(indices):
        raise ValueError("requires at least two distinct chronological reaction indices")
    for i in indices:
        if type(i) is not int or not a <= i < b:
            raise ValueError("reaction references hidden or absent candle")
        if not candidate.zone_low <= rows[i].high <= candidate.zone_high:
            raise ValueError("reaction is not grounded in candidate price area")
    if rows[b].close <= candidate.zone_high:
        raise ValueError("observation endpoint has no close beyond the candidate area")
    if candidate.outcome not in {"failed", "sustained", "inconclusive"}:
        raise ValueError("unknown outcome")
    first = candidate.outcome_first_index
    if first is not None and (type(first) is not int or not b < first <= c):
        raise ValueError("outcome evidence lies outside the replay window")
    failed_index = next((i for i in range(b + 1, c + 1) if rows[i].close <= candidate.zone_low), None)
    if failed_index is not None:
        actual = ("failed", failed_index)
    elif all(row.close > candidate.zone_high for row in rows[b + 1:c + 1]):
        actual = ("sustained", c)
    else:
        actual = ("inconclusive", None)
    if (candidate.outcome, first) != actual:
        raise ValueError("outcome label is not supported by the replay candles")


def _draft_content(dataset: Dataset, draft: ScenarioDraft) -> dict[str, Any]:
    # Internal review record; never return this from a learner/instructor API.
    return {
        "dataset_sha256": draft.dataset_sha256,
        "metadata": dataset.series.metadata.model_dump(mode="json"),
        "permission_ref": dataset.permission_ref,
        "candidate": asdict(draft.candidate),
        "plan_id": draft.plan_id,
        "plan": asdict(PLANS[draft.plan_id]),
        "evidence_indices": draft.evidence_indices,
        "generation_mode": draft.generation_mode,
    }


def _scenario_id(draft: ScenarioDraft) -> str:
    # The scout ID is derived only from visible candles and fixed configuration.
    # Keep the learner-facing identifier independent of the hidden outcome too.
    return "scenario-" + _canonical_hash({
        "candidate_id": draft.candidate.id,
        "plan_id": draft.plan_id,
        "evidence_indices": draft.evidence_indices,
        "generation_mode": draft.generation_mode,
    })[:24]


def validate_scenario(dataset: Dataset, draft: ScenarioDraft) -> None:
    """Raise ValueError for invalid structure, grounding or a tampered draft."""
    _check_candidate(dataset, draft.candidate)
    if draft.dataset_sha256 != dataset.sha256:
        raise ValueError("scenario dataset hash mismatch")
    if draft.plan_id not in PLANS or draft.generation_mode not in {"deterministic_template", "model_selected_plan"}:
        raise ValueError("unknown scenario plan or generation mode")
    indices = draft.evidence_indices
    if (len(indices) < 2 or tuple(sorted(set(indices))) != indices or
            any(type(i) is not int or i not in draft.candidate.reaction_indices for i in indices)):
        raise ValueError("scenario references must be grounded in visible scout reactions")
    expected = _scenario_id(draft)
    if draft.scenario_id != expected:
        raise ValueError("scenario ID does not match validated content")


def draft_scenario(dataset: Dataset, candidate: Candidate, model: Optional[ModelAdapter] = None) -> ScenarioDraft:
    """Compose a draft. A supplied model must choose only plan and evidence IDs.

    The model sees the observation window and valid reaction indices, never the
    outcome window, outcome label, dataset hash or candidate ID. A malformed
    model response raises; there is no disguised fallback or successful claim.
    """
    _check_candidate(dataset, candidate)
    mode = "deterministic_template"
    plan_id = "evidence_before_conclusion"
    evidence_indices = candidate.reaction_indices
    if model is not None:
        a, b = candidate.observation_start, candidate.observation_end
        response = model({
            "task": "Choose a learning plan and at least two visible reaction references. Return only plan_id and evidence_indices.",
            "permitted_plans": {k: {"objective": v.objective, "difficulty": v.difficulty} for k, v in PLANS.items()},
            "candles": [{"index": i, **dataset.series.candles[i].model_dump(mode="json", exclude={"timestamp"})} for i in range(a, b + 1)],
            "reaction_indices": list(candidate.reaction_indices),
        })
        if not isinstance(response, dict) or set(response) != {"plan_id", "evidence_indices"}:
            raise ValueError("invalid model response fields")
        if type(response["plan_id"]) is not str or response["plan_id"] not in PLANS:
            raise ValueError("invalid model plan")
        values = response["evidence_indices"]
        if not isinstance(values, list) or not all(type(i) is int for i in values):
            raise ValueError("invalid model evidence indices")
        plan_id = response["plan_id"]
        evidence_indices = tuple(values)
        mode = "model_selected_plan"
    draft = ScenarioDraft("", dataset.sha256, candidate, plan_id, evidence_indices, mode)
    scenario_id = _scenario_id(draft)
    draft = ScenarioDraft(scenario_id, dataset.sha256, candidate, plan_id, evidence_indices, mode)
    validate_scenario(dataset, draft)
    return draft


def approve_scenario(dataset: Dataset, draft: ScenarioDraft, *, reviewer: str, review_note: str) -> Approval:
    """Internal operation for an actual expert review (never called automatically)."""
    validate_scenario(dataset, draft)
    if not reviewer.strip() or not review_note.strip():
        raise ValueError("named reviewer and review note are required")
    return Approval(draft.scenario_id, _canonical_hash(_draft_content(dataset, draft)), reviewer.strip(), review_note.strip())


def learner_view(dataset: Dataset, draft: ScenarioDraft, *, approval: Optional[Approval] = None,
                 synthetic_demo: bool = False, reveal: int = 0) -> dict[str, Any]:
    """Project only visible data, with deterministic approval and reveal bounds.

    `reveal` is the number of replay candles deliberately uncovered. A public
    API must own this value in server session state, rather than trust clients.
    `synthetic_demo` is an explicit opt-in for unapproved synthetic practice only.
    """
    validate_scenario(dataset, draft)
    metadata = dataset.series.metadata
    reviewed = approval is not None and bool(approval.reviewer.strip()) and bool(approval.review_note.strip()) and (
        approval.scenario_id == draft.scenario_id and approval.content_sha256 == _canonical_hash(_draft_content(dataset, draft)))
    if approval is not None and not reviewed:
        raise ValueError("approval does not match scenario")
    if not reviewed and not (metadata.data_kind == "synthetic" and synthetic_demo):
        raise PermissionError("expert approval required")
    c = draft.candidate
    max_reveal = c.outcome_end - c.observation_end
    if type(reveal) is not int or not 0 <= reveal <= max_reveal:
        raise ValueError("reveal is outside replay bounds")
    plan = PLANS[draft.plan_id]
    return {
        "scenario_id": draft.scenario_id,
        "data_kind": metadata.data_kind,
        "instrument": metadata.instrument,
        "timeframe": metadata.timeframe,
        "source": metadata.source,
        "objective": plan.objective,
        "difficulty": plan.difficulty,
        "tasks": list(plan.tasks),
        "hints": list(plan.hints),
        "candles": [row.model_dump(mode="json") for row in dataset.series.candles[c.observation_start:c.observation_end + reveal + 1]],
        "hidden_count": max_reveal - reveal,
        "review_status": "expert_reviewed" if reviewed else "synthetic_demo_review_pending",
        "generation_mode": draft.generation_mode,
    }


def review_packet(dataset: Dataset, draft: ScenarioDraft) -> dict[str, Any]:
    """Private review record with rationale, rubric and full replay boundaries."""
    validate_scenario(dataset, draft)
    return {"scenario_id": draft.scenario_id, "review_status": "pending", **_draft_content(dataset, draft)}


def instructor_context(dataset: Dataset, draft: ScenarioDraft, *, approval: Optional[Approval] = None,
                       synthetic_demo: bool = False, reveal: int = 0) -> dict[str, Any]:
    """Separate text-model context excludes raw timestamps, rubric and source metadata."""
    view = learner_view(dataset, draft, approval=approval, synthetic_demo=synthetic_demo, reveal=reveal)
    return {
        "instrument": view["instrument"],
        "timeframe": view["timeframe"],
        "data_kind": view["data_kind"],
        "objective": view["objective"],
        "difficulty": view["difficulty"],
        "visible_candles": [{"day": i, **{k: candle[k] for k in ("open", "high", "low", "close")}}
                            for i, candle in enumerate(view["candles"])],
        "days_uncovered_since_call": reveal,
    }
