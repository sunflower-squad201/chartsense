"""Create private learner state; identity is managed by Supabase Auth."""

from alembic import op
import sqlalchemy as sa

revision = "0001_learner_state"
down_revision = None
branch_labels = None
depends_on = None
SCHEMA = "chartsense"


def upgrade():
    op.execute("CREATE SCHEMA chartsense")
    op.execute("REVOKE ALL ON SCHEMA chartsense FROM PUBLIC, anon, authenticated")
    op.create_table(
        "learner_profiles",
        sa.Column("id", sa.Uuid(), sa.ForeignKey("auth.users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("experience", sa.String(24), nullable=False, server_default="beginner"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_table(
        "learner_settings",
        sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("language", sa.String(24), nullable=False, server_default="en-IN"),
        sa.Column("look", sa.String(24), nullable=False, server_default="gallery"),
        sa.Column("voice_enabled", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("cloud_history_opt_in", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_table(
        "lesson_progress",
        sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("lesson_id", sa.String(80), primary_key=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        schema=SCHEMA,
    )
    op.create_table(
        "practice_attempts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("learner_id", sa.Uuid(), sa.ForeignKey("chartsense.learner_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scenario_id", sa.String(100), nullable=False),
        sa.Column("stance", sa.String(12), nullable=False),
        sa.Column("outcome", sa.String(24), nullable=True),
        sa.Column("hints_used", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("stance IN ('holds', 'breaks', 'unsure')", name="ck_attempt_stance"),
        sa.CheckConstraint("hints_used >= 0", name="ck_attempt_hints"),
        schema=SCHEMA,
    )
    op.create_index("ix_chartsense_practice_attempts_learner_id", "practice_attempts", ["learner_id"], schema=SCHEMA)
    # Defense in depth: no direct browser-role access. Backend access and auth endpoints are a later migration.
    for table in ("learner_profiles", "learner_settings", "lesson_progress", "practice_attempts"):
        op.execute(f"REVOKE ALL ON TABLE chartsense.{table} FROM PUBLIC, anon, authenticated")
        op.execute(f"ALTER TABLE chartsense.{table} ENABLE ROW LEVEL SECURITY")
    op.execute("REVOKE ALL ON TABLE public.chartsense_alembic_version FROM PUBLIC, anon, authenticated")
    op.execute("ALTER TABLE public.chartsense_alembic_version ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_index("ix_chartsense_practice_attempts_learner_id", table_name="practice_attempts", schema=SCHEMA)
    op.drop_table("practice_attempts", schema=SCHEMA)
    op.drop_table("lesson_progress", schema=SCHEMA)
    op.drop_table("learner_settings", schema=SCHEMA)
    op.drop_table("learner_profiles", schema=SCHEMA)
    op.execute("DROP SCHEMA chartsense")
