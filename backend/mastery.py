"""Concept mastery estimate (contract section 7). Pure: no database, no clock.

Rules, applied to one learner's attempts for one concept:

- not_started:  no attempts.
- practising:   at least one attempt.
- developing:   at least one `sound` assessment.
- demonstrated: `sound` on at least two different scenarios, with at most one
                hint in each of those, and the most recent attempt is not
                `unsupported`.

Lesson completion is not an input, so completion alone never lifts a concept
above `practising`. The result is an estimate built from the learner's own
browser-assessed record, not a trusted grade, and always carries its evidence.
"""
from dataclasses import dataclass
from typing import Dict, Optional, Sequence

NOT_STARTED = "not_started"
PRACTISING = "practising"
DEVELOPING = "developing"
DEMONSTRATED = "demonstrated"
STATUSES = (NOT_STARTED, PRACTISING, DEVELOPING, DEMONSTRATED)
MAX_HINTS_FOR_DEMONSTRATED = 1
SCENARIOS_FOR_DEMONSTRATED = 2


@dataclass(frozen=True)
class AttemptEvidence:
    scenario_id: str
    assessment: Optional[str]  # sound / partial / unsupported, or None for legacy attempts
    hints_used: int


@dataclass(frozen=True)
class MasteryEstimate:
    status: str
    attempt_count: int
    sound_scenario_count: int  # different scenarios read soundly with at most one hint
    hints_used: int            # hints in the attempts counted by sound_scenario_count
    latest_assessment: Optional[str]
    evidence: str


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def estimate(attempts: Sequence[AttemptEvidence]) -> MasteryEstimate:
    """`attempts` must be in chronological order (oldest first)."""
    if not attempts:
        return MasteryEstimate(NOT_STARTED, 0, 0, 0, None, "No practice yet.")
    latest = attempts[-1].assessment
    # Fewest hints among sound attempts, per scenario.
    best_sound: Dict[str, int] = {}
    for attempt in attempts:
        if attempt.assessment == "sound":
            previous = best_sound.get(attempt.scenario_id)
            best_sound[attempt.scenario_id] = attempt.hints_used if previous is None else min(previous, attempt.hints_used)
    qualifying = {s: h for s, h in best_sound.items() if h <= MAX_HINTS_FOR_DEMONSTRATED}
    hints = sum(qualifying.values())

    if len(qualifying) >= SCENARIOS_FOR_DEMONSTRATED and latest != "unsupported":
        status = DEMONSTRATED
    elif best_sound:
        status = DEVELOPING
    else:
        status = PRACTISING

    parts = [_plural(len(attempts), "practice attempt", "practice attempts")]
    if best_sound:
        parts.append(_plural(len(best_sound), "different chart read soundly", "different charts read soundly"))
        if qualifying:
            parts.append(_plural(hints, "hint used", "hints used") + " on the charts that count")
    else:
        parts.append("no chart read soundly yet")
    if latest == "unsupported" and len(qualifying) >= SCENARIOS_FOR_DEMONSTRATED:
        parts.append("latest answer was not supported by the chart")
    evidence = "Estimate: " + ", ".join(parts) + "."
    return MasteryEstimate(status, len(attempts), len(qualifying), hints, latest, evidence)
