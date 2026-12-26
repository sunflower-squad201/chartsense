"""PostgreSQL implementation of Agent 2's Sarita store interface (contract sections 4.1, 5, 6).

Agent 2 owns `backend/sarita_store.py` (the interface and an in-memory version).
The Protocol is repeated here so integration is a one-line import; Agent 0
reconciles the two copies at merge.

Privacy: only hashes are stored for identities and reference IDs. A learner ID is
kept on a voice session, and a conversation summary is written, only when that
learner's cloud_history_opt_in is true, checked inside the writing transaction.
"""
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Callable, List, Literal, Optional, Protocol, Sequence
from uuid import UUID, uuid4

from sqlalchemy import func, select, text, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.engine import Connection, Engine

from . import catalog
from .db_models import LearnerSettings, SaritaConversation, VoiceSession, WebhookEvent

# Two-key advisory lock namespace: (VOICE_LOCK_NAMESPACE, day ordinal).
VOICE_LOCK_NAMESPACE = 0x43530001
SUMMARY_MAX_CHARS = 300


@dataclass(frozen=True)
class Reservation:
    ok: bool
    reason: Optional[Literal["identity", "global"]] = None
    row_id: Optional[str] = None


class SaritaStore(Protocol):
    def count_voice_sessions(self, identity_hash: str, day: date) -> int: ...

    def count_all_voice_sessions(self, day: date) -> int: ...

    def record_voice_session(self, identity_hash: str, reference_hash: str, learner_id: Optional[UUID]) -> None: ...

    def reserve_voice_session(self, identity_hash: str, per_identity_limit: int, global_limit: int, day: date) -> Reservation: ...

    def complete_voice_session(self, row_id: str, reference_hash: str, learner_id: Optional[UUID]) -> None: ...

    def linked_learner_for_reference(self, reference_hash: str) -> Optional[UUID]: ...

    def claim_webhook(self, dedup_hash: str) -> bool: ...

    def save_conversation_summary(
        self, learner_id: UUID, summary: str, topics: Sequence[str], recommended_lesson: Optional[str],
    ) -> None: ...


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _insert(conn: Connection, table):
    return (postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert)(table)


class SqlSaritaStore:
    """Each method runs in its own short transaction."""

    def __init__(self, engine: Optional[Engine] = None, engine_factory: Optional[Callable[[], Engine]] = None):
        if engine is None and engine_factory is None:
            from .db import get_engine
            engine_factory = get_engine
        self._engine = engine
        self._engine_factory = engine_factory

    @property
    def engine(self) -> Engine:
        # Lazy, so importing or constructing the store never opens a connection.
        if self._engine is None:
            self._engine = self._engine_factory()
        return self._engine

    # ---- voice limits ------------------------------------------------------------

    def count_voice_sessions(self, identity_hash: str, day: date) -> int:
        with self.engine.connect() as conn:
            return self._count(conn, day, identity_hash)

    def count_all_voice_sessions(self, day: date) -> int:
        with self.engine.connect() as conn:
            return self._count(conn, day, None)

    @staticmethod
    def _count(conn: Connection, day: date, identity_hash: Optional[str]) -> int:
        query = select(func.count()).select_from(VoiceSession).where(VoiceSession.day == day)
        if identity_hash is not None:
            query = query.where(VoiceSession.identity_hash == identity_hash)
        return int(conn.execute(query).scalar_one())

    @staticmethod
    def _linkable_learner(conn: Connection, learner_id: Optional[UUID]) -> Optional[UUID]:
        """The learner ID only if they are opted into history right now (locks their settings row)."""
        if learner_id is None:
            return None
        row = conn.execute(
            select(LearnerSettings.learner_id)
            .where(LearnerSettings.learner_id == learner_id, LearnerSettings.cloud_history_opt_in.is_(True))
            .with_for_update(read=True)
        ).first()
        return learner_id if row is not None else None

    def record_voice_session(self, identity_hash: str, reference_hash: str, learner_id: Optional[UUID]) -> None:
        """Non-reserving path: records an issued session for today (UTC)."""
        with self.engine.begin() as conn:
            conn.execute(_insert(conn, VoiceSession.__table__).values(
                id=uuid4(), identity_hash=identity_hash, reference_hash=reference_hash, day=utc_today(),
                status="issued", learner_id=self._linkable_learner(conn, learner_id),
            ))

    def reserve_voice_session(self, identity_hash: str, per_identity_limit: int, global_limit: int, day: date) -> Reservation:
        """Atomically check both daily limits and insert a pending row.

        A transaction-scoped advisory lock on the day serialises concurrent
        reservations, so two requests cannot both take the last slot. Pending rows
        count against the limit (a failed provider call still used a slot) unless
        released with `release_voice_session`.
        """
        with self.engine.begin() as conn:
            if conn.dialect.name == "postgresql":
                conn.execute(text("SELECT pg_advisory_xact_lock(:ns, :day)"),
                             {"ns": VOICE_LOCK_NAMESPACE, "day": day.toordinal()})
            if self._count(conn, day, identity_hash) >= per_identity_limit:
                return Reservation(ok=False, reason="identity")
            if self._count(conn, day, None) >= global_limit:
                return Reservation(ok=False, reason="global")
            row_id = uuid4()
            conn.execute(_insert(conn, VoiceSession.__table__).values(
                id=row_id, identity_hash=identity_hash, day=day, status="pending"))
            return Reservation(ok=True, row_id=str(row_id))

    def complete_voice_session(self, row_id: str, reference_hash: str, learner_id: Optional[UUID]) -> None:
        with self.engine.begin() as conn:
            conn.execute(
                update(VoiceSession).where(VoiceSession.id == UUID(str(row_id)))
                .values(reference_hash=reference_hash, status="issued", learner_id=self._linkable_learner(conn, learner_id))
            )

    def release_voice_session(self, row_id: str) -> None:
        """Extra (not in the shared interface): give a slot back when the provider call failed
        before a session existed. Only pending rows can be released."""
        with self.engine.begin() as conn:
            conn.execute(VoiceSession.__table__.delete().where(
                VoiceSession.id == UUID(str(row_id)), VoiceSession.status == "pending"))

    def linked_learner_for_reference(self, reference_hash: str) -> Optional[UUID]:
        with self.engine.connect() as conn:
            return conn.execute(
                select(VoiceSession.learner_id)
                .where(VoiceSession.reference_hash == reference_hash, VoiceSession.learner_id.is_not(None))
            ).scalar()

    # ---- webhooks ----------------------------------------------------------------

    def claim_webhook(self, dedup_hash: str) -> bool:
        """True the first time a delivery hash is seen; False for a retry or duplicate."""
        with self.engine.begin() as conn:
            inserted = conn.execute(
                _insert(conn, WebhookEvent.__table__).values(dedup_hash=dedup_hash)
                .on_conflict_do_nothing(index_elements=["dedup_hash"])
                .returning(WebhookEvent.dedup_hash)
            ).first()
            return inserted is not None

    # ---- consented summaries -----------------------------------------------------

    def save_conversation_summary(
        self, learner_id: UUID, summary: str, topics: Sequence[str], recommended_lesson: Optional[str],
    ) -> None:
        """No-op unless the learner is opted into history at write time.

        The opt-in check takes a share lock on the settings row, so it serialises with
        an opt-out (which updates that row, then deletes summaries in one transaction).
        """
        summary = " ".join((summary or "").split())[:SUMMARY_MAX_CHARS]
        if not summary:
            return
        topic_ids: List[str] = catalog.normalize_concept_ids(list(topics or []))
        lesson = catalog.normalize_lesson_id(recommended_lesson)
        with self.engine.begin() as conn:
            if self._linkable_learner(conn, learner_id) is None:
                return
            conn.execute(_insert(conn, SaritaConversation.__table__).values(
                id=uuid4(), learner_id=learner_id, summary=summary, topics=topic_ids, recommended_lesson=lesson))
