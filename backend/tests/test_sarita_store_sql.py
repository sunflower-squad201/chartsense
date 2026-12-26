"""SqlSaritaStore and retention against SQLite (logic only; see test_postgres_integration for live locking)."""
import io
import unittest
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import func, select

from backend import retention
from backend.db_models import AnalyticsEvent, LearnerProfile, RecommendUsage, LearnerSettings, SaritaConversation, VoiceSession, WebhookEvent
from backend.sarita_store_sql import Reservation, SaritaStore, SqlSaritaStore
from backend.tests.learner_app import USER_A, USER_B, sqlite_engine

DAY = date(2026, 12, 26)


class SqlSaritaStoreTests(unittest.TestCase):
    def setUp(self):
        self.engine = sqlite_engine()
        self.addCleanup(self.engine.dispose)
        self.store = SqlSaritaStore(engine=self.engine)
        with self.engine.begin() as conn:
            conn.execute(LearnerProfile.__table__.insert(), [{"id": USER_A}, {"id": USER_B}])
            conn.execute(LearnerSettings.__table__.insert(), [
                {"learner_id": USER_A, "cloud_history_opt_in": True}, {"learner_id": USER_B, "cloud_history_opt_in": False}])

    def test_satisfies_protocol(self):
        store: SaritaStore = self.store  # static check for readers; runtime check below
        for name in [n for n in SaritaStore.__dict__ if not n.startswith("_")]:
            self.assertTrue(callable(getattr(store, name)), name)

    def test_construction_is_lazy(self):
        with patch("backend.db.get_engine", side_effect=AssertionError("no connection at construction")):
            SqlSaritaStore()

    def test_durable_flag(self):
        self.assertIs(SqlSaritaStore.durable, True)

    def test_global_limit_is_checked_before_identity(self):
        self.store.reserve_voice_session("id-1", 1, 1, DAY)
        self.assertEqual(self.store.reserve_voice_session("id-1", 1, 1, DAY).reason, "global")

    def test_reservation_enforces_identity_then_global_limits(self):
        results = [self.store.reserve_voice_session("id-1", 3, 5, DAY) for _ in range(4)]
        self.assertEqual([r.ok for r in results], [True, True, True, False])
        self.assertEqual(results[3], Reservation(ok=False, reason="identity", row_id=None))
        self.assertTrue(self.store.reserve_voice_session("id-2", 3, 5, DAY).ok)
        self.assertTrue(self.store.reserve_voice_session("id-3", 3, 5, DAY).ok)
        self.assertEqual(self.store.reserve_voice_session("id-4", 3, 5, DAY).reason, "global")
        self.assertEqual(self.store.count_voice_sessions("id-1", DAY), 3)
        self.assertEqual(self.store.count_all_voice_sessions(DAY), 5)
        self.assertEqual(self.store.count_all_voice_sessions(DAY + timedelta(days=1)), 0)
        self.assertTrue(self.store.reserve_voice_session("id-1", 3, 5, DAY + timedelta(days=1)).ok)

    def test_release_marks_failed_but_still_counts(self):
        first = self.store.reserve_voice_session("id-1", 2, 5, DAY)
        self.store.release_voice_session(first.row_id)
        self.assertEqual(self.store.count_voice_sessions("id-1", DAY), 1)
        second = self.store.reserve_voice_session("id-1", 2, 5, DAY)
        self.assertTrue(second.ok)
        self.assertEqual(self.store.reserve_voice_session("id-1", 2, 5, DAY).reason, "identity")
        self.store.complete_voice_session(second.row_id, "ref-1", None)
        self.store.release_voice_session(second.row_id)  # issued rows are not changed
        with self.engine.connect() as conn:
            statuses = sorted(conn.execute(select(VoiceSession.status)).scalars())
        self.assertEqual(statuses, ["failed", "issued"])

    def test_learner_linked_only_when_opted_in(self):
        a = self.store.reserve_voice_session("id-a", 3, 100, DAY)
        b = self.store.reserve_voice_session("id-b", 3, 100, DAY)
        self.store.complete_voice_session(a.row_id, "ref-a", USER_A)
        self.store.complete_voice_session(b.row_id, "ref-b", USER_B)
        self.store.record_voice_session("id-c", "ref-c", uuid4())  # signed in, no profile yet
        self.assertEqual(self.store.linked_learner_for_reference("ref-a"), USER_A)
        self.assertIsNone(self.store.linked_learner_for_reference("ref-b"))
        self.assertIsNone(self.store.linked_learner_for_reference("ref-c"))
        self.assertIsNone(self.store.linked_learner_for_reference("unknown"))

    def test_consume_recommendation_counts_per_identity_and_day(self):
        self.assertEqual([self.store.consume_recommendation("id-1", 3, DAY) for _ in range(4)], [True, True, True, False])
        self.assertTrue(self.store.consume_recommendation("id-2", 3, DAY))
        self.assertTrue(self.store.consume_recommendation("id-1", 3, DAY + timedelta(days=1)))
        self.assertFalse(self.store.consume_recommendation("id-3", 0, DAY))
        with self.engine.connect() as conn:
            counts = dict(conn.execute(select(RecommendUsage.identity_hash, RecommendUsage.count).where(RecommendUsage.day == DAY)).all())
        self.assertEqual(counts, {"id-1": 3, "id-2": 1})  # the refused call recorded nothing

    def test_claim_webhook_once(self):
        self.assertTrue(self.store.claim_webhook("hash-1"))
        self.assertFalse(self.store.claim_webhook("hash-1"))
        self.assertTrue(self.store.claim_webhook("hash-2"))

    def test_summary_is_bounded_and_consent_gated(self):
        self.store.save_conversation_summary(USER_A, "  The learner\nasked " + "x" * 400, ["support", "bad"], "waiting")
        self.store.save_conversation_summary(USER_B, "Not saved.", [], None)
        self.store.save_conversation_summary(USER_A, "   ", [], None)
        with self.engine.connect() as conn:
            rows = conn.execute(select(SaritaConversation)).all()
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0].summary), 300)
        self.assertTrue(rows[0].summary.startswith("The learner asked x"))
        self.assertEqual((rows[0].topics, rows[0].recommended_lesson), (["support"], "waiting"))


class RetentionTests(unittest.TestCase):
    def setUp(self):
        self.engine = sqlite_engine()
        self.addCleanup(self.engine.dispose)
        now = datetime.now(timezone.utc)
        self.now = now
        with self.engine.begin() as conn:
            conn.execute(LearnerProfile.__table__.insert(), [{"id": USER_A}])
            for age, suffix in ((181, "old"), (179, "new")):
                conn.execute(SaritaConversation.__table__.insert(), {"id": uuid4(), "learner_id": USER_A, "summary": suffix, "created_at": now - timedelta(days=age)})
                conn.execute(AnalyticsEvent.__table__.insert(), {"id": uuid4(), "install_id": uuid4(), "name": "app_opened", "schema_version": 1, "occurred_at": now, "received_at": now - timedelta(days=age)})
            for age, suffix in ((31, "old"), (29, "new")):
                conn.execute(VoiceSession.__table__.insert(), {"id": uuid4(), "identity_hash": suffix, "day": DAY, "created_at": now - timedelta(days=age)})
                conn.execute(WebhookEvent.__table__.insert(), {"dedup_hash": suffix, "received_at": now - timedelta(days=age)})
                conn.execute(RecommendUsage.__table__.insert(), {"identity_hash": suffix, "day": DAY, "count": 1, "updated_at": now - timedelta(days=age)})

    def remaining(self, model):
        with self.engine.connect() as conn:
            return conn.execute(select(func.count()).select_from(model)).scalar_one()

    def test_dry_run_counts_then_purge_deletes_only_expired(self):
        expected = {"sarita_conversations": 1, "analytics_events": 1, "voice_sessions": 1, "webhook_events": 1, "recommend_usage": 1}
        self.assertEqual(retention.purge_expired(self.engine, now=self.now, dry_run=True), expected)
        self.assertEqual(self.remaining(WebhookEvent), 2)
        self.assertEqual(retention.purge_expired(self.engine, now=self.now), expected)
        for model in (SaritaConversation, AnalyticsEvent, VoiceSession, WebhookEvent, RecommendUsage):
            self.assertEqual(self.remaining(model), 1, model.__name__)
        self.assertEqual(retention.purge_expired(self.engine, now=self.now), dict.fromkeys(expected, 0))

    def test_run_if_due_runs_once_per_interval_and_never_raises(self):
        with patch.object(retention, "_last_run", None):
            self.assertIsNotNone(retention.run_if_due(lambda: self.engine))
            self.assertIsNone(retention.run_if_due(lambda: self.engine))
        with patch.object(retention, "_last_run", None):
            self.assertIsNone(retention.run_if_due(lambda: (_ for _ in ()).throw(RuntimeError("postgresql://secret"))))

    def test_command_does_not_print_connection_details(self):
        out = io.StringIO()
        with patch("backend.db.get_engine", side_effect=RuntimeError("postgresql://user:secret@host/db")), redirect_stdout(out):
            self.assertEqual(retention.main(["--dry-run"]), 1)
        self.assertNotIn("secret", out.getvalue())
        out = io.StringIO()
        with patch("backend.db.get_engine", return_value=self.engine), redirect_stdout(out):
            self.assertEqual(retention.main(["--dry-run"]), 0)
        self.assertIn("webhook_events: would delete 1", out.getvalue())


if __name__ == "__main__":
    unittest.main()
