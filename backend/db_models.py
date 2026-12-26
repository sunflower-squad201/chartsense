"""Persistent learner state. Guest learning remains browser-local.

The chartsense schema is not exposed through Supabase's public Data API.
Supabase Auth owns auth.users; we reference that identity but never manage it.
"""
from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, ForeignKey, Integer, String, Table, Uuid,
    false, func,
)
from sqlalchemy.orm import DeclarativeBase

SCHEMA = "chartsense"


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
