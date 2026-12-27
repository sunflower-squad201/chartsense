"""Bounded, explicit teaching policy for the synthetic Market Twins demo.

This module has no provider or networking dependency. The model is only called
for an explicit learner question in lab_routes; a replay event stays silent.
A process-local budget limits spend bursts, but it is not a distributed quota
nor a replacement for provider account spending limits.
"""
from __future__ import annotations

import math
import time
from collections import deque
from contextlib import contextmanager
from dataclasses import dataclass
from threading import Lock
from typing import Callable, Iterator, Literal, Optional, TYPE_CHECKING

from .scenario_architect import instructor_context

if TYPE_CHECKING:
    from .market_scout import Dataset
    from .scenario_architect import ScenarioDraft

TeachingEvent = Literal["observe", "request_hint", "replay", "reflection"]
TeachingAction = Literal["ask", "hint", "silence", "reflect"]


@dataclass(frozen=True)
class TeacherDecision:
    action: TeachingAction
    message: Optional[str]


def teacher_context(dataset: Dataset, draft: ScenarioDraft, reveal: int) -> dict:
    """Project validated, already-visible evidence for a single synthetic chart.

    The meaning of evidence indices is explicitly zero-based within the current
    chart, not an index into the underlying dataset. No outcome label, future
    candles, timestamps, reviewer rubric, or private candidate IDs enter model context.
    """
    context = instructor_context(dataset, draft, synthetic_demo=True, reveal=reveal)
    offsets = [
        index - draft.candidate.observation_start
        for index in draft.evidence_indices
    ]
    if any(not 0 <= index < len(context["visible_candles"]) for index in offsets):
        raise ValueError("reaction evidence is outside the visible chart")
    context["visible_reaction_indices"] = offsets
    return context


def decide_event(event: TeachingEvent, context: dict) -> TeacherDecision:
    """Respond to a learner-triggered event; never advance or forecast the chart."""
    if event == "replay":
        return TeacherDecision("silence", None)
    if event == "request_hint":
        # Concrete evidence references are based only on the validated observations.
        # Display ordinal is one-based: the prompt includes the zero-based machine index.
        touches = ", ".join(str(index + 1) for index in context["visible_reaction_indices"][:3])
        return TeacherDecision(
            "hint",
            f"Compare the upper wicks on candles {touches}, counting from the left. "
            "Are their highs near the same area? Then check where the latest body closes.",
        )
    if event == "reflection":
        return TeacherDecision(
            "reflect",
            "What changed in the candles you can see, and what evidence would make you revise your interpretation? "
            "It is reasonable to remain uncertain.",
        )
    if event == "observe":
        return TeacherDecision(
            "ask",
            "Can you identify where price reacted more than once, and describe the latest candle "
            "without guessing what comes next?",
        )
    raise ValueError("unknown teaching event")


class BudgetExceeded(Exception):
    """No provider call was made; the learner can retry or request an offline hint."""

    def __init__(self, retry_after: int):
        super().__init__("model request budget exceeded")
        self.retry_after = retry_after


class ModelBudget:
    """Thread-safe sliding-window and concurrency guard; memory is bounded.

    The default lab guard permits at most 12 calls/60 seconds per worker, with
    at most two in flight. Attempts count even when the provider fails, to avoid
    a burst of failed retries. Different workers have independent budgets.
    """

    def __init__(
        self,
        max_calls: int = 12,
        window_seconds: int = 60,
        max_in_flight: int = 2,
        clock: Callable[[], float] = time.monotonic,
    ):
        if any(type(value) is not int or value < 1 for value in (max_calls, window_seconds, max_in_flight)):
            raise ValueError("budget limits must be positive integers")
        self.max_calls = max_calls
        self.window_seconds = window_seconds
        self.max_in_flight = max_in_flight
        self._clock = clock
        self._recent: deque[float] = deque()
        self._in_flight = 0
        self._lock = Lock()

    @contextmanager
    def admit(self) -> Iterator[None]:
        with self._lock:
            now = self._clock()
            while self._recent and now - self._recent[0] >= self.window_seconds:
                self._recent.popleft()
            if len(self._recent) >= self.max_calls:
                raise BudgetExceeded(max(1, math.ceil(self.window_seconds - (now - self._recent[0]))))
            if self._in_flight >= self.max_in_flight:
                raise BudgetExceeded(2)
            self._recent.append(now)
            self._in_flight += 1
        try:
            yield
        finally:
            with self._lock:
                self._in_flight -= 1
