import hashlib
import hmac
import json
import time
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.sarita_calls import (
    MAX_WEBHOOK_BYTES, CallProviderError, OutboundConfig,
    WebhookError, initiate_verified_outbound, parse_inbound_result, verify_signature,
)
from backend import sarita_store
from backend.sarita_routes import router

SECRET = "whsec_test-only"
DEPLOYMENT = "test-deployment"
TEST_AGENT_ID = "test-agent"
CONF = {"SARITA_WEBHOOK_SECRET": SECRET, "SARITA_DEPLOYMENT_ID": DEPLOYMENT, "SARITA_AGENT_ID": TEST_AGENT_ID}


def payload(**changes):
    base = {
        "app_id": TEST_AGENT_ID, "deployment_id": DEPLOYMENT,
        "interaction_id": "20261226/test-fixture", "duration": 43.25,
        "user_phone_number": "+919000000000", "agent_phone_number": "+919000000001",
        "final_agent_variables": {"call_summary": "private summary", "briefing_delivered": True},
        "output_agent_variables": {"topics_discussed": ["Support", "role reversal", "personal detail"]},
        "interaction_transcript": [{"role": "user", "en_text": "private transcript"}],
        "recording_url": "https://example.invalid/private",
    }
    base.update(changes)
    return json.dumps(base).encode()


def signature(body, timestamp=None):
    timestamp = timestamp or str(int(time.time()))
    digest = hmac.new(SECRET.encode(), timestamp.encode() + b"." + body, hashlib.sha256)
    return {"Sarvam-Timestamp": timestamp, "Sarvam-Signature": "sha256=" + digest.hexdigest()}


class SaritaSignedDeliveryTests(TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.store = sarita_store.InMemorySaritaStore()
        sarita_store.set_store(self.store)
        self.addCleanup(sarita_store.set_store, None)

    def test_signature_binds_raw_body_and_time(self):
        raw = payload()
        signed = signature(raw)
        verify_signature(SECRET, signed["Sarvam-Timestamp"], signed["Sarvam-Signature"], raw)
        with self.assertRaises(WebhookError):
            verify_signature(SECRET, signed["Sarvam-Timestamp"], signed["Sarvam-Signature"], raw + b" ")
        for timestamp in (str(int(time.time()) - 301), str(int(time.time()) + 301)):
            aged = signature(raw, timestamp)
            with self.assertRaises(WebhookError):
                verify_signature(SECRET, timestamp, aged["Sarvam-Signature"], raw)

    def test_projection_discards_all_pii_and_free_text(self):
        value = parse_inbound_result(payload(), expected_agent=TEST_AGENT_ID, expected_deployment=DEPLOYMENT)
        self.assertEqual(value.lesson_ids, ("support-resistance", "role-reversal"))
        self.assertEqual(value.duration_seconds, 43)
        self.assertTrue(value.briefing_delivered)
        for sensitive in ("private", "+919", "personal detail", "test-fixture", "https:"):
            self.assertNotIn(sensitive, repr(value))

    def test_webhook_returns_only_ack_and_dedupes(self):
        raw = payload()
        with patch("backend.sarita_routes.settings", return_value=CONF):
            first = self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(raw), content=raw)
            second = self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(raw), content=raw)
        self.assertEqual(first.json(), {"accepted": True, "duplicate": False, "linked": False})
        self.assertEqual(second.json(), {"accepted": True, "duplicate": True, "linked": False})
        self.assertEqual(len(self.store.webhooks), 1)
        self.assertNotIn("test-fixture", str(self.store.webhooks))
        self.assertNotIn("private", str(self.store.webhooks))
        self.assertEqual(self.store.summaries, [])

    def test_forgeries_wrong_deployment_and_oversize_are_rejected(self):
        raw = payload()
        wrong = payload(deployment_id="elsewhere")
        with patch("backend.sarita_routes.settings", return_value=CONF):
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", content=raw).status_code, 401)
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(raw), content=raw+b" ").status_code, 401)
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(wrong), content=wrong).status_code, 400)
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", content=b"x"*(MAX_WEBHOOK_BYTES+1)).status_code, 413)
            invalid = payload(duration="42")
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", headers=signature(invalid), content=invalid).status_code, 400)
        self.assertFalse(self.store.webhooks)

    def test_missing_config_closes_webhook_and_capabilities(self):
        with patch("backend.sarita_routes.settings", return_value={}):
            self.assertEqual(self.client.get("/api/sarita/capabilities").json(),
                             {"inbound_webhook": False, "outbound_call": False, "browser_voice": False,
                              "phone": False, "limits": {"per_identity_per_day": 3, "max_seconds": 480}})
            self.assertEqual(self.client.post("/api/webhooks/sarvam/call-ended", content=payload()).status_code, 503)
        with patch("backend.sarita_routes.settings", return_value=CONF):
            caps = self.client.get("/api/sarita/capabilities").json()
            self.assertEqual((caps["inbound_webhook"], caps["outbound_call"], caps["browser_voice"]), (True, False, False))


class SaritaOutboundAdapterTests(TestCase):
    def setUp(self):
        self.config = OutboundConfig.from_settings({
            "SARITA_AGENT_ID": TEST_AGENT_ID,
            "SARITA_ORG_ID": "org-123", "SARITA_WORKSPACE_ID": "workspace-123",
            "SARITA_APP_VERSION": "3", "SARITA_CONNECTION_ID": "connection-123",
            "SARITA_AGENT_PHONE": "+919000000001", "SARITA_VOICE_AGENTS_API_KEY": "private-key",
        })

    def test_documented_request_only(self):
        def handle(request):
            self.assertEqual(str(request.url), "https://apps.sarvam.ai/api/outbounds/v1/orgs/org-123/workspaces/workspace-123/outbounds")
            self.assertEqual(request.headers["X-API-Key"], "private-key")
            self.assertEqual(json.loads(request.content), {
                "app_config": {"app_id": TEST_AGENT_ID, "app_version": 3,
                               "connection_config": {"connection_id": "connection-123",
                                                     "agent_phone_number": "+919000000001"}},
                "user_config": {"user_phone_number": "+919000000000"},
            })
            return httpx.Response(200, json={"attempt_id": "test-attempt"})
        attempt = initiate_verified_outbound(self.config, verified_recipient="+919000000000", consented=True,
                                             transport=httpx.MockTransport(handle))
        self.assertEqual(attempt, "test-attempt")
        self.assertNotIn("private-key", repr(self.config))

    def test_consent_and_number_validation_precede_request(self):
        def never(request):
            self.fail("Must never send a request")
        for number, consent in (("+919000000000", False), ("not-a-phone", True)):
            with self.assertRaises(ValueError):
                initiate_verified_outbound(self.config, verified_recipient=number, consented=consent,
                                           transport=httpx.MockTransport(never))

    def test_ambiguous_failure_no_retry_or_provider_body_exposure(self):
        calls = []
        def fail(request):
            calls.append(request)
            return httpx.Response(503, json={"error": "private-key"})
        with self.assertRaises(CallProviderError) as err:
            initiate_verified_outbound(self.config, verified_recipient="+919000000000", consented=True,
                                       transport=httpx.MockTransport(fail))
        self.assertNotIn("private-key", str(err.exception))
        self.assertEqual(len(calls), 1)
