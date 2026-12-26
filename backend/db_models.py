"""Persistent learner state. Guest learning remains browser-local.

The chartsense schema is not exposed through Supabase's public Data API.
Supabase Auth owns auth.users; we reference that identity but never manage it.
"""
from sqlalchemy import (
    JSON, Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer,
    SmallInteger, String, Table, UniqueConstraint, Uuid, false, func, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase

from .catalog import ASSESSMENT, CONCEPT_IDS, CONFIDENCE, LESSON_IDS, PROFICIENCY

SCHEMA = "chartsense"
# JSONB on PostgreSQL; plain JSON keeps the offline SQLite tests working.
JsonValue = JSON().with_variant(JSONB(), "postgresql")

SESSION_SOURCES = ("home", "sarita_voice", "sarita_phone", "lesson_list", "market")
SESSION_STATUSES = ("started", "completed", "abandoned")
RECOMMENDATION_SOURCES = ("sarita_voice", "instructor")
MASTERY_STATUSES = ("not_started", "practising", "developing", "demonstrated")
VOICE_STATUSES = ("pending", "issued", "failed")
WEBHOOK_STATUSES = ("received", "processed", "rejected")


def one_of(column: str, values) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class Base(DeclarativeBase):
    pass


# External identity table: exclude it from Alembic autogeneration.
Table("users", Base.metadata, Column("id", Uuid, primary_key=True), schema="auth", info={"external": True})


class LearnerProfile(Base):
    __tablename__ = "learner_profiles"
    __table_args__ = {"schema": SCHEMA}
    id = Column(Uuid, ForeignKey("auth.users.id", ondelete="CASCADE"), primary_key=True)
    experience = Column(String(24), nullable=False, server_default="beginner")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class LearnerSettings(Base):
    __tablename__ = "learner_settings"
    __table_args__ = {"schema": SCHEMA}
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), primary_key=True)
    language = Column(String(24), nullable=False, server_default="en-IN")
    look = Column(String(24), nullable=False, server_default="gallery")
    voice_enabled = Column(Boolean, nullable=False, server_default="true")
    cloud_history_opt_in = Column(Boolean, nullable=False, server_default=false())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class LessonProgress(Base):
    __tablename__ = "lesson_progress"
    __table_args__ = {"schema": SCHEMA}
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), primary_key=True)
    lesson_id = Column(String(80), primary_key=True)
    started_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)


class PracticeAttempt(Base):
    __tablename__ = "practice_attempts"
    __table_args__ = (
        CheckConstraint("stance IN ('holds', 'breaks', 'unsure')", name="ck_attempt_stance"),
        CheckConstraint("hints_used >= 0", name="ck_attempt_hints"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), nullable=False, index=True)
    scenario_id = Column(String(100), nullable=False)
    stance = Column(String(12), nullable=False)
    # A structured observation, not a trade recommendation or a raw conversation.
    outcome = Column(String(24), nullable=True)
    hints_used = Column(Integer, nullable=False, server_default="0")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    # 0002: journey grouping, concepts practised, browser-side assessment, idempotency.
    session_id = Column(Uuid, nullable=True)
    concept_ids = Column(JsonValue, nullable=False, server_default=text("'[]'"))
    assessment = Column(String(12), nullable=True)
    client_attempt_id = Column(Uuid, nullable=True)


PracticeAttempt.__table__.append_constraint(
    CheckConstraint(one_of("assessment", ASSESSMENT), name="ck_attempt_assessment"))
PracticeAttempt.__table__.append_constraint(
    UniqueConstraint("learner_id", "client_attempt_id", name="uq_attempt_client_id"))
# Composite key: an attempt can only point at a session owned by the same learner.
PracticeAttempt.__table__.append_constraint(ForeignKeyConstraint(
    ["learner_id", "session_id"], ["chartsense.learning_sessions.learner_id", "chartsense.learning_sessions.id"],
    ondelete="CASCADE", name="fk_attempt_session_same_learner"))


class LessonRecommendation(Base):
    """A recommendation the signed-in learner accepted or dismissed (contract section 2 shape)."""
    __tablename__ = "lesson_recommendations"
    __table_args__ = (
        CheckConstraint(one_of("recommended_lesson", LESSON_IDS), name="ck_rec_lesson"),
        CheckConstraint(one_of("learner_proficiency", PROFICIENCY), name="ck_rec_proficiency"),
        CheckConstraint(one_of("confidence", CONFIDENCE), name="ck_rec_confidence"),
        CheckConstraint(one_of("source", RECOMMENDATION_SOURCES), name="ck_rec_source"),
        UniqueConstraint("learner_id", "id", name="uq_rec_learner_id"),
        Index("ix_chartsense_rec_learner_created", "learner_id", "created_at"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), nullable=False)
    recommended_lesson = Column(String(40), nullable=False)
    practice_concepts = Column(JsonValue, nullable=False, server_default=text("'[]'"))
    topics_discussed = Column(JsonValue, nullable=False, server_default=text("'[]'"))
    learner_proficiency = Column(String(12), nullable=False, server_default="unknown")
    confidence = Column(String(8), nullable=False)
    detected_language = Column(String(16), nullable=True)
    reason = Column(String(160), nullable=False, server_default="")
    source = Column(String(16), nullable=False)
    accepted = Column(Boolean, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class LearningSession(Base):
    """One pass through a lesson, so attempts and recommendations form a journey."""
    __tablename__ = "learning_sessions"
    __table_args__ = (
        CheckConstraint(one_of("lesson_id", LESSON_IDS), name="ck_session_lesson"),
        CheckConstraint(one_of("source", SESSION_SOURCES), name="ck_session_source"),
        CheckConstraint(one_of("status", SESSION_STATUSES), name="ck_session_status"),
        UniqueConstraint("learner_id", "id", name="uq_session_learner_id"),
        ForeignKeyConstraint(
            ["learner_id", "recommendation_id"],
            ["chartsense.lesson_recommendations.learner_id", "chartsense.lesson_recommendations.id"],
            ondelete="CASCADE", name="fk_session_rec_same_learner"),
        Index("ix_chartsense_sessions_learner_started", "learner_id", "started_at"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), nullable=False)
    lesson_id = Column(String(40), nullable=False)
    source = Column(String(16), nullable=False)
    recommendation_id = Column(Uuid, nullable=True)
    status = Column(String(12), nullable=False, server_default="started")
    started_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    ended_at = Column(DateTime(timezone=True), nullable=True)


class ConceptMastery(Base):
    """Derived from practice_attempts by backend.mastery.estimate; rebuildable at any time."""
    __tablename__ = "concept_mastery"
    __table_args__ = (
        CheckConstraint(one_of("concept_id", CONCEPT_IDS), name="ck_mastery_concept"),
        CheckConstraint(one_of("status", MASTERY_STATUSES), name="ck_mastery_status"),
        {"schema": SCHEMA},
    )
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), primary_key=True)
    concept_id = Column(String(32), primary_key=True)
    status = Column(String(16), nullable=False)
    attempt_count = Column(Integer, nullable=False, server_default="0")
    sound_scenario_count = Column(Integer, nullable=False, server_default="0")
    hints_used = Column(Integer, nullable=False, server_default="0")
    evidence = Column(String(240), nullable=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class SaritaConversation(Base):
    """Consented learning summary. Written only while cloud_history_opt_in is true. Never a transcript."""
    __tablename__ = "sarita_conversations"
    __table_args__ = (
        CheckConstraint(one_of("recommended_lesson", LESSON_IDS), name="ck_conversation_lesson"),
        Index("ix_chartsense_conversations_learner_created", "learner_id", "created_at"),
        Index("ix_chartsense_conversations_created", "created_at"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), nullable=False)
    summary = Column(String(300), nullable=False)
    topics = Column(JsonValue, nullable=False, server_default=text("'[]'"))
    recommended_lesson = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class VoiceSession(Base):
    """Voice issuance ledger: daily limits and webhook correlation. Hashes only."""
    __tablename__ = "voice_sessions"
    __table_args__ = (
        CheckConstraint(one_of("status", VOICE_STATUSES), name="ck_voice_status"),
        Index("ix_chartsense_voice_day_identity", "day", "identity_hash"),
        Index("ix_chartsense_voice_created", "created_at"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    identity_hash = Column(String(128), nullable=False)
    reference_hash = Column(String(128), nullable=True, unique=True)
    day = Column(Date, nullable=False)  # UTC day the limit is counted against
    status = Column(String(8), nullable=False, server_default="pending")
    # Set only when the learner was signed in and opted into history at issuance.
    learner_id = Column(Uuid, ForeignKey("chartsense.learner_profiles.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class RecommendUsage(Base):
    """Per-identity daily counter for POST /api/sarita/recommend. Hashes only."""
    __tablename__ = "recommend_usage"
    __table_args__ = (
        CheckConstraint("count >= 0", name="ck_recommend_usage_count"),
        Index("ix_chartsense_recommend_usage_updated", "updated_at"),
        {"schema": SCHEMA},
    )
    identity_hash = Column(String(128), primary_key=True)
    day = Column(Date, primary_key=True)  # UTC day
    count = Column(Integer, nullable=False, server_default="0")
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class WebhookEvent(Base):
    """Durable deduplication of Sarvam deliveries."""
    __tablename__ = "webhook_events"
    __table_args__ = (
        CheckConstraint(one_of("status", WEBHOOK_STATUSES), name="ck_webhook_status"),
        Index("ix_chartsense_webhook_received", "received_at"),
        {"schema": SCHEMA},
    )
    dedup_hash = Column(String(128), primary_key=True)
    status = Column(String(12), nullable=False, server_default="received")
    received_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AnalyticsEvent(Base):
    """Anonymous first-party analytics: random install ID, allowlisted names and props, no learner ID or IP."""
    __tablename__ = "analytics_events"
    __table_args__ = (
        Index("ix_chartsense_analytics_received", "received_at"),
        Index("ix_chartsense_analytics_name_occurred", "name", "occurred_at"),
        {"schema": SCHEMA},
    )
    id = Column(Uuid, primary_key=True)
    install_id = Column(Uuid, nullable=False)
    name = Column(String(48), nullable=False)
    schema_version = Column(SmallInteger, nullable=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    props = Column(JsonValue, nullable=False, server_default=text("'{}'"))
    received_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
