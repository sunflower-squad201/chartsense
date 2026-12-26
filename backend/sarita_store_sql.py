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
from .db_models import LearnerSettings, RecommendUsage, SaritaConversation, VoiceSession, WebhookEvent

# Two-key advisory lock namespace: (VOICE_LOCK_NAMESPACE, day ordinal).
VOICE_LOCK_NAMESPACE = 0x43530001
SUMMARY_MAX_CHARS = 300


@dataclass(frozen=True)
class Reservation:
    ok: bool
    reason: Optional[Literal["identity", "global"]]
    row_id: Optional[str]


class SaritaStore(Protocol):
    def count_voice_sessions(self, identity_hash: str, day: date) -> int: ...

    def count_all_voice_sessions(self, day: date) -> int: ...

    def record_voice_session(self, identity_hash: str, reference_hash: str, learner_id: Optional[UUID]) -> None: ...

    def reserve_voice_session(self, identity_hash: str, per_identity_limit: int, global_limit: int, day: date) -> Reservation: ...

    def complete_voice_session(self, row_id: str, reference_hash: str, learner_id: Optional[UUID]) -> None: ...

    def linked_learner_for_reference(self, reference_hash: str) -> Optional[UUID]: ...

    def consume_recommendation(self, identity_hash: str, per_identity_limit: int, day: date) -> bool: ...

    def claim_webhook(self, dedup_hash: str) -> bool: ...

    def save_conversation_summary(
        self, learner_id: UUID, summary: str, topics: List[str], recommended_lesson: Optional[str],
    ) -> None: ...


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _insert(conn: Connection, table):
    return (postgresql.insert if conn.dialect.name == "postgresql" else sqlite.insert)(table)


class SqlSaritaStore:
    """Each method runs in its own short transaction."""

    durable = True  # voice issuance refuses to run on a non-durable (in-memory) store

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
        count against the limit, and so do rows marked failed by
        `release_voice_session` (Agent 2's decision: a timed-out provider call may
        already have opened a billable session).
        """
        with self.engine.begin() as conn:
            if conn.dialect.name == "postgresql":
                conn.execute(text("SELECT pg_advisory_xact_lock(:ns, :day)"),
                             {"ns": VOICE_LOCK_NAMESPACE, "day": day.toordinal()})
            # Same order as Agent 2's in-memory store: global first, then identity.
            if self._count(conn, day, None) >= global_limit:
                return Reservation(ok=False, reason="global", row_id=None)
            if self._count(conn, day, identity_hash) >= per_identity_limit:
                return Reservation(ok=False, reason="identity", row_id=None)
            row_id = uuid4()
            conn.execute(_insert(conn, VoiceSession.__table__).values(
                id=row_id, identity_hash=identity_hash, day=day, status="pending"))
            return Reservation(ok=True, reason=None, row_id=str(row_id))

    def complete_voice_session(self, row_id: str, reference_hash: str, learner_id: Optional[UUID]) -> None:
        with self.engine.begin() as conn:
            conn.execute(
                update(VoiceSession).where(VoiceSession.id == UUID(str(row_id)))
                .values(reference_hash=reference_hash, status="issued", learner_id=self._linkable_learner(conn, learner_id))
            )

    def release_voice_session(self, row_id: str) -> None:
        """Mark a reservation failed after a provider error. The row stays and still counts
        against both daily limits. Only pending rows change; issued rows are left alone."""
        with self.engine.begin() as conn:
            conn.execute(update(VoiceSession).where(
                VoiceSession.id == UUID(str(row_id)), VoiceSession.status == "pending").values(status="failed"))

    def linked_learner_for_reference(self, reference_hash: str) -> Optional[UUID]:
        with self.engine.connect() as conn:
            return conn.execute(
                select(VoiceSession.learner_id)
                .where(VoiceSession.reference_hash == reference_hash, VoiceSession.learner_id.is_not(None))
            ).scalar()

    # ---- /recommend usage --------------------------------------------------------

    def consume_recommendation(self, identity_hash: str, per_identity_limit: int, day: date) -> bool:
        """Atomically count this identity's /recommend calls for `day` (UTC) and record one more.

        True when allowed (and now counted); False at the limit (nothing recorded). One
        upsert statement: the row lock taken by ON CONFLICT serialises concurrent calls,
        and the WHERE clause refuses the increment at the limit.
        """
        if per_identity_limit <= 0:
            return False
        table = RecommendUsage.__table__
        with self.engine.begin() as conn:
            statement = _insert(conn, table).values(identity_hash=identity_hash, day=day, count=1)
            statement = statement.on_conflict_do_update(
                index_elements=["identity_hash", "day"],
                set_={"count": table.c.count + 1, "updated_at": func.now()},
                where=table.c.count < per_identity_limit,
            ).returning(table.c.count)
            return conn.execute(statement).first() is not None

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
