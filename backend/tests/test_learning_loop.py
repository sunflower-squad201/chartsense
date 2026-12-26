"""Learning-loop routes (contract 4.5) against in-memory SQLite.

SQLite checks the query logic, scoping and cascades. It does not prove PostgreSQL
behaviour; backend/tests/test_postgres_integration.py repeats the key paths live.
"""
import unittest
from datetime import date
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db_models import (
    ConceptMastery, LearnerProfile, LearningSession, LessonRecommendation, PracticeAttempt, SaritaConversation, VoiceSession,
)
from backend.sarita_store_sql import SqlSaritaStore
from backend.tests.learner_app import USER_A, USER_B, LearnerAppMixin, sqlite_engine

REC = {
    "schema_version": 1, "detected_language": "hi-IN", "topics_discussed": ["support", "resistance", "nifty"],
    "learner_proficiency": "beginner", "recommended_lesson": "support-resistance", "practice_concepts": ["support"],
    "confidence": "medium", "reason": "Asked what a floor means on a chart.", "accepted": True, "source": "sarita_voice",
}


class LearningLoopRouteTests(LearnerAppMixin, unittest.TestCase):
    def setUp(self):
        engine = sqlite_engine()
        self.addCleanup(engine.dispose)
        self.start_app(engine)
        self.store = SqlSaritaStore(engine=engine)

    def count(self, model, **where):
        with Session(self.engine) as db:
            query = select(func.count()).select_from(model)
            for key, value in where.items():
                query = query.where(getattr(model, key) == value)
            return db.scalar(query)

    def attempt(self, token="token-a", **body):
        payload = {"scenario_id": "support-resistance:seed-1", "stance": "holds", **body}
        return self.client.post("/api/me/attempts", headers=self.as_user(token), json=payload)

    def opt_in(self, token="token-a", value=True):
        response = self.client.put("/api/me/data", headers=self.as_user(token), json={"settings": {"cloud_history_opt_in": value}})
        self.assertEqual(response.status_code, 200, response.text)
        return response

    # ---- attempts ------------------------------------------------------------

    def test_attempt_with_client_id_is_idempotent(self):
        client_id = str(uuid4())
        first = self.attempt(client_attempt_id=client_id, assessment="sound")
        self.assertEqual(first.status_code, 201, first.text)
        again = self.attempt(client_attempt_id=client_id, assessment="sound")
        self.assertEqual(again.status_code, 200, again.text)
        self.assertEqual(again.json()["id"], first.json()["id"])
        self.assertEqual(self.count(PracticeAttempt), 1)
        # Same client ID from another account is a different attempt, not a replay of A's.
        other = self.attempt("token-b", client_attempt_id=client_id)
        self.assertEqual(other.status_code, 201)
        self.assertNotEqual(other.json()["id"], first.json()["id"])

    def test_milestone_one_attempt_shape_still_works(self):
        response = self.client.post("/api/me/attempts", headers=self.as_user(), json={
            "scenario_id": "support-resistance", "stance": "holds", "outcome": "breaks", "hints_used": 1})
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["concept_ids"], ["support", "resistance"])
        self.assertIsNone(response.json()["assessment"])

    def test_attempt_validation(self):
        for body in ({"assessment": "great"}, {"concept_ids": ["nifty"]}, {"concept_ids": ["support", "support"]},
                     {"client_attempt_id": "not-a-uuid"}, {"session_id": 5}, {"learner_id": str(USER_B)}):
            with self.subTest(body=body):
                self.assertEqual(self.attempt(**body).status_code, 422)
        self.assertEqual(self.count(PracticeAttempt), 0)

    def test_mastery_recomputed_on_attempt_insert(self):
        self.attempt(scenario_id="sr:1", concept_ids=["support"], assessment="sound", hints_used=1)
        self.attempt(scenario_id="sr:2", concept_ids=["support"], assessment="sound", hints_used=0)
        mastery = {m["concept_id"]: m for m in self.client.get("/api/me/data", headers=self.as_user()).json()["mastery"]}
        self.assertEqual(mastery["support"]["status"], "demonstrated")
        self.assertEqual(mastery["support"]["sound_scenario_count"], 2)
        self.assertEqual(mastery["resistance"]["status"], "not_started")
        self.attempt(scenario_id="sr:3", concept_ids=["support"], assessment="unsupported")
        mastery = {m["concept_id"]: m for m in self.client.get("/api/me/data", headers=self.as_user()).json()["mastery"]}
        self.assertEqual(mastery["support"]["status"], "developing")
        self.assertIn("not supported", mastery["support"]["evidence"])

    def test_lesson_completion_alone_does_not_raise_mastery(self):
        self.client.put("/api/me/data", headers=self.as_user(), json={"lesson_progress": [{"lesson_id": "support-resistance", "completed": True}]})
        mastery = self.client.get("/api/me/data", headers=self.as_user()).json()["mastery"]
        self.assertTrue(all(m["status"] == "not_started" for m in mastery))
        self.assertEqual(self.count(ConceptMastery), 0)

    # ---- sessions --------------------------------------------------------------

    def test_session_lifecycle_and_attempt_grouping(self):
        started = self.client.post("/api/me/sessions", headers=self.as_user(), json={"lesson_id": "waiting", "source": "home"})
        self.assertEqual(started.status_code, 201, started.text)
        session_id = started.json()["id"]
        self.assertEqual(started.json()["status"], "started")
        attempt = self.attempt(session_id=session_id, scenario_id="waiting:seed-2", assessment="sound")
        self.assertEqual(attempt.json()["concept_ids"], ["waiting"])
        self.assertEqual(attempt.json()["session_id"], session_id)
        done = self.client.patch(f"/api/me/sessions/{session_id}", headers=self.as_user(), json={"status": "completed"})
        self.assertEqual(done.status_code, 200, done.text)
        self.assertEqual(done.json()["status"], "completed")
        self.assertIsNotNone(done.json()["ended_at"])
        again = self.client.patch(f"/api/me/sessions/{session_id}", headers=self.as_user(), json={"status": "abandoned"})
        self.assertEqual(again.json(), done.json())
        for body in ({"lesson_id": "buy", "source": "home"}, {"lesson_id": "waiting", "source": "ads"}):
            self.assertEqual(self.client.post("/api/me/sessions", headers=self.as_user(), json=body).status_code, 422)

    def test_session_from_recommendation(self):
        rec = self.client.post("/api/me/recommendations", headers=self.as_user(), json=REC).json()
        started = self.client.post("/api/me/sessions", headers=self.as_user(), json={
            "lesson_id": "support-resistance", "source": "sarita_voice", "recommendation_id": rec["id"]})
        self.assertEqual(started.status_code, 201, started.text)
        self.assertEqual(started.json()["recommendation_id"], rec["id"])

    # ---- recommendations -------------------------------------------------------

    def test_recommendation_is_normalised_and_listed(self):
        saved = self.client.post("/api/me/recommendations", headers=self.as_user(), json={
            **REC, "detected_language": "xx-XX", "reason": "Call me on 9876543210", "practice_concepts": ["support", "resistance", "waiting", "role_reversal"]})
        self.assertEqual(saved.status_code, 201, saved.text)
        body = saved.json()
        self.assertEqual(body["topics_discussed"], ["support", "resistance"])
        self.assertEqual(body["practice_concepts"], ["support", "resistance", "waiting"])
        self.assertIsNone(body["detected_language"])
        self.assertEqual(body["reason"], "")
        snapshot = self.client.get("/api/me/data", headers=self.as_user()).json()
        self.assertEqual([r["id"] for r in snapshot["recent_recommendations"]], [body["id"]])

    def test_no_recommendation_is_not_saved(self):
        for lesson in (None, "buy-reliance", "none"):
            with self.subTest(lesson=lesson):
                response = self.client.post("/api/me/recommendations", headers=self.as_user(), json={**REC, "recommended_lesson": lesson})
                self.assertEqual(response.status_code, 422)
        missing = {k: v for k, v in REC.items() if k != "recommended_lesson"}
        self.assertEqual(self.client.post("/api/me/recommendations", headers=self.as_user(), json=missing).status_code, 422)
        self.assertEqual(self.client.post("/api/me/recommendations", json=REC).status_code, 401)
        self.assertEqual(self.count(LessonRecommendation), 0)

    # ---- conversations and consent --------------------------------------------

    def test_summary_written_only_with_opt_in_and_deleted_on_opt_out(self):
        self.store.save_conversation_summary(USER_A, "The learner asked about floors.", ["support"], "support-resistance")
        self.assertEqual(self.count(SaritaConversation), 0)  # no settings row: not opted in
        self.opt_in()
        self.store.save_conversation_summary(USER_A, "The learner asked about floors.", ["support", "x"], "nonsense")
        listed = self.client.get("/api/me/conversations", headers=self.as_user()).json()
        self.assertTrue(listed["cloud_history_opt_in"])
        self.assertEqual(len(listed["conversations"]), 1)
        self.assertEqual(listed["conversations"][0]["topics"], ["support"])
        self.assertIsNone(listed["conversations"][0]["recommended_lesson"])
        self.opt_in(value=False)
        self.assertEqual(self.count(SaritaConversation), 0)
        self.store.save_conversation_summary(USER_A, "Later summary.", [], None)
        self.assertEqual(self.count(SaritaConversation), 0)

    def test_delete_conversations_endpoint(self):
        self.opt_in()
        for _ in range(2):
            self.store.save_conversation_summary(USER_A, "The learner practised support.", ["support"], None)
        response = self.client.delete("/api/me/conversations", headers=self.as_user())
        self.assertEqual(response.json(), {"deleted": 2})
        self.assertTrue(self.client.get("/api/me/data", headers=self.as_user()).json()["settings"]["cloud_history_opt_in"])

    # ---- cross-account isolation -----------------------------------------------

    def test_user_b_cannot_read_modify_or_delete_user_a_rows(self):
        self.opt_in()
        session_id = self.client.post("/api/me/sessions", headers=self.as_user(), json={"lesson_id": "first", "source": "home"}).json()["id"]
        rec_id = self.client.post("/api/me/recommendations", headers=self.as_user(), json=REC).json()["id"]
        self.attempt(session_id=session_id, assessment="sound")
        self.store.save_conversation_summary(USER_A, "The learner read candles.", ["candle_reading"], "first")

        b_view = self.client.get("/api/me/data", headers=self.as_user("token-b")).json()
        self.assertEqual((b_view["practice_attempts"], b_view["recent_recommendations"]), ([], []))
        self.assertTrue(all(m["status"] == "not_started" for m in b_view["mastery"]))
        self.assertEqual(self.client.get("/api/me/conversations", headers=self.as_user("token-b")).json()["conversations"], [])
        # Modify A's session, attach to it, or reuse A's recommendation: indistinguishable from "missing".
        self.assertEqual(self.client.patch(f"/api/me/sessions/{session_id}", headers=self.as_user("token-b"), json={"status": "abandoned"}).status_code, 404)
        self.assertEqual(self.attempt("token-b", session_id=session_id).status_code, 404)
        self.assertEqual(self.client.post("/api/me/sessions", headers=self.as_user("token-b"), json={
            "lesson_id": "first", "source": "home", "recommendation_id": rec_id}).status_code, 404)
        # Delete: B's deletes leave A untouched.
        self.assertEqual(self.client.delete("/api/me/conversations", headers=self.as_user("token-b")).json(), {"deleted": 0})
        self.assertEqual(self.client.delete("/api/me", headers=self.as_user("token-b")).status_code, 200)
        self.assertEqual(self.count(SaritaConversation, learner_id=USER_A), 1)
        self.assertEqual(self.count(PracticeAttempt, learner_id=USER_A), 1)
        self.assertEqual(self.count(LearningSession, learner_id=USER_A), 1)
        with Session(self.engine) as db:
            self.assertEqual(db.get(LearningSession, UUID(session_id)).status, "started")

    def test_delete_account_data_affects_only_caller(self):
        for token, user in (("token-a", USER_A), ("token-b", USER_B)):
            self.opt_in(token)
            self.attempt(token, assessment="sound")
            self.client.post("/api/me/recommendations", headers=self.as_user(token), json=REC)
            self.client.post("/api/me/sessions", headers=self.as_user(token), json={"lesson_id": "first", "source": "home"})
            self.store.save_conversation_summary(user, "The learner practised.", ["support"], None)
            reservation = self.store.reserve_voice_session(f"identity-{token}", 3, 100, date.today())
            self.store.complete_voice_session(reservation.row_id, f"ref-{token}", user)
        self.assertEqual(self.store.linked_learner_for_reference("ref-token-a"), USER_A)
        response = self.client.delete("/api/me", headers=self.as_user())
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["sign_in_account_deleted"])
        for model in (PracticeAttempt, LessonRecommendation, LearningSession, SaritaConversation, ConceptMastery):
            with self.subTest(model=model.__name__):
                self.assertEqual(self.count(model, learner_id=USER_A), 0)
                self.assertGreater(self.count(model, learner_id=USER_B), 0)
        with Session(self.engine) as db:
            self.assertIsNone(db.get(LearnerProfile, USER_A))
            self.assertIsNotNone(db.get(LearnerProfile, USER_B))
        # Voice ledger keeps the hash for limits but loses the link.
        self.assertEqual(self.count(VoiceSession), 2)
        self.assertIsNone(self.store.linked_learner_for_reference("ref-token-a"))
        self.assertEqual(self.store.linked_learner_for_reference("ref-token-b"), USER_B)
        fresh = self.client.get("/api/me/data", headers=self.as_user()).json()
        self.assertEqual(fresh["practice_attempts"], [])
        self.assertEqual(self.client.delete("/api/me", headers=self.as_user()).status_code, 200)  # idempotent

    def test_every_new_route_requires_sign_in(self):
        sid = str(uuid4())
        calls = [("post", "/api/me/sessions", {"lesson_id": "first", "source": "home"}), ("patch", f"/api/me/sessions/{sid}", {"status": "completed"}),
                 ("post", "/api/me/recommendations", REC), ("get", "/api/me/conversations", None),
                 ("delete", "/api/me/conversations", None), ("delete", "/api/me", None)]
        for method, path, body in calls:
            with self.subTest(path=path, method=method):
                kwargs = {"json": body} if body is not None else {}
                self.assertEqual(getattr(self.client, method)(path, **kwargs).status_code, 401)
                self.assertEqual(getattr(self.client, method)(path, headers=self.as_user("bad"), **kwargs).status_code, 401)


if __name__ == "__main__":
    unittest.main()
