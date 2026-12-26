"""Lesson and concept catalogue (contract section 1).

Mirrors docs/catalog.json as Python constants so the deployed backend does not
need the docs folder at runtime. backend/tests/test_catalog.py fails if the two
drift apart; edit docs/catalog.json first (Agent 0 owns it), then this file.
"""
from typing import Dict, List, Optional, Tuple

SCHEMA_VERSION = 1

LESSON_IDS: Tuple[str, ...] = (
    "first", "support-resistance", "role-reversal", "failed-breakout", "insufficient-evidence", "waiting",
)

# Concept ID -> lesson that mainly teaches it.
CONCEPTS: Dict[str, str] = {
    "candle_reading": "first",
    "support": "support-resistance",
    "resistance": "support-resistance",
    "role_reversal": "role-reversal",
    "failed_breakout": "failed-breakout",
    "insufficient_evidence": "insufficient-evidence",
    "waiting": "waiting",
}
CONCEPT_IDS: Tuple[str, ...] = tuple(CONCEPTS)

PROFICIENCY: Tuple[str, ...] = ("new", "beginner", "developing", "unknown")
CONFIDENCE: Tuple[str, ...] = ("low", "medium", "high")
ASSESSMENT: Tuple[str, ...] = ("sound", "partial", "unsupported")


def normalize_lesson_id(value: object) -> Optional[str]:
    """An unknown or missing lesson ID means "no recommendation", never a pass-through."""
    if isinstance(value, str):
        value = value.strip()
        if value in LESSON_IDS:
            return value
    return None


def normalize_concept_ids(values: object, max_items: int = len(CONCEPT_IDS)) -> List[str]:
    """Known concept IDs only, unique, order kept, capped. Accepts a list or a comma-separated string."""
    if isinstance(values, str):
        values = values.split(",")
    if not isinstance(values, (list, tuple)):
        return []
    seen: List[str] = []
    for value in values:
        if isinstance(value, str):
            value = value.strip()
            if value in CONCEPTS and value not in seen:
                seen.append(value)
        if len(seen) >= max_items:
            break
    return seen


def concepts_for_lesson(lesson_id: Optional[str]) -> List[str]:
    return [concept for concept, lesson in CONCEPTS.items() if lesson == lesson_id]


def as_dict() -> dict:
    """The same shape as docs/catalog.json."""
    return {
        "schema_version": SCHEMA_VERSION,
        "lessons": list(LESSON_IDS),
        "concepts": dict(CONCEPTS),
        "proficiency": list(PROFICIENCY),
        "confidence": list(CONFIDENCE),
        "assessment": list(ASSESSMENT),
    }
