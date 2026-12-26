"""Webhook projection through the shared validator, durable dedup and linking rules.

CONTRACT-TESTED with signed fixtures that follow Sarvam's documented payload.
No real delivery has been captured yet.
"""
import json
from unittest import TestCase
from unittest.mock import patch
from uuid import UUID

from fastapi.testclient import TestClient

from backend import sarita_store
from backend.app import app
from backend.guest import reference_hash
from backend.sarita_calls import parse_inbound_result
from backend.tests.test_sarita_calls import CONF, DEPLOYMENT, TEST_AGENT_ID, signature

GUEST_SECRET = "test-only-guest-secret-0123456789abcdef"
LEARNER = UUID("11111111-2222-3333-4444-555555555555")
VARS = {
    "topics_discussed": "support, resistance, my bank account",
    "recommended_lesson": "support-resistance",
    "practice_concepts": "support",
    "detected_language": "hi-IN",
    "learner_proficiency": "beginner",
    "briefing_delivered": "true",
    "call_summary": "The learner, Asha from Pune (98765 43210), asked what a floor is.",
}


def web_payload(**changes):
    base = {"app_id": TEST_AGENT_ID, "deployment_id": DEPLOYMENT, "interaction_id": "ref-web-1",
            "reference_id": "ref-web-1", "duration": 120, "output_agent_variables": VARS}
    base.update(changes)
    return json.dumps(base).encode()


class WebhookValidatorTests(TestCase):
    def test_output_variables_use_shared_validator(self):
        result = parse_inbound_result(web_payload(), expected_agent=TEST_AGENT_ID, expected_deployment=DEPLOYMENT)
        self.assertEqual(result.recommendation, {
            "schema_version": 1, "detected_language": "hi-IN", "topics_discussed": ["support", "resistance"],
            "learner_proficiency": "beginner", "recommended_lesson": "support-resistance",
            "practice_concepts": ["support"], "confidence": "medium", "reason": ""})
        self.assertEqual(result.lesson_ids, ("support-resistance",))
        self.assertTrue(result.briefing_delivered)
        self.assertFalse(result.is_phone)
        self.assertNotIn("98765", result.call_summary)
        self.assertIsNone(result.web_reference)  # linking disabled by default

    def test_briefing_delivered_accepts_enum_strings_and_booleans(self):
        for value, expected in (("true", True), ("FALSE", False), (True, True), (False, False),
                                ("yes", True), ("No", False), ("maybe", None), (1, None)):
            raw = web_payload(output_agent_variables={**VARS, "briefing_delivered": value})
            result = parse_inbound_result(raw, expected_agent=TEST_AGENT_ID, expected_deployment=DEPLOYMENT)
            self.assertIs(result.briefing_delivered, expected)

    def test_live_agent_variables_topics_asked_and_yes_no(self):
        # Shape of Sarita's live agent (version 6): only call_summary, briefing_delivered, topics_asked.
        live = {"call_summary": "The learner asked how candles show price.", "briefing_delivered": "yes",
                "topics_asked": "Candlestick, support and resistance, crypto tips"}
        result = parse_inbound_result(web_payload(output_agent_variables=live),
                                      expected_agent=TEST_AGENT_ID, expected_deployment=DEPLOYMENT)
        self.assertIs(result.briefing_delivered, True)
        self.assertEqual(result.recommendation["topics_discussed"], ["candle_reading", "support", "resistance"])
        self.assertIsNone(result.recommendation["recommended_lesson"])
        self.assertEqual(result.recommendation["confidence"], "low")
        self.assertEqual(result.lesson_ids, ("first", "support-resistance"))

    def test_none_and_unknown_lessons_are_null(self):
        for value in ("none", "trade-signals"):
            raw = web_payload(output_agent_variables={**VARS, "recommended_lesson": value})
            result = parse_inbound_result(raw, expected_agent=TEST_AGENT_ID, expected_deployment=DEPLOYMENT)
            self.assertIsNone(result.recommendation["recommended_lesson"])
            self.assertEqual(result.recommendation["confidence"], "low")


class WebhookLinkingTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.store = sarita_store.InMemorySaritaStore()
        sarita_store.set_store(self.store)
        self.addCleanup(sarita_store.set_store, None)
        self.store.opted_in.add(LEARNER)
        self.store.record_voice_session("identity", reference_hash(GUEST_SECRET.encode(), "ref-web-1"), LEARNER)
        self.conf = {**CONF, "CHARTSENSE_GUEST_SECRET": GUEST_SECRET}

    def post(self, raw):
        with patch("backend.sarita_routes.settings", return_value=self.conf):
            return self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(raw), content=raw).json()

    def test_disabled_by_default_even_when_reference_matches(self):
        self.assertEqual(self.post(web_payload()), {"accepted": True, "duplicate": False, "linked": False})
        self.assertEqual(self.store.summaries, [])

    def test_enabled_field_links_opted_in_learner_once(self):
        with patch("backend.sarita_calls.ENABLED_WEB_REFERENCE_FIELDS", ("reference_id",)):
            first = self.post(web_payload())
            second = self.post(web_payload())
        self.assertEqual(first, {"accepted": True, "duplicate": False, "linked": True})
        self.assertEqual(second, {"accepted": True, "duplicate": True, "linked": False})
        self.assertEqual(len(self.store.summaries), 1)
        saved = self.store.summaries[0]
        self.assertEqual((saved["learner_id"], saved["topics"], saved["recommended_lesson"]),
                         (LEARNER, ["support", "resistance"], "support-resistance"))
        for leaked in ("98765", "43210"):
            self.assertNotIn(leaked, saved["summary"])

    def test_phone_calls_never_link(self):
        with patch("backend.sarita_calls.ENABLED_WEB_REFERENCE_FIELDS", ("reference_id",)):
            result = self.post(web_payload(user_phone_number="+919000000000"))
        self.assertEqual(result["linked"], False)
        self.assertEqual(self.store.summaries, [])

    def test_opted_out_learner_gets_nothing_saved(self):
        self.store.opted_in.clear()
        with patch("backend.sarita_calls.ENABLED_WEB_REFERENCE_FIELDS", ("reference_id",)):
            self.post(web_payload(interaction_id="ref-web-2"))
        self.assertEqual(self.store.summaries, [])

    def test_unknown_reference_does_not_link(self):
        with patch("backend.sarita_calls.ENABLED_WEB_REFERENCE_FIELDS", ("reference_id",)):
            result = self.post(web_payload(reference_id="someone-else", interaction_id="ref-web-3"))
        self.assertFalse(result["linked"])
