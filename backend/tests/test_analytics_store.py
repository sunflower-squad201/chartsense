import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics_events import EVENTS
from backend.db_models import AnalyticsEvent
from backend.tests.learner_app import LearnerAppMixin, sqlite_engine

SEED_NAMES = {
    "app_opened", "onboarding_completed", "lesson_started", "lesson_completed", "practice_attempted", "hint_requested",
    "sarita_voice_started", "sarita_voice_ended", "sarita_voice_failed", "lesson_recommended", "recommended_lesson_opened",
    "progress_saved", "sarita_call_options_opened", "sarita_phone_dialer_opened", "ai_latency",
}


def event(name="lesson_started", **props):
    return {"name": name, "schema_version": 1, "occurred_at": datetime.now(timezone.utc).isoformat(), "props": props}


class AnalyticsStoreTests(LearnerAppMixin, unittest.TestCase):
    def setUp(self):
        engine = sqlite_engine()
        self.addCleanup(engine.dispose)
        self.start_app(engine)
        self.install_id = str(uuid4())

    def post(self, events, **extra):
        return self.client.post("/api/events", json={"install_id": self.install_id, "events": events, **extra})

    def rows(self):
        with Session(self.engine) as db:
            return db.scalars(select(AnalyticsEvent)).all()

    def test_allowlist_has_the_seed_events(self):
        self.assertEqual(set(EVENTS), SEED_NAMES)

    def test_valid_batch_is_stored_anonymously(self):
        response = self.post([event(lesson_id="waiting", source="sarita_voice"), event("ai_latency", provider="recommend", ms=820, outcome="ok")])
        self.assertEqual(response.status_code, 202, response.text)
        self.assertEqual(response.json(), {"accepted": 2})
        rows = self.rows()
        self.assertEqual({r.name for r in rows}, {"lesson_started", "ai_latency"})
        self.assertEqual(next(r for r in rows if r.name == "ai_latency").props, {"provider": "recommend", "ms": 820, "outcome": "ok"})
        self.assertNotIn("learner_id", AnalyticsEvent.__table__.columns)

    def test_no_sign_in_needed_and_token_not_used(self):
        response = self.client.post("/api/events", headers=self.as_user(), json={"install_id": self.install_id, "events": [event()]})
        self.assertEqual(response.status_code, 202)

    def test_rejects_unknown_names_props_free_text_and_bad_shapes(self):
        old = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
        cases = {
            "unknown name": [event("page_scrolled")],
            "unknown prop": [event(lesson_id="first", email="a@b.c")],
            "free text": [event("sarita_voice_failed", reason="the learner said hello")],
            "bool as int": [event("ai_latency", ms=True)],
            "out of range": [event("practice_attempted", hints_used=999)],
            "nested": [{**event(), "props": {"lesson_id": {"x": 1}}}],
            "too old": [{**event(), "occurred_at": old}],
            "naive time": [{**event(), "occurred_at": "2026-12-01T10:00:00"}],
            "schema version": [{**event(), "schema_version": 2}],
            "too many": [event() for _ in range(21)],
            "empty": [],
        }
        for label, events in cases.items():
            with self.subTest(label):
                self.assertEqual(self.post(events).status_code, 422)
        self.assertEqual(self.post([event()], account_id="x").status_code, 422)
        self.assertEqual(self.client.post("/api/events", json={"install_id": "nope", "events": [event()]}).status_code, 422)
        # One bad event rejects the whole batch.
        self.assertEqual(self.post([event(), event("page_scrolled")]).status_code, 422)
        self.assertEqual(self.rows(), [])


if __name__ == "__main__":
    unittest.main()
