import json
import os
from functools import partial
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.app import InstructorContext, app
from backend.sarvam_provider import generate_reply


TEST_KEY = "offline-test-credential"


def completion(content):
    return {
        "id": "offline-fixture",
        "object": "chat.completion",
        "created": 0,
        "model": "sarvam-105b",
        "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}},
        ],
    }


class ApplicationTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def post_with_transport(self, handler):
        reply = partial(generate_reply, transport=httpx.MockTransport(handler))
        with patch("backend.app.generate_reply", side_effect=reply), patch.dict(
            os.environ, {"SARVAM_API_KEY": TEST_KEY}
        ):
            return self.client.post("/instructor", json={"message": "  What is an open price?  "})

    def test_health_does_not_use_provider(self):
        with patch("backend.app.generate_reply") as provider:
            response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})
        provider.assert_not_called()

    def test_instructor_validates_input_before_using_provider(self):
        invalid_payloads = [{}, {"message": "  "}, {"message": 12}, {"message": "x" * 2001}]
        with patch("backend.app.generate_reply") as provider:
            for payload in invalid_payloads:
                with self.subTest(payload=payload):
                    self.assertEqual(self.client.post("/instructor", json=payload).status_code, 422)
        provider.assert_not_called()

    def test_instructor_sends_expected_request_and_returns_only_reply(self):
        def handler(request):
            self.assertEqual(request.method, "POST")
            self.assertEqual(str(request.url), "https://api.sarvam.ai/v2/chat/completions")
            self.assertEqual(request.headers["api-subscription-key"], TEST_KEY)
            body = json.loads(request.content)
            self.assertEqual(body["model"], "sarvam-105b-conversations")
            self.assertEqual([message["role"] for message in body["messages"]], ["system", "user"])
            self.assertEqual(body["messages"][1]["content"], "What is an open price?")
            self.assertEqual(body["max_tokens"], 2000)
            return httpx.Response(200, json=completion(" It is the session's opening price. "))

        response = self.post_with_transport(handler)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"reply": "It is the session's opening price."})

    def test_empty_answer_is_a_provider_failure(self):
        for payload in (completion(None), completion("  "), {**completion(""), "choices": []}):
            with self.subTest(payload=payload):
                response = self.post_with_transport(lambda request: httpx.Response(200, json=payload))
                self.assertEqual(response.status_code, 502)
                self.assertEqual(response.json()["detail"]["code"], "provider_empty")

    def test_missing_credential_is_service_unavailable(self):
        with patch.dict(os.environ, {"SARVAM_API_KEY": ""}):
            response = self.client.post("/instructor", json={"message": "What is an open price?"})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"]["code"], "not_configured")

    def test_provider_statuses_are_translated_and_bodies_omitted(self):
        for upstream, expected, code in (
            (403, 502, "provider_auth"),
            (402, 503, "provider_credits"),
            (429, 503, "provider_rate_limit"),
            (500, 502, "provider_error"),
        ):
            with self.subTest(upstream=upstream):
                response = self.post_with_transport(
                    lambda request: httpx.Response(upstream, json={"error": {"message": TEST_KEY}})
                )
                self.assertEqual(response.status_code, expected)
                self.assertEqual(response.json()["detail"]["code"], code)
                self.assertNotIn(TEST_KEY, response.text)

    def test_network_and_timeout_failures(self):
        for failure, status, code in (
            (httpx.ConnectError, 502, "provider_network"),
            (httpx.ReadTimeout, 504, "provider_timeout"),
        ):
            with self.subTest(failure=failure):
                def handler(request):
                    raise failure(TEST_KEY, request=request)

                response = self.post_with_transport(handler)
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["detail"]["code"], code)
                self.assertNotIn(TEST_KEY, response.text)

    def test_malformed_provider_json_is_a_provider_failure(self):
        response = self.post_with_transport(lambda request: httpx.Response(200, text="not json"))
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["detail"]["code"], "provider_payload")

    def test_chart_context_goes_into_the_system_message_only(self):
        context = {
            "lesson": "When a ceiling becomes a floor",
            "visible_candles": [{"day": 7, "open": 410.0, "high": 413.5, "low": 409.25, "close": 412.0}],
            "learner_level": 412.0,
            "learner_stance": "holds",
            "days_uncovered_since_call": 2,
        }

        def handler(request):
            messages = json.loads(request.content)["messages"]
            self.assertEqual(messages[1]["content"], "Why does the line matter?")
            system = messages[0]["content"]
            for expected in ("When a ceiling becomes a floor", "7: 410.00 413.50 409.25 412.00", "line at 412.00",
                             "turn at their line", "since that call: 2"):
                self.assertIn(expected, system)
            return httpx.Response(200, json=completion("It marks where price turned before."))

        reply = partial(generate_reply, transport=httpx.MockTransport(handler))
        with patch("backend.app.generate_reply", side_effect=reply), patch.dict(os.environ, {"SARVAM_API_KEY": TEST_KEY}):
            response = self.client.post("/instructor", json={"message": "Why does the line matter?", "context": context})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"reply": "It marks where price turned before."})

    def test_context_names_the_timeframe_of_the_candles(self):
        candle = {"day": 1, "open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5}
        context = InstructorContext(lesson="Workspace", visible_candles=[candle], timeframe="15 minutes").describe()
        self.assertIn("15 minutes per candle", context)
        self.assertNotIn("daily", context)
        self.assertIn("daily", InstructorContext(lesson="Lesson", visible_candles=[candle]).describe())

    def test_invalid_context_is_rejected_before_using_provider(self):
        candle = {"day": 1, "open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0}
        bad = [
            {"lesson": "x", "visible_candles": [candle] * 61},
            {"lesson": "x", "visible_candles": [{**candle, "hidden": True}]},
            {"lesson": "x", "visible_candles": [], "learner_stance": "moon"},
            {"lesson": "", "visible_candles": []},
        ]
        with patch("backend.app.generate_reply") as provider:
            for context in bad:
                with self.subTest(context=context):
                    response = self.client.post("/instructor", json={"message": "hi", "context": context})
                    self.assertEqual(response.status_code, 422)
        provider.assert_not_called()
