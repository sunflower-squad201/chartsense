"""Analytics allowlist: the only event names and props `POST /api/events` accepts.

PROVISIONAL. Agent 4 owns the taxonomy in docs/ANALYTICS.md. This file is meant
to be edited by hand to match it: add or remove an entry in EVENTS, nothing else
changes. Every prop is optional; an unknown event name or prop rejects the request.

Prop values are deliberately not free text: enums, bounded integers or booleans
only, so no transcript, name, phone number or other personal data can arrive here.
"""
from typing import Dict, Tuple, Union

from . import catalog
from .db_models import SESSION_SOURCES
from .sarvam_language import LANGUAGES


class Enum:
    def __init__(self, *values: str):
        self.values = frozenset(values)

    def accepts(self, value: object) -> bool:
        return isinstance(value, str) and value in self.values


class Int:
    def __init__(self, low: int, high: int):
        self.low, self.high = low, high

    def accepts(self, value: object) -> bool:
        return isinstance(value, int) and not isinstance(value, bool) and self.low <= value <= self.high


class Bool:
    def accepts(self, value: object) -> bool:
        return isinstance(value, bool)


Spec = Union[Enum, Int, Bool]

LESSON = Enum(*catalog.LESSON_IDS)
LESSON_OR_NONE = Enum(*catalog.LESSON_IDS, "none")
LANGUAGE = Enum(*LANGUAGES)
SCREEN = Enum("home", "lesson", "market", "lesson_list", "settings")
SOURCE = Enum(*SESSION_SOURCES)

EVENTS: Dict[str, Dict[str, Spec]] = {
    "app_opened": {"screen": SCREEN, "language": LANGUAGE, "signed_in": Bool()},
    "onboarding_completed": {"language": LANGUAGE, "experience": Enum("new", "beginner", "developing")},
    "lesson_started": {"lesson_id": LESSON, "source": SOURCE},
    "lesson_completed": {"lesson_id": LESSON, "source": SOURCE},
    "practice_attempted": {"lesson_id": LESSON, "assessment": Enum(*catalog.ASSESSMENT), "hints_used": Int(0, 20)},
    "hint_requested": {"lesson_id": LESSON, "hint_number": Int(1, 10)},
    "sarita_voice_started": {"language": LANGUAGE, "screen": SCREEN, "language_chosen_by_hand": Bool()},
    "sarita_voice_ended": {"duration_seconds": Int(0, 3600), "ended_by": Enum("learner", "time_limit", "agent", "provider")},
    "sarita_voice_failed": {"reason": Enum(
        "voice_limit_identity", "voice_limit_global", "mic_blocked", "voice_provider_error",
        "voice_not_configured", "network")},
    "lesson_recommended": {"lesson_id": LESSON_OR_NONE, "confidence": Enum(*catalog.CONFIDENCE),
                           "source": Enum("sarita_voice", "sarita_phone", "instructor")},
    "recommended_lesson_opened": {"lesson_id": LESSON},
    "progress_saved": {"lessons_count": Int(0, len(catalog.LESSON_IDS))},
    "sarita_call_options_opened": {"screen": SCREEN},
    "sarita_phone_dialer_opened": {"screen": SCREEN},
    "ai_latency": {"kind": Enum("instructor", "translate", "speak", "transcribe", "recommend", "voice_connect"),
                   "ms": Int(0, 120_000), "ok": Bool()},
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
