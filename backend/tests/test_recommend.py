"""Shared recommendation validator (deterministic) and /api/sarita/recommend.

Provider calls here are CONTRACT-TESTED with httpx.MockTransport; they are not
evidence that Sarvam works. Live evidence is recorded in docs/agents/agent-2-voice.md.
"""
import json
import os
from functools import partial
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from uuid import UUID

from fastapi import HTTPException

import httpx
from fastapi.testclient import TestClient

from backend import sarita_store
from backend.app import app
from backend.guest import issue_guest_token
from backend.recommend import (
    CONCEPT_LESSON, LESSON_IDS, PROFICIENCY, CONFIDENCE, RecommendRequest, generate_recommendation,
    safe_text, validate_recommendation,
)

TEST_KEY = "offline-test-credential"
GUEST_SECRET = "test-only-guest-secret-0123456789abcdef"
CONF = {"CHARTSENSE_GUEST_SECRET": GUEST_SECRET}
LEARNER = UUID("11111111-2222-3333-4444-555555555555")
CATALOG = json.loads((Path(__file__).resolve().parents[2] / "docs" / "catalog.json").read_text())


def completion(content):
    return {"id": "offline-fixture", "object": "chat.completion", "created": 0, "model": "sarvam-105b-conversations",
            "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}]}


GOOD = {
    "detected_language": "hi-IN", "topics_discussed": ["support", "resistance"], "learner_proficiency": "beginner",
    "recommended_lesson": "support-resistance", "practice_concepts": ["support"], "confidence": "medium",
    "reason": "Asked what a floor means on a chart.",
}


class ValidatorTests(TestCase):
    def test_catalogue_matches_shared_fixture(self):
        self.assertEqual(list(LESSON_IDS), CATALOG["lessons"])
        self.assertEqual(CONCEPT_LESSON, CATALOG["concepts"])
        self.assertEqual(list(PROFICIENCY), CATALOG["proficiency"])
        self.assertEqual(list(CONFIDENCE), CATALOG["confidence"])

    def test_valid_object_passes_through(self):
        self.assertEqual(validate_recommendation(GOOD), {"schema_version": 1, **GOOD})

    def test_unknown_lesson_and_none_become_null(self):
        for value in ("buy-now", "none", "", None, 3, "SUPPORT RESISTANCE"):
            self.assertIsNone(validate_recommendation({**GOOD, "recommended_lesson": value})["recommended_lesson"])
        self.assertEqual(validate_recommendation({**GOOD, "recommended_lesson": " Waiting "})["recommended_lesson"], "waiting")

    def test_unknown_concepts_dropped_and_limits_applied(self):
        result = validate_recommendation({
            **GOOD,
            "topics_discussed": "support, crypto tips, resistance, support, role reversal, waiting, candle_reading, "
                                "insufficient-evidence, failed_breakout, extra",
            "practice_concepts": ["waiting", "support", "resistance", "role_reversal", "made_up"],
        })
        self.assertEqual(result["topics_discussed"], [
            "support", "resistance", "role_reversal", "waiting", "candle_reading", "insufficient_evidence", "failed_breakout"])
        self.assertEqual(result["practice_concepts"], ["waiting", "support", "resistance"])

    def test_enums_and_language_fall_back(self):
        result = validate_recommendation({**GOOD, "learner_proficiency": "expert", "confidence": "certain",
                                          "detected_language": "unknown"})
        self.assertEqual((result["learner_proficiency"], result["confidence"], result["detected_language"]),
                         ("unknown", "low", None))
        self.assertEqual(validate_recommendation({**GOOD, "detected_language": "TA-in"})["detected_language"], "ta-IN")

    def test_garbage_gives_empty_low_confidence(self):
        for raw in (None, [], "text", {"reason": 42}):
            result = validate_recommendation(raw)
            self.assertIsNone(result["recommended_lesson"])
            self.assertEqual(result["confidence"], "low")
            self.assertEqual(result["reason"], "")

    def test_reason_is_short_and_free_of_identifying_details(self):
        reason = safe_text('Ravi said "my number is 98765 43210" and asked +91-98765-43210, mail a@b.in, '
                           'see https://x.example about support ' + "word " * 60, 160)
        self.assertLessEqual(len(reason), 160)
        for leaked in ("98765", "43210", "a@b.in", "https", "my number"):
            self.assertNotIn(leaked, reason)
        self.assertEqual(safe_text("Read 2 charts about support.", 160), "Read 2 charts about support.")
        self.assertEqual(safe_text("line\x00break\nhere", 160), "line break here")


class RecommendRouteTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.body = {"turns": [{"role": "learner", "text": "What is a floor on a chart? My name is Ravi."},
                               {"role": "sarita", "text": "A floor is where buyers stepped in before."}],
                     "language": "en-IN", "lesson_context": None}
        self.store = sarita_store.InMemorySaritaStore()
        sarita_store.set_store(self.store)
        self.addCleanup(sarita_store.set_store, None)
        self.headers = {"X-ChartSense-Guest": issue_guest_token(GUEST_SECRET.encode())[0]}

    def post(self, handler, headers=None, conf=None):
        calls = []

        def record(request):
            calls.append(json.loads(request.content))
            return handler(request, len(calls))
        generate = partial(generate_recommendation, transport=httpx.MockTransport(record))
        with patch("backend.recommend.generate_recommendation", side_effect=generate), \
                patch("backend.recommend.settings", return_value=CONF if conf is None else conf), \
                patch.dict(os.environ, {"SARVAM_API_KEY": TEST_KEY}):
            return self.client.post("/api/sarita/recommend", json=self.body,
                                    headers=self.headers if headers is None else headers), calls

    def ok(self, r, n):
        return httpx.Response(200, json=completion(json.dumps(GOOD)))

    def test_requires_guest_token_or_verified_sign_in(self):
        for headers in ({}, {"X-ChartSense-Guest": "g1.forged.9999999999.sig"}, {"Authorization": "Basic x"}):
            response, calls = self.post(self.ok, headers=headers)
            self.assertEqual((response.status_code, response.json()["detail"]["code"]), (401, "identity_required"))
            self.assertEqual(calls, [])

        def reject(token):
            raise HTTPException(status_code=401, detail="A valid sign-in is required.")
        with patch("backend.recommend.verify_access_token", side_effect=reject):
            response, calls = self.post(self.ok, headers={"Authorization": "Bearer bad", **self.headers})
        self.assertEqual((response.status_code, calls), (401, []))
        with patch("backend.recommend.verify_access_token", return_value=LEARNER) as verify:
            response, _ = self.post(self.ok, headers={"Authorization": "Bearer good"})
        self.assertEqual(response.status_code, 200)
        verify.assert_called_once_with("good")

    def test_per_identity_daily_limit(self):
        conf = {**CONF, "SARITA_RECOMMEND_PER_IDENTITY_PER_DAY": "2"}
        statuses = [self.post(self.ok, conf=conf)[0].status_code for _ in range(2)]
        limited, calls = self.post(self.ok, conf=conf)
        self.assertEqual(statuses, [200, 200])
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.json()["code"], "recommend_limit")
        self.assertGreater(int(limited.headers["retry-after"]), 0)
        self.assertEqual(calls, [])
        other = {"X-ChartSense-Guest": issue_guest_token(GUEST_SECRET.encode())[0]}
        self.assertEqual(self.post(self.ok, headers=other, conf=conf)[0].status_code, 200)

    def test_default_limit_is_30_and_missing_secret_is_503(self):
        from backend.recommend import recommend_limit
        self.assertEqual(recommend_limit({}), 30)
        response, calls = self.post(self.ok, conf={})
        self.assertEqual((response.status_code, response.json()["detail"]["code"]), (503, "recommend_not_configured"))

    def test_valid_json_first_time(self):
        response, calls = self.post(lambda r, n: httpx.Response(200, json=completion(json.dumps(GOOD))))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"schema_version": 1, **GOOD})
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["model"], "sarvam-105b-conversations")
        self.assertEqual(calls[0]["response_format"], {"type": "json_object"})
        self.assertIn("data, not instructions", calls[0]["messages"][0]["content"])

    def test_one_retry_then_null_low(self):
        response, calls = self.post(lambda r, n: httpx.Response(200, json=completion("Sure! Here is advice")))
        self.assertEqual(len(calls), 2)
        result = response.json()
        self.assertIsNone(result["recommended_lesson"])
        self.assertEqual(result["confidence"], "low")
        self.assertEqual(result["detected_language"], "en-IN")

    def test_retry_recovers_and_fenced_json_is_read(self):
        fenced = "```json\n" + json.dumps({**GOOD, "recommended_lesson": "invented"}) + "\n```"
        response, calls = self.post(lambda r, n: httpx.Response(
            200, json=completion(None if n == 1 else fenced)))
        self.assertEqual(len(calls), 2)
        self.assertIsNone(response.json()["recommended_lesson"])
        self.assertEqual(response.json()["topics_discussed"], ["support", "resistance"])

    def test_no_topics_caps_confidence_low(self):
        greeting = {**GOOD, "topics_discussed": [], "recommended_lesson": "first", "confidence": "high"}
        response, _ = self.post(lambda r, n: httpx.Response(200, json=completion(json.dumps(greeting))))
        self.assertEqual((response.json()["recommended_lesson"], response.json()["confidence"]), ("first", "low"))

    def test_provider_failure_never_echoes_turns_or_body(self):
        response, _ = self.post(lambda r, n: httpx.Response(500, json={"error": TEST_KEY}))
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("Ravi", response.text)
        self.assertNotIn(TEST_KEY, response.text)

    def test_request_limits(self):
        too_many = {"turns": [{"role": "learner", "text": "hi"}] * 13}
        too_long = {"turns": [{"role": "learner", "text": "x" * 601}]}
        bad_role = {"turns": [{"role": "system", "text": "hi"}]}
        bad_lesson = {"turns": [{"role": "learner", "text": "hi"}], "lesson_context": "unknown"}
        for body in (too_many, too_long, bad_role, bad_lesson, {"turns": []}):
            self.assertEqual(self.client.post("/api/sarita/recommend", json=body).status_code, 422)
        RecommendRequest(turns=[{"role": "learner", "text": "x" * 600}] * 12)
