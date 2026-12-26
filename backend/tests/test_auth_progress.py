import os
from functools import partial
from unittest import TestCase
from unittest.mock import patch
from uuid import UUID

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend import auth, progress
from backend.db_models import Base, LearnerProfile

USER_A = UUID("00000000-0000-0000-0000-000000000001")
USER_B = UUID("00000000-0000-0000-0000-000000000002")
ENV = {"SUPABASE_URL": "https://test-project.supabase.co", "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test"}
TOKEN_A = "test-user-a"
TOKEN_B = "test-user-b"


class AuthAndProgressTests(TestCase):
    def setUp(self):
        env = patch.dict(os.environ, ENV)
        env.start()
        self.addCleanup(env.stop)
        self.app = FastAPI()
        self.app.include_router(auth.router)
        self.app.include_router(progress.router)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)

        @event.listens_for(self.engine, "connect")
        def attach_schemas(connection, _):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("ATTACH DATABASE ':memory:' AS auth")
            cursor.execute("ATTACH DATABASE ':memory:' AS chartsense")
            cursor.close()

        # Offline query tests. SQLite supports the relevant ON CONFLICT statements,
        # but does not validate Supabase/PostgreSQL auth schema grants or cross-schema FK.
        Base.metadata.create_all(self.engine)
        with self.engine.begin() as connection:
            connection.execute(Base.metadata.tables["auth.users"].insert(), [{"id": USER_A}, {"id": USER_B}])

        def session_override():
            with Session(self.engine, expire_on_commit=False) as db:
                yield db

        def handler(request):
            self.assertEqual(str(request.url), f"{ENV['SUPABASE_URL']}/auth/v1/user")
            self.assertEqual(request.headers["apikey"], ENV["SUPABASE_PUBLISHABLE_KEY"])
            token = request.headers["authorization"]
            user = {"Bearer " + TOKEN_A: USER_A, "Bearer " + TOKEN_B: USER_B}.get(token)
            if user is None:
                return httpx.Response(401, json={"error": "sensitive provider body"})
            return httpx.Response(200, json={"id": str(user), "role": "authenticated", "email": "not-stored@example.com"})

        self.app.dependency_overrides[progress.get_db_session] = session_override
        real = partial(auth.verify_access_token, transport=httpx.MockTransport(handler))
        verifier = patch("backend.auth.verify_access_token", side_effect=real)
        verifier.start()
        self.addCleanup(verifier.stop)

    @staticmethod
    def headers(token=TOKEN_A):
        return {"Authorization": f"Bearer {token}"}

    def test_guest_me_never_calls_provider_or_database(self):
        with patch("backend.auth.verify_access_token") as verify:
            response = self.client.get("/api/me")
            self.assertEqual(response.status_code, 200)
            self.assertIsNone(response.json())
            self.assertEqual(response.headers["cache-control"], "no-store")
            verify.assert_not_called()
        self.assertEqual(self.client.get("/api/me/data").status_code, 401)

    def test_rejects_invalid_token_before_database_access(self):
        def fail_if_database_accessed():
            self.fail("Invalid user must not access the database")
        self.app.dependency_overrides[progress.get_db_session] = fail_if_database_accessed
        response = self.client.put("/api/me/data", headers=self.headers("bad"), json={"settings": {"language": "hi-IN"}})
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("sensitive provider body", response.text)
        self.assertEqual(self.client.get("/api/me", headers={"Authorization": "Basic xyz"}).status_code, 401)

    def test_fresh_account_defaults_are_read_only(self):
        identity = self.client.get("/api/me", headers=self.headers())
        self.assertEqual(identity.json(), {"id": str(USER_A)})
        data = self.client.get("/api/me/data", headers=self.headers())
        self.assertEqual(data.status_code, 200)
        body = data.json()
        mastery = body.pop("mastery")
        self.assertEqual(body, {"settings": {"language": "en-IN", "look": "gallery", "voice_enabled": True, "cloud_history_opt_in": False}, "lesson_progress": [], "practice_attempts": [], "recent_recommendations": []})
        self.assertEqual([m["concept_id"] for m in mastery], ["candle_reading", "support", "resistance", "role_reversal", "failed_breakout", "insufficient_evidence", "waiting"])
        self.assertTrue(all(m["status"] == "not_started" and m["is_estimate"] for m in mastery))
        with Session(self.engine) as db:
            self.assertIsNone(db.get(LearnerProfile, USER_A))

    def test_settings_progress_and_attempts_are_isolated_and_monotonic(self):
        saved = self.client.put("/api/me/data", headers=self.headers(), json={
            "settings": {"language": "ta-IN", "cloud_history_opt_in": True},
            "lesson_progress": [{"lesson_id": "first", "completed": True}],
        })
        self.assertEqual(saved.status_code, 200, saved.text)
        complete = saved.json()["lesson_progress"][0]["completed_at"]
        self.assertIsNotNone(complete)
        self.assertTrue(saved.json()["settings"]["cloud_history_opt_in"])
        stale = self.client.put("/api/me/data", headers=self.headers(), json={
            "settings": {"voice_enabled": False},
            "lesson_progress": [{"lesson_id": "first", "completed": False}],
        })
        self.assertEqual(stale.status_code, 200, stale.text)
        self.assertEqual(stale.json()["lesson_progress"][0]["completed_at"], complete)
        self.assertEqual(stale.json()["settings"]["language"], "ta-IN")
        self.assertFalse(stale.json()["settings"]["voice_enabled"])
        attempt = self.client.post("/api/me/attempts", headers=self.headers(), json={
            "scenario_id": "support-resistance", "stance": "holds", "outcome": "breaks", "hints_used": 3,
        })
        self.assertEqual(attempt.status_code, 201, attempt.text)
        self.assertNotIn("learner_id", attempt.json())
        a = self.client.get("/api/me/data", headers=self.headers())
        self.assertEqual(a.json()["practice_attempts"][0]["id"], attempt.json()["id"])
        b = self.client.get("/api/me/data", headers=self.headers(TOKEN_B))
        self.assertEqual(b.json()["practice_attempts"], [])
        self.assertEqual(b.json()["lesson_progress"], [])
        self.assertFalse(b.json()["settings"]["cloud_history_opt_in"])
        self.assertEqual(b.json()["settings"]["language"], "en-IN")

    def test_database_unavailable_is_sanitized_for_signed_in_users(self):
        self.app.dependency_overrides.pop(progress.get_db_session)
        with patch("backend.progress.get_engine", side_effect=RuntimeError("private database detail")):
            response = self.client.get("/api/me/data", headers=self.headers())
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private database detail", response.text)

    def test_recent_attempts_are_capped_and_consent_can_be_revoked(self):
        self.client.put("/api/me/data", headers=self.headers(), json={"settings": {"cloud_history_opt_in": True}})
        for number in range(12):
            attempt = self.client.post("/api/me/attempts", headers=self.headers(), json={
                "scenario_id": f"synthetic-{number}", "stance": "unsure",
            })
            self.assertEqual(attempt.status_code, 201, attempt.text)
        snapshot = self.client.put("/api/me/data", headers=self.headers(), json={"settings": {"cloud_history_opt_in": False}})
        self.assertEqual(snapshot.status_code, 200)
        self.assertFalse(snapshot.json()["settings"]["cloud_history_opt_in"])
        self.assertEqual(len(snapshot.json()["practice_attempts"]), 10)

    def test_rejects_user_id_and_conversation_fields_and_invalid_values(self):
        invalid = [
            {"learner_id": str(USER_B)}, {"settings": {"language": "invalid"}}, {"settings": {"voice_enabled": None}},
            {"settings": {"cloud_history_opt_in": "true"}}, {"conversations": ["raw text"]},
            {"lesson_progress": [{"lesson_id": "unknown", "completed": True}]},
            {"lesson_progress": [{"lesson_id": "first", "completed": True}] * 2},
        ]
        for body in invalid:
            with self.subTest(body=body):
                self.assertEqual(self.client.put("/api/me/data", headers=self.headers(), json=body).status_code, 422)
        self.assertEqual(self.client.post("/api/me/attempts", headers=self.headers(), json={
            "scenario_id": "support-resistance", "stance": "holds", "hints_used": -1,
        }).status_code, 422)
        with Session(self.engine) as db:
            self.assertEqual(db.scalars(select(LearnerProfile)).all(), [])


class AuthProviderTests(TestCase):
    def test_provider_errors_and_redirects_fail_closed_without_echo(self):
        def connect_failure(request):
            raise httpx.ConnectError("private upstream detail", request=request)

        candidates = [
            (lambda _: httpx.Response(401, text="private upstream detail"), 401),
            (lambda _: httpx.Response(307, headers={"Location": "https://wrong.example"}), 503),
            (lambda _: httpx.Response(200, json={"id": "bad", "role": "authenticated"}), 503),
            (lambda _: httpx.Response(200, json={"id": str(USER_A), "role": "authenticated", "is_anonymous": True}), 401),
            (connect_failure, 503),
        ]
        with patch.dict(os.environ, ENV):
            for handler, expected in candidates:
                with self.subTest(expected=expected):
                    with self.assertRaises(auth.HTTPException) as exc:
                        auth.verify_access_token(TOKEN_A, transport=httpx.MockTransport(handler))
                    self.assertEqual(exc.exception.status_code, expected)
                    self.assertNotIn("private upstream detail", str(exc.exception.detail))

    def test_configuration_is_optional_but_requires_publishable_key_when_used(self):
        for key in ("", "sb_secret_test", "legacy-jwt-or-admin-token"):
            with self.subTest(key=key), patch.dict(os.environ, {"SUPABASE_URL": ENV["SUPABASE_URL"], "SUPABASE_PUBLISHABLE_KEY": key}), patch("backend.auth.dotenv_values", return_value={}):
                with self.assertRaises(auth.HTTPException) as exc:
                    auth.verify_access_token(TOKEN_A)
                self.assertEqual(exc.exception.status_code, 503)
