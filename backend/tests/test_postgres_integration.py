"""Live PostgreSQL checks for migration 0002, the routes, the SQL store and retention.

Skipped unless CHARTSENSE_TEST_DATABASE_URL points at a THROWAWAY local server,
for example:

    CHARTSENSE_TEST_DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:55432/postgres

The test creates and drops its own database on that server, plus Supabase-like
`anon` / `authenticated` roles and an `auth.users` table. It refuses any host
other than localhost, so it can never touch the Supabase project.
"""
import os
import threading
import unittest
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from backend import retention
from backend.db_models import Base
from backend.sarita_store_sql import SqlSaritaStore
from backend.tests.learner_app import USER_A, USER_B, LearnerAppMixin

RAW_URL = os.environ.get("CHARTSENSE_TEST_DATABASE_URL", "")
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _local_url():
    if not RAW_URL:
        return None
    url = make_url(RAW_URL)
    if url.host not in LOCAL_HOSTS:
        raise RuntimeError("CHARTSENSE_TEST_DATABASE_URL must point at a local throwaway server.")
    return url.set(drivername="postgresql+psycopg")


def alembic(connection, command, revision):
    from alembic import command as commands
    from alembic.config import Config
    config = Config(os.path.join(ROOT, "alembic.ini"))
    config.attributes["connection"] = connection
    getattr(commands, command)(config, revision)


@unittest.skipUnless(RAW_URL, "set CHARTSENSE_TEST_DATABASE_URL to a local throwaway PostgreSQL to run")
class PostgresIntegrationTests(LearnerAppMixin, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = _local_url()
        cls.db_name = f"chartsense_test_{uuid4().hex[:10]}"
        cls.admin = create_engine(server, isolation_level="AUTOCOMMIT")
        with cls.admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{cls.db_name}"'))
            for role in ("anon", "authenticated"):
                conn.execute(text(f"DO $$ BEGIN CREATE ROLE {role} NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$"))
        cls.pg = create_engine(server.set(database=cls.db_name), pool_size=10, max_overflow=20)
        with cls.pg.begin() as conn:
            conn.execute(text("CREATE SCHEMA auth"))
            conn.execute(text("CREATE TABLE auth.users (id uuid PRIMARY KEY)"))
        # Reversibility: up to head, down to 0001, up again.
        with cls.pg.begin() as conn:
            alembic(conn, "upgrade", "head")
        with cls.pg.begin() as conn:
            alembic(conn, "downgrade", "0001_learner_state")
        with cls.pg.begin() as conn:
            alembic(conn, "upgrade", "head")
            conn.execute(text("INSERT INTO auth.users (id) VALUES (:a), (:b)"), {"a": USER_A, "b": USER_B})

    @classmethod
    def tearDownClass(cls):
        cls.pg.dispose()
        with cls.admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{cls.db_name}" WITH (FORCE)'))
        cls.admin.dispose()

    def setUp(self):
        with self.pg.begin() as conn:
            conn.execute(text("DELETE FROM chartsense.learner_profiles"))
            for table in ("voice_sessions", "recommend_usage", "webhook_events", "analytics_events"):
                conn.execute(text(f"DELETE FROM chartsense.{table}"))
        self.start_app(self.pg)
        self.store = SqlSaritaStore(engine=self.pg)

    def scalar(self, sql, **params):
        with self.pg.connect() as conn:
            return conn.execute(text(sql), params).scalar()

    # ---- schema ----------------------------------------------------------------

    def test_migrated_schema_matches_models(self):
        from alembic.autogenerate import compare_metadata
        from alembic.migration import MigrationContext
        with self.pg.connect() as conn:
            context = MigrationContext.configure(conn, opts={
                "include_schemas": True,
                "include_name": lambda name, type_, parents: name == "chartsense" if type_ == "schema" else True,
                "include_object": lambda obj, name, type_, reflected, compare_to: not obj.info.get("external", False),
                "compare_type": True,
            })
            diff = compare_metadata(context, Base.metadata)
        self.assertEqual(diff, [])
        self.assertEqual(self.scalar("SELECT version_num FROM public.chartsense_alembic_version"), "0002_learning_loop")

    def test_rls_on_and_browser_roles_have_no_access(self):
        tables = [t.name for t in Base.metadata.sorted_tables if t.schema == "chartsense"]
        self.assertEqual(len(tables), 12)
        for table in tables:
            with self.subTest(table=table):
                self.assertTrue(self.scalar("SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(:t)", t=f"chartsense.{table}"))
                for role in ("anon", "authenticated"):
                    for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE"):
                        self.assertFalse(self.scalar("SELECT has_table_privilege(:r, :t, :p)", r=role, t=f"chartsense.{table}", p=privilege))
        for role in ("anon", "authenticated"):
            self.assertFalse(self.scalar("SELECT has_schema_privilege(:r, 'chartsense', 'USAGE')", r=role))

    # ---- routes on PostgreSQL --------------------------------------------------

    def test_routes_isolation_cascade_and_opt_out(self):
        put = self.client.put("/api/me/data", headers=self.as_user(), json={"settings": {"cloud_history_opt_in": True}})
        self.assertEqual(put.status_code, 200, put.text)
        session = self.client.post("/api/me/sessions", headers=self.as_user(), json={"lesson_id": "support-resistance", "source": "sarita_voice"}).json()
        for n, hints in ((1, 1), (2, 0)):
            response = self.client.post("/api/me/attempts", headers=self.as_user(), json={
                "scenario_id": f"support-resistance:seed-{n}", "stance": "holds", "session_id": session["id"],
                "assessment": "sound", "hints_used": hints, "client_attempt_id": str(uuid4())})
            self.assertEqual(response.status_code, 201, response.text)
        snapshot = self.client.get("/api/me/data", headers=self.as_user()).json()
        mastery = {m["concept_id"]: m["status"] for m in snapshot["mastery"]}
        self.assertEqual((mastery["support"], mastery["resistance"]), ("demonstrated", "demonstrated"))
        self.assertEqual(self.client.patch(f"/api/me/sessions/{session['id']}", headers=self.as_user("token-b"), json={"status": "abandoned"}).status_code, 404)
        self.assertEqual(self.client.post("/api/me/attempts", headers=self.as_user("token-b"), json={
            "scenario_id": "x", "stance": "holds", "session_id": session["id"]}).status_code, 404)

        self.store.save_conversation_summary(USER_A, "The learner asked about floors.", ["support"], "support-resistance")
        self.assertEqual(len(self.client.get("/api/me/conversations", headers=self.as_user()).json()["conversations"]), 1)
        self.client.put("/api/me/data", headers=self.as_user(), json={"settings": {"cloud_history_opt_in": False}})
        self.assertEqual(self.scalar("SELECT count(*) FROM chartsense.sarita_conversations"), 0)

        self.client.post("/api/me/attempts", headers=self.as_user("token-b"), json={"scenario_id": "first", "stance": "unsure"})
        self.assertEqual(self.client.delete("/api/me", headers=self.as_user()).status_code, 200)
        for table in ("practice_attempts", "learning_sessions", "concept_mastery", "learner_settings"):
            self.assertEqual(self.scalar(f"SELECT count(*) FROM chartsense.{table} WHERE learner_id = :a", a=USER_A), 0, table)
        self.assertEqual(self.scalar("SELECT count(*) FROM chartsense.practice_attempts WHERE learner_id = :b", b=USER_B), 1)

    def test_concurrent_retries_of_one_attempt_store_one_row(self):
        client_id = str(uuid4())
        statuses = []

        def post():
            response = self.client.post("/api/me/attempts", headers=self.as_user(), json={
                "scenario_id": "waiting:seed-1", "stance": "unsure", "assessment": "sound", "client_attempt_id": client_id})
            statuses.append(response.status_code)

        threads = [threading.Thread(target=post) for _ in range(8)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(self.scalar("SELECT count(*) FROM chartsense.practice_attempts WHERE client_attempt_id = :c", c=client_id), 1)
        self.assertEqual(sorted(set(statuses)), [200, 201] if len(set(statuses)) > 1 else [201])
        self.assertEqual(statuses.count(201), 1)

    # ---- store on PostgreSQL ---------------------------------------------------

    def test_concurrent_reservations_respect_both_limits(self):
        day = date(2026, 12, 26)
        results = []

        def reserve(identity):
            results.append(self.store.reserve_voice_session(identity, 3, 10, day))

        threads = [threading.Thread(target=reserve, args=("same",)) for _ in range(12)]
        threads += [threading.Thread(target=reserve, args=(f"other-{i}",)) for i in range(12)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(len(results), 24)
        self.assertEqual(sum(r.ok for r in results), 10)  # global limit, never exceeded under concurrency
        self.assertLessEqual(self.store.count_voice_sessions("same", day), 3)
        self.assertEqual(self.store.count_all_voice_sessions(day), 10)

    def test_concurrent_recommend_consumption_stops_at_limit(self):
        day = date(2026, 12, 26)
        results = []
        threads = [threading.Thread(target=lambda: results.append(self.store.consume_recommendation("same", 5, day))) for _ in range(20)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(results.count(True), 5)
        self.assertEqual(self.scalar("SELECT count FROM chartsense.recommend_usage WHERE identity_hash = 'same'"), 5)

    def test_concurrent_webhook_claims_have_one_winner(self):
        results = []
        threads = [threading.Thread(target=lambda: results.append(self.store.claim_webhook("delivery-1"))) for _ in range(10)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(results.count(True), 1)

    def test_link_and_summary_need_opt_in_at_write_time(self):
        self.client.put("/api/me/data", headers=self.as_user(), json={"settings": {"cloud_history_opt_in": True}})
        reservation = self.store.reserve_voice_session("id-a", 3, 100, date.today())
        self.store.complete_voice_session(reservation.row_id, "ref-a", USER_A)
        self.store.record_voice_session("id-b", "ref-b", USER_B)  # B has no profile
        self.assertEqual(self.store.linked_learner_for_reference("ref-a"), USER_A)
        self.assertIsNone(self.store.linked_learner_for_reference("ref-b"))
        self.client.put("/api/me/data", headers=self.as_user(), json={"settings": {"cloud_history_opt_in": False}})
        self.assertIsNone(self.store.linked_learner_for_reference("ref-a"))  # opt-out unlinks
        self.store.save_conversation_summary(USER_A, "Should not be saved.", [], None)
        self.assertEqual(self.scalar("SELECT count(*) FROM chartsense.sarita_conversations"), 0)

    def test_analytics_and_retention(self):
        response = self.client.post("/api/events", json={"install_id": str(uuid4()), "events": [
            {"name": "app_opened", "schema_version": 1, "occurred_at": datetime.now(timezone.utc).isoformat(), "props": {"screen": "home"}}]})
        self.assertEqual(response.status_code, 202, response.text)
        self.assertEqual(self.scalar("SELECT props->>'screen' FROM chartsense.analytics_events"), "home")
        with self.pg.begin() as conn:
            conn.execute(text("UPDATE chartsense.analytics_events SET received_at = now() - interval '181 days'"))
            conn.execute(text("INSERT INTO chartsense.webhook_events (dedup_hash, received_at) VALUES ('old', now() - interval '31 days'), ('new', now())"))
        counts = retention.purge_expired(self.pg)
        self.assertEqual((counts["analytics_events"], counts["webhook_events"]), (1, 1))
        self.assertEqual(self.scalar("SELECT count(*) FROM chartsense.webhook_events"), 1)


if __name__ == "__main__":
    unittest.main()
