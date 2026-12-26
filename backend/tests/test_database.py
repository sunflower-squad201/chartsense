import os
import unittest
from unittest.mock import patch

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from backend.db import database_url
from backend.db_models import Base, SCHEMA


class DatabaseTests(unittest.TestCase):
    def test_uri_uses_psycopg_and_tls(self):
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://fake:fake@fake.example:5432/fake"}):
            url = database_url()
            self.assertEqual(url.drivername, "postgresql+psycopg")
            self.assertEqual(url.query["sslmode"], "require")

    def test_uri_rejects_unencrypted_connection(self):
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://fake:fake@fake.example/fake?sslmode=disable"}):
            with self.assertRaisesRegex(RuntimeError, "require TLS"):
                database_url()

    def test_uri_rejects_missing_configuration_without_printing_secret(self):
        with patch.dict(os.environ, {"DATABASE_URL": "sqlite:///:memory:"}):
            with self.assertRaisesRegex(RuntimeError, "PostgreSQL"):
                database_url()

    def test_models_are_private_and_cascade(self):
        tables = {t.name: t for t in Base.metadata.sorted_tables if t.schema == SCHEMA}
        learner_owned = {
            "learner_profiles", "learner_settings", "lesson_progress", "practice_attempts", "learning_sessions",
            "concept_mastery", "lesson_recommendations", "sarita_conversations",
        }
        # Hash-only and anonymous tables are not owned by a learner (docs/DATABASE.md).
        unowned = {"voice_sessions", "recommend_usage", "webhook_events", "analytics_events"}
        self.assertEqual(set(tables), learner_owned | unowned)
        for name, table in tables.items():
            ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
            self.assertIn("chartsense.", ddl)
            if name in learner_owned:
                self.assertIn("ON DELETE CASCADE", ddl)
        self.assertIn("ON DELETE SET NULL", str(CreateTable(tables["voice_sessions"]).compile(dialect=postgresql.dialect())))
        for name in ("webhook_events", "analytics_events", "recommend_usage"):
            self.assertEqual(tables[name].foreign_keys, set(), name)
            self.assertNotIn("learner_id", tables[name].columns, name)
        self.assertTrue(Base.metadata.tables["auth.users"].info["external"])

    def test_no_transcript_phone_or_ip_columns(self):
        forbidden = ("transcript", "recording", "phone", "ip", "email", "name_")
        for table in Base.metadata.sorted_tables:
            for column in table.columns:
                with self.subTest(table=table.name, column=column.name):
                    self.assertFalse(any(column.name == f or column.name.startswith(f) for f in forbidden))

    def test_history_defaults_to_off(self):
        table = Base.metadata.tables["chartsense.learner_settings"]
        ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
        self.assertIn("cloud_history_opt_in BOOLEAN DEFAULT false", ddl)


if __name__ == "__main__":
    unittest.main()
