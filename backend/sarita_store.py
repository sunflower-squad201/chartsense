"""Persistence interface for Sarita voice limits, webhook dedup and summaries.

Agent 3 implements the same `SaritaStore` protocol in SQL
(`backend/sarita_store_sql.py`, tables `voice_sessions`, `webhook_events`,
`sarita_conversations`). This module owns the interface and an in-memory
implementation used by tests and local development. Only hashes are stored:
never a raw reference ID, phone number, transcript or email.

Opt-in rule (contract sections 5 and 6): a learner ID is recorded on a voice
session, and a summary is saved, only when that learner has
`cloud_history_opt_in` true at write time. The store enforces this, so callers
pass the signed-in learner ID and the store decides.
"""
import os
import uuid
from dataclasses import dataclass
from datetime import date
from threading import Lock
from typing import Dict, List, Mapping, Optional, Set

from typing_extensions import Literal, Protocol


@dataclass(frozen=True)
class Reservation:
    ok: bool
    reason: Optional[Literal["identity", "global"]]
    row_id: Optional[str]


class SaritaStore(Protocol):
    def reserve_voice_session(self, identity_hash: str, per_identity_limit: int, global_limit: int,
                              day: date) -> Reservation:
        """Atomically count today's sessions and insert a pending row if both limits allow it."""

    def complete_voice_session(self, row_id: str, reference_hash: str, learner_id: Optional[uuid.UUID]) -> None:
        """Attach the hashed provider reference (and, if opted in, the learner) to a reserved row."""

    def count_voice_sessions(self, identity_hash: str, day: date) -> int: ...

    def count_all_voice_sessions(self, day: date) -> int: ...

    def record_voice_session(self, identity_hash: str, reference_hash: str, learner_id: Optional[uuid.UUID]) -> None:
        """Non-reserving insert for today (UTC). The voice route uses reserve + complete instead."""

    def linked_learner_for_reference(self, reference_hash: str) -> Optional[uuid.UUID]: ...

    def consume_recommendation(self, identity_hash: str, per_identity_limit: int, day: date) -> bool:
        """Atomically count this identity's /recommend calls for `day` (UTC) and record one more.

        True when the call is allowed (and now counted); False at the limit (nothing recorded).
        """

    def claim_webhook(self, dedup_hash: str) -> bool:
        """Insert the dedup row; True when this delivery is new (ON CONFLICT DO NOTHING)."""

    def save_conversation_summary(self, learner_id: uuid.UUID, summary: str, topics: List[str],
                                  recommended_lesson: Optional[str]) -> None:
        """Write only if the learner is opted in at write time; otherwise do nothing."""


@dataclass
class _VoiceRow:
    identity_hash: str
    day: date
    reference_hash: Optional[str] = None
    learner_id: Optional[uuid.UUID] = None


def _today() -> date:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).date()


class InMemorySaritaStore:
    """Process-local store. Not durable: on serverless each instance has its own counts."""

    durable = False

    def __init__(self) -> None:
        self._lock = Lock()
        self.voice: Dict[str, _VoiceRow] = {}
        self.webhooks: Set[str] = set()
        self.summaries: List[dict] = []
        self.recommendations: Dict[tuple, int] = {}
        # Stand-in for learner_profiles.cloud_history_opt_in in tests and local runs.
        self.opted_in: Set[uuid.UUID] = set()

    def reserve_voice_session(self, identity_hash, per_identity_limit, global_limit, day):
        with self._lock:
            today = [row for row in self.voice.values() if row.day == day]
            if len(today) >= global_limit:
                return Reservation(False, "global", None)
            if sum(1 for row in today if row.identity_hash == identity_hash) >= per_identity_limit:
                return Reservation(False, "identity", None)
            row_id = str(uuid.uuid4())
            self.voice[row_id] = _VoiceRow(identity_hash, day)
            return Reservation(True, None, row_id)

    def complete_voice_session(self, row_id, reference_hash, learner_id):
        with self._lock:
            row = self.voice.get(row_id)
            if row is not None:
                row.reference_hash = reference_hash
                row.learner_id = learner_id if learner_id in self.opted_in else None

    def count_voice_sessions(self, identity_hash, day):
        with self._lock:
            return sum(1 for row in self.voice.values() if row.day == day and row.identity_hash == identity_hash)

    def count_all_voice_sessions(self, day):
        with self._lock:
            return sum(1 for row in self.voice.values() if row.day == day)

    def record_voice_session(self, identity_hash, reference_hash, learner_id):
        with self._lock:
            self.voice[str(uuid.uuid4())] = _VoiceRow(
                identity_hash, _today(), reference_hash, learner_id if learner_id in self.opted_in else None)

    def linked_learner_for_reference(self, reference_hash):
        with self._lock:
            for row in self.voice.values():
                if row.reference_hash == reference_hash:
                    return row.learner_id
        return None

    def consume_recommendation(self, identity_hash, per_identity_limit, day):
        with self._lock:
            used = self.recommendations.get((identity_hash, day), 0)
            if used >= per_identity_limit:
                return False
            self.recommendations[(identity_hash, day)] = used + 1
            return True

    def claim_webhook(self, dedup_hash):
        with self._lock:
            if dedup_hash in self.webhooks:
                return False
            self.webhooks.add(dedup_hash)
            return True

    def save_conversation_summary(self, learner_id, summary, topics, recommended_lesson):
        with self._lock:
            if learner_id in self.opted_in:
                self.summaries.append({"learner_id": learner_id, "summary": summary,
                                       "topics": list(topics), "recommended_lesson": recommended_lesson})


_store: Optional[SaritaStore] = None
_store_lock = Lock()


def _database_configured() -> bool:
    from .sarita_calls import configured_value, settings
    return bool(configured_value(settings(), "DATABASE_URL"))


def get_store() -> SaritaStore:
    """In-memory unless the SQL implementation is importable and DATABASE_URL is set.

    TODO(Agent 0): when merging m2/learner-state, confirm the class name below
    matches Agent 3's `backend/sarita_store_sql.py` and that it exposes
    `durable = True`. Nothing else needs to change here.
    """
    global _store
    with _store_lock:
        if _store is None:
            store: Optional[SaritaStore] = None
            if _database_configured():
                try:
                    from .sarita_store_sql import SqlSaritaStore  # type: ignore[import-not-found]
                    store = SqlSaritaStore()
                except ImportError:
                    store = None
            _store = store or InMemorySaritaStore()
        return _store


def set_store(store: Optional[SaritaStore]) -> None:
    """Replace the process store (tests), or reset it with None."""
    global _store
    with _store_lock:
        _store = store


def store_is_durable(store: SaritaStore) -> bool:
    return bool(getattr(store, "durable", False))


def memory_store_allowed(config: Mapping[str, str]) -> bool:
    """Local development may use process memory; deployments need the SQL store."""
    from .sarita_calls import configured_value
    return configured_value(config, "SARITA_ALLOW_MEMORY_STORE") == "1" and not os.environ.get("VERCEL")
