"""Voice session issuance (contract 4.1).

CONTRACT-TESTED ONLY: Sarvam's signed-URL endpoint is replaced by an
httpx.MockTransport that follows the shape the official SDK expects
(`@sarvam/voice-agents-sdk` 0.0.42, SocketManager.getSignedUrl). No live
Voice Agents credentials were used. This is not evidence that Sarvam works.
"""
import json
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend import sarita_store
from backend.app import app
from backend.guest import issue_guest_token, reference_hash

SECRET = "test-only-guest-secret-0123456789abcdef"
KEY = "test-voice-agents-key"
CONF = {
    "SARITA_ORG_ID": "org-1", "SARITA_WORKSPACE_ID": "ws-1", "SARITA_AGENT_ID": "agent-1",
    "SARITA_APP_VERSION": "4", "SARITA_VOICE_AGENTS_API_KEY": KEY, "CHARTSENSE_GUEST_SECRET": SECRET,
    "SARITA_ALLOW_MEMORY_STORE": "1",
}
SDK_PATH = "/api/sarita/voice/orgs/evil-org/workspaces/evil-ws/apps/evil-app/url"
SDK_QUERY = {"interaction_type": "chat", "version": "99", "user_identifier": "me@example.com",
             "user_identifier_type": "email"}
LEARNER = UUID("11111111-2222-3333-4444-555555555555")


def guest():
    return issue_guest_token(SECRET.encode())[0]


class VoiceIssuanceTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.store = sarita_store.InMemorySaritaStore()
        sarita_store.set_store(self.store)
        self.addCleanup(sarita_store.set_store, None)
        self.calls = []
        self.reply = lambda request: httpx.Response(
            200, json={"url": "wss://apps.sarvam.ai/ws/signed?token=abc", "reference_id": f"ref-{len(self.calls)}"})

    def get(self, headers=None, conf=None):
        def handle(request):
            self.calls.append(request)
            return self.reply(request)
        with patch("backend.sarita_voice.settings", return_value=CONF if conf is None else conf), \
                patch("backend.sarita_voice.provider_transport", return_value=httpx.MockTransport(handle)):
            return self.client.get(SDK_PATH, params=SDK_QUERY,
                                   headers={"X-API-Key": "browser-supplied", **(headers or {})})

    def test_issues_signed_url_using_server_configuration_only(self):
        token = guest()
        response = self.get({"X-ChartSense-Guest": token})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"url": "wss://apps.sarvam.ai/ws/signed?token=abc", "reference_id": "ref-1"})
        self.assertEqual(response.headers["cache-control"], "no-store")
        request = self.calls[0]
        parts = urlsplit(str(request.url))
        self.assertEqual(f"{parts.scheme}://{parts.netloc}{parts.path}",
                         "https://apps.sarvam.ai/api/app-runtime/orgs/org-1/workspaces/ws-1/apps/agent-1/url")
        query = {k: v[0] for k, v in parse_qs(parts.query).items()}
        self.assertEqual(query["interaction_type"], "call")
        self.assertEqual(query["version"], "4")
        self.assertEqual(query["user_identifier_type"], "custom")
        self.assertRegex(query["user_identifier"], r"^[0-9a-f]{32}$")
        self.assertNotIn(token.split(".")[1], str(request.url))
        self.assertEqual(request.headers["X-API-Key"], KEY)
        row = next(iter(self.store.voice.values()))
        self.assertEqual(row.reference_hash, reference_hash(SECRET.encode(), "ref-1"))
        self.assertIsNone(row.learner_id)
        self.assertNotIn("ref-1", repr(self.store.voice))

    def test_missing_or_invalid_identity_is_401_without_provider_call(self):
        for headers in ({}, {"X-ChartSense-Guest": "g1.forged.9999999999.sig"}, {"Authorization": "Basic abc"}):
            response = self.get(headers)
            self.assertEqual(response.status_code, 401)
        self.assertEqual(self.calls, [])

    def test_per_identity_limit_returns_429_with_retry_header(self):
        token = guest()
        statuses = [self.get({"X-ChartSense-Guest": token}).status_code for _ in range(3)]
        limited = self.get({"X-ChartSense-Guest": token})
        self.assertEqual(statuses, [200, 200, 200])
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.json()["code"], "voice_limit_identity")
        self.assertEqual(int(limited.headers["x-retry-after"]), limited.json()["retry_after_seconds"])
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(self.get({"X-ChartSense-Guest": guest()}).status_code, 200)

    def test_global_limit(self):
        conf = {**CONF, "SARITA_VOICE_GLOBAL_PER_DAY": "2"}
        self.assertEqual(self.get({"X-ChartSense-Guest": guest()}, conf).status_code, 200)
        self.assertEqual(self.get({"X-ChartSense-Guest": guest()}, conf).status_code, 200)
        response = self.get({"X-ChartSense-Guest": guest()}, conf)
        self.assertEqual((response.status_code, response.json()["code"]), (429, "voice_limit_global"))
        self.assertEqual(len(self.calls), 2)

    def test_provider_failures_are_502_without_body_and_stay_counted(self):
        failures = [
            lambda r: httpx.Response(500, json={"error": KEY}),
            lambda r: httpx.Response(302, headers={"location": "https://evil.example/"}),
            lambda r: httpx.Response(200, json={"url": "https://not-websocket.example", "reference_id": "r"}),
            lambda r: httpx.Response(200, json={"url": "wss://ok.example"}),
            lambda r: httpx.Response(200, text="not json"),
        ]
        conf = {**CONF, "SARITA_VOICE_PER_IDENTITY_PER_DAY": "10"}
        token = guest()
        for failure in failures:
            self.reply = failure
            response = self.get({"X-ChartSense-Guest": token}, conf)
            self.assertEqual(response.status_code, 502)
            self.assertEqual(response.json()["detail"], {"code": "voice_provider_error"})
            self.assertNotIn(KEY, response.text)

        def timeout(request):
            raise httpx.ReadTimeout("slow", request=request)
        self.reply = timeout
        self.assertEqual(self.get({"X-ChartSense-Guest": token}, conf).status_code, 502)
        self.assertEqual(len(self.calls), 6)
        self.assertEqual(self.store.count_all_voice_sessions(next(iter(self.store.voice.values())).day), 6)

    def test_signed_in_learner_linked_only_when_opted_in(self):
        with patch("backend.sarita_voice.verify_access_token", return_value=LEARNER) as verify:
            self.assertEqual(self.get({"Authorization": "Bearer good"}).status_code, 200)
            self.store.opted_in.add(LEARNER)
            self.assertEqual(self.get({"Authorization": "Bearer good"}).status_code, 200)
        verify.assert_called_with("good")
        learners = [row.learner_id for row in self.store.voice.values()]
        self.assertEqual(learners, [None, LEARNER])
        self.assertEqual(self.store.linked_learner_for_reference(reference_hash(SECRET.encode(), "ref-2")), LEARNER)

    def test_invalid_bearer_is_rejected_not_downgraded_to_guest(self):
        def reject(token):
            raise HTTPException(status_code=401, detail="A valid sign-in is required.")
        with patch("backend.sarita_voice.verify_access_token", side_effect=reject):
            response = self.get({"Authorization": "Bearer bad", "X-ChartSense-Guest": guest()})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(self.calls, [])

    def test_not_configured_and_non_durable_store(self):
        for conf in ({}, {**CONF, "SARITA_APP_VERSION": "draft"}, {k: v for k, v in CONF.items()
                                                                     if k != "SARITA_ALLOW_MEMORY_STORE"}):
            response = self.get({"X-ChartSense-Guest": guest()}, conf)
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["detail"], {"code": "voice_not_configured"})
        self.assertEqual(self.calls, [])

    def test_capabilities_reflect_voice_and_phone_configuration(self):
        conf = {**CONF, "SARITA_VOICE_PER_IDENTITY_PER_DAY": "5", "VITE_SARITA_PHONE": "+91 80000 00000"}
        with patch("backend.sarita_routes.settings", return_value=conf):
            caps = self.client.get("/api/sarita/capabilities").json()
        self.assertEqual(caps, {"inbound_webhook": False, "outbound_call": False, "browser_voice": True,
                                "phone": True, "limits": {"per_identity_per_day": 5, "max_seconds": 480}})
        with patch("backend.sarita_routes.settings",
                   return_value={k: v for k, v in conf.items() if k != "SARITA_ALLOW_MEMORY_STORE"}):
            self.assertFalse(self.client.get("/api/sarita/capabilities").json()["browser_voice"])
        json.dumps(caps)
