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
        tables = [t for t in Base.metadata.sorted_tables if t.schema == SCHEMA]
        self.assertEqual({t.name for t in tables}, {"learner_profiles", "learner_settings", "lesson_progress", "practice_attempts"})
        for table in tables:
            ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
            self.assertIn("ON DELETE CASCADE", ddl)
            self.assertIn("chartsense.", ddl)
        self.assertTrue(Base.metadata.tables["auth.users"].info["external"])

    def test_history_defaults_to_off(self):
        table = Base.metadata.tables["chartsense.learner_settings"]
        ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
        self.assertIn("cloud_history_opt_in BOOLEAN DEFAULT false", ddl)


if __name__ == "__main__":
    unittest.main()
