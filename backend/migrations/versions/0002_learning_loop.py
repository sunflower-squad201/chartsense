"""Learning loop: sessions, attempt extensions, mastery, recommendations, consented summaries,
voice issuance ledger, webhook deduplication and anonymous analytics.

See docs/DATABASE.md for each table's purpose, ownership, retention and access.
Value lists are frozen here on purpose; a catalogue change needs a new migration.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_learning_loop"
down_revision = "0001_learner_state"
branch_labels = None
depends_on = None
SCHEMA = "chartsense"

LESSONS = ("first", "support-resistance", "role-reversal", "failed-breakout", "insufficient-evidence", "waiting")
CONCEPTS = ("candle_reading", "support", "resistance", "role_reversal", "failed_breakout", "insufficient_evidence", "waiting")
NEW_TABLES = (
    "lesson_recommendations", "learning_sessions", "concept_mastery", "sarita_conversations",
    "voice_sessions", "recommend_usage", "webhook_events", "analytics_events",
)


def one_of(column, values):
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def created_at(name="created_at"):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def learner_fk(**kwargs):
    return sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), **kwargs)


def jsonb(name, default):
    return sa.Column(name, postgresql.JSONB(), nullable=False, server_default=sa.text(f"'{default}'::jsonb"))


def upgrade():
    op.create_table(
        "lesson_recommendations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        learner_fk(nullable=False),
        sa.Column("recommended_lesson", sa.String(40), nullable=False),
        jsonb("practice_concepts", "[]"),
        jsonb("topics_discussed", "[]"),
        sa.Column("learner_proficiency", sa.String(12), nullable=False, server_default="unknown"),
        sa.Column("confidence", sa.String(8), nullable=False),
        sa.Column("detected_language", sa.String(16), nullable=True),
        sa.Column("reason", sa.String(160), nullable=False, server_default=""),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("accepted", sa.Boolean(), nullable=False),
        created_at(),
        sa.CheckConstraint(one_of("recommended_lesson", LESSONS), name="ck_rec_lesson"),
        sa.CheckConstraint(one_of("learner_proficiency", ("new", "beginner", "developing", "unknown")), name="ck_rec_proficiency"),
        sa.CheckConstraint(one_of("confidence", ("low", "medium", "high")), name="ck_rec_confidence"),
        sa.CheckConstraint(one_of("source", ("sarita_voice", "instructor")), name="ck_rec_source"),
        sa.UniqueConstraint("learner_id", "id", name="uq_rec_learner_id"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_rec_learner_created", "lesson_recommendations", ["learner_id", "created_at"], schema=SCHEMA)

    op.create_table(
        "learning_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        learner_fk(nullable=False),
        sa.Column("lesson_id", sa.String(40), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("recommendation_id", sa.Uuid(), nullable=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="started"),
        created_at("started_at"),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(one_of("lesson_id", LESSONS), name="ck_session_lesson"),
        sa.CheckConstraint(one_of("source", ("home", "sarita_voice", "sarita_phone", "lesson_list", "market")), name="ck_session_source"),
        sa.CheckConstraint(one_of("status", ("started", "completed", "abandoned")), name="ck_session_status"),
        sa.UniqueConstraint("learner_id", "id", name="uq_session_learner_id"),
        sa.ForeignKeyConstraint(
            ["learner_id", "recommendation_id"],
            ["chartsense.lesson_recommendations.learner_id", "chartsense.lesson_recommendations.id"],
            ondelete="CASCADE", name="fk_session_rec_same_learner"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_sessions_learner_started", "learning_sessions", ["learner_id", "started_at"], schema=SCHEMA)

    # Extend practice_attempts. Existing rows keep NULL assessment and no concepts.
    op.add_column("practice_attempts", sa.Column("session_id", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.add_column("practice_attempts", jsonb("concept_ids", "[]"), schema=SCHEMA)
    op.add_column("practice_attempts", sa.Column("assessment", sa.String(12), nullable=True), schema=SCHEMA)
    op.add_column("practice_attempts", sa.Column("client_attempt_id", sa.Uuid(), nullable=True), schema=SCHEMA)
    op.create_check_constraint("ck_attempt_assessment", "practice_attempts",
                               one_of("assessment", ("sound", "partial", "unsupported")), schema=SCHEMA)
    op.create_unique_constraint("uq_attempt_client_id", "practice_attempts", ["learner_id", "client_attempt_id"], schema=SCHEMA)
    op.create_foreign_key(
        "fk_attempt_session_same_learner", "practice_attempts", "learning_sessions",
        ["learner_id", "session_id"], ["learner_id", "id"],
        source_schema=SCHEMA, referent_schema=SCHEMA, ondelete="CASCADE")

    op.create_table(
        "concept_mastery",
        learner_fk(primary_key=True),
        sa.Column("concept_id", sa.String(32), primary_key=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sound_scenario_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("hints_used", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("evidence", sa.String(240), nullable=False),
        created_at("updated_at"),
        sa.CheckConstraint(one_of("concept_id", CONCEPTS), name="ck_mastery_concept"),
        sa.CheckConstraint(one_of("status", ("not_started", "practising", "developing", "demonstrated")), name="ck_mastery_status"),
        schema=SCHEMA,
    )

    op.create_table(
        "sarita_conversations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        learner_fk(nullable=False),
        sa.Column("summary", sa.String(300), nullable=False),
        jsonb("topics", "[]"),
        sa.Column("recommended_lesson", sa.String(40), nullable=True),
        created_at(),
        sa.CheckConstraint(one_of("recommended_lesson", LESSONS), name="ck_conversation_lesson"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_conversations_learner_created", "sarita_conversations", ["learner_id", "created_at"], schema=SCHEMA)
    op.create_index("ix_chartsense_conversations_created", "sarita_conversations", ["created_at"], schema=SCHEMA)

    op.create_table(
        "voice_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("identity_hash", sa.String(128), nullable=False),
        sa.Column("reference_hash", sa.String(128), nullable=True, unique=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("status", sa.String(8), nullable=False, server_default="pending"),
        sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("chartsense.learner_profiles.id", ondelete="SET NULL"), nullable=True),
        created_at(),
        sa.CheckConstraint(one_of("status", ("pending", "issued", "failed")), name="ck_voice_status"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_voice_day_identity", "voice_sessions", ["day", "identity_hash"], schema=SCHEMA)
    op.create_index("ix_chartsense_voice_created", "voice_sessions", ["created_at"], schema=SCHEMA)

    op.create_table(
        "recommend_usage",
        sa.Column("identity_hash", sa.String(128), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False, server_default="0"),
        created_at("updated_at"),
        sa.CheckConstraint("count >= 0", name="ck_recommend_usage_count"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_recommend_usage_updated", "recommend_usage", ["updated_at"], schema=SCHEMA)

    op.create_table(
        "webhook_events",
        sa.Column("dedup_hash", sa.String(128), primary_key=True),
        sa.Column("status", sa.String(12), nullable=False, server_default="received"),
        created_at("received_at"),
        sa.CheckConstraint(one_of("status", ("received", "processed", "rejected")), name="ck_webhook_status"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_webhook_received", "webhook_events", ["received_at"], schema=SCHEMA)

    op.create_table(
        "analytics_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("install_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(48), nullable=False),
        sa.Column("schema_version", sa.SmallInteger(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        jsonb("props", "{}"),
        created_at("received_at"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_analytics_received", "analytics_events", ["received_at"], schema=SCHEMA)
    op.create_index("ix_chartsense_analytics_name_occurred", "analytics_events", ["name", "occurred_at"], schema=SCHEMA)

    # Same posture as 0001: no browser-role access, RLS on with no policies.
    for table in NEW_TABLES:
        op.execute(f"REVOKE ALL ON TABLE chartsense.{table} FROM PUBLIC, anon, authenticated")
        op.execute(f"ALTER TABLE chartsense.{table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    # Destroys learning-loop data. Back up and decide explicitly before running on real data.
    op.drop_constraint("fk_attempt_session_same_learner", "practice_attempts", schema=SCHEMA, type_="foreignkey")
    op.drop_constraint("uq_attempt_client_id", "practice_attempts", schema=SCHEMA, type_="unique")
    op.drop_constraint("ck_attempt_assessment", "practice_attempts", schema=SCHEMA, type_="check")
    for column in ("client_attempt_id", "assessment", "concept_ids", "session_id"):
        op.drop_column("practice_attempts", column, schema=SCHEMA)
    for table in ("analytics_events", "webhook_events", "recommend_usage", "voice_sessions", "sarita_conversations",
                  "concept_mastery", "learning_sessions", "lesson_recommendations"):
        op.drop_table(table, schema=SCHEMA)
