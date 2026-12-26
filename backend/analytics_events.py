"""Analytics allowlist: the only event names and props `POST /api/events` accepts.

Mirrors docs/ANALYTICS.md (the source of truth, Agent 4). Edit by hand to match
it: add or remove an entry in EVENTS, nothing else changes. Every prop is optional; an unknown event name or prop rejects the request.

Prop values are deliberately not free text: enums, bounded integers or booleans
only, so no transcript, name, phone number or other personal data can arrive here.
"""
import re
from typing import Dict, Tuple, Union

from . import catalog
from .db_models import SESSION_SOURCES
from .sarvam_language import LANGUAGES


class Enum:
    def __init__(self, *values: str, nullable: bool = False):
        self.values = frozenset(values)
        self.nullable = nullable

    def accepts(self, value: object) -> bool:
        if value is None:
            return self.nullable
        return isinstance(value, str) and value in self.values


class Int:
    def __init__(self, low: int, high: int):
        self.low, self.high = low, high

    def accepts(self, value: object) -> bool:
        return isinstance(value, int) and not isinstance(value, bool) and self.low <= value <= self.high


class Bool:
    def accepts(self, value: object) -> bool:
        return isinstance(value, bool)


class Uuid:
    PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)

    def accepts(self, value: object) -> bool:
        return isinstance(value, str) and bool(self.PATTERN.fullmatch(value))


Spec = Union[Enum, Int, Bool, Uuid]

LESSON = Enum(*catalog.LESSON_IDS)
LANGUAGE = Enum(*LANGUAGES)
SOURCE = Enum(*SESSION_SOURCES)
CALL_FROM = Enum("home", "chat", "first-visit", "lesson", "market")
REC_SOURCE = Enum("sarita_voice", "sarita_phone", "text")

EVENTS: Dict[str, Dict[str, Spec]] = {
    "app_opened": {"returning": Bool(), "ui_language": LANGUAGE},
    "onboarding_completed": {"choice": Enum("start", "lessons", "ask", "market", "home")},
    "lesson_started": {"lesson_id": LESSON, "session_id": Uuid(), "source": SOURCE, "recommended": Bool()},
    "lesson_completed": {"lesson_id": LESSON, "session_id": Uuid(), "duration_s": Int(0, 7200), "hints_used": Int(0, 50)},
    "practice_attempted": {"lesson_id": LESSON, "session_id": Uuid(), "attempt_number": Int(1, 100),
                           "assessment": Enum(*catalog.ASSESSMENT), "hints_used": Int(0, 50)},
    "hint_requested": {"lesson_id": LESSON, "session_id": Uuid(), "phase": Enum("mark", "decide", "other")},
    "sarita_voice_started": {"voice_session_id": Uuid(), "from": Enum("home", "lesson", "market"),
                             "language_mode": Enum("auto", "manual"), "language": Enum(*LANGUAGES, nullable=True)},
    "sarita_voice_ended": {"voice_session_id": Uuid(), "duration_s": Int(0, 3600),
                           "ended_by": Enum("learner", "agent", "time_limit", "error", "network"),
                           "interruptions": Int(0, 200)},
    "sarita_voice_failed": {"voice_session_id": Uuid(), "stage": Enum("session", "microphone", "connect", "mid_call"),
                            "code": Enum("voice_limit_identity", "voice_limit_global", "mic_blocked",
                                         "voice_provider_error", "voice_not_configured", "network", "unknown")},
    "lesson_recommended": {"recommendation_source": REC_SOURCE, "lesson_id": Enum(*catalog.LESSON_IDS, nullable=True),
                           "confidence": Enum(*catalog.CONFIDENCE), "detected_language": Enum(*LANGUAGES, nullable=True)},
    "recommended_lesson_opened": {"recommendation_source": REC_SOURCE, "lesson_id": LESSON},
    "progress_saved": {"trigger": Enum("sign_in", "manual", "auto"), "lessons_done": Int(0, len(catalog.LESSON_IDS))},
    "sarita_call_options_opened": {"from": CALL_FROM, "how": Enum("phone", "code")},
    "sarita_phone_dialer_opened": {"from": CALL_FROM},
    "ai_latency": {"provider": Enum("instructor", "recommend", "translate", "voice_issue"), "ms": Int(0, 120_000),
                   "outcome": Enum("ok", "error", "timeout"), "fallback_used": Bool()},
}
SCHEMA_VERSIONS: Tuple[int, ...] = (1,)


def validate_props(name: str, props: Dict[str, object]) -> None:
    """Raise ValueError naming the first problem; never echo the value itself."""
    spec = EVENTS.get(name)
    if spec is None:
        raise ValueError("Unknown event name.")
    for key, value in props.items():
        rule = spec.get(key)
        if rule is None:
            raise ValueError(f"Unknown prop {key!r} for {name}." if key.isidentifier() and len(key) <= 40 else "Unknown prop.")
        if not rule.accepts(value):
            raise ValueError(f"Invalid value for {key}.")
