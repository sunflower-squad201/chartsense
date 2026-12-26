import base64
import json
import os
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import sarvam_speech
from backend.app import app

TEST_KEY = "offline-test-credential"


class SpeechTests(TestCase):
    def setUp(self):
        sarvam_speech._cache.clear()
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        p = patch.dict(os.environ, {"SARVAM_API_KEY": TEST_KEY})
        p.start()
        self.addCleanup(p.stop)

    def route(self, handler):
        real = sarvam_speech._client
        p = patch.object(sarvam_speech, "_client", side_effect=lambda key, _t: real(key, httpx.MockTransport(handler)))
        p.start()
        self.addCleanup(p.stop)

    def test_returns_audio_from_bulbul_and_asks_once_per_line(self):
        sent = []

        def handler(request):
            sent.append(json.loads(request.content))
            return httpx.Response(200, json={"request_id": "x", "audios": [base64.b64encode(b"sound").decode()]})

        self.route(handler)
        for _ in range(2):
            r = self.client.post("/api/speak", json={"text": "This is a candle.", "language": "hi-IN"})
            self.assertEqual((r.status_code, r.content, r.headers["content-type"]), (200, b"sound", "audio/mpeg"))
        self.assertEqual(len(sent), 1)
        self.assertEqual((sent[0]["model"], sent[0]["output_audio_codec"]), ("bulbul:v3", "mp3"))

    def test_refuses_languages_without_a_voice_and_reports_failures(self):
        self.assertEqual(self.client.post("/api/speak", json={"text": "x", "language": "ur-IN"}).status_code, 422)
        self.route(lambda request: httpx.Response(402, json={"error": {"message": TEST_KEY}}))
        r = self.client.post("/api/speak", json={"text": "x", "language": "en-IN"})
        self.assertEqual(r.status_code, 503)
        self.assertNotIn(TEST_KEY, r.text)
