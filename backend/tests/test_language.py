import json
import os
import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import sarvam_language
from backend.app import app

TEST_KEY = "offline-test-credential"


class LanguageTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cache_file = Path(folder.name) / "translations.json"
        patches = [
            patch.object(sarvam_language, "CACHE_FILE", self.cache_file),
            patch.object(sarvam_language, "_cache", None),
            patch.dict(os.environ, {"SARVAM_API_KEY": TEST_KEY}),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def route(self, handler, chat=None):
        """Send the SDK's requests to `handler` instead of Sarvam.

        Chat requests (context-aware translation) go to `chat`; by default they fail, so the
        Mayura / Sarvam Translate fallback is what these tests exercise.
        """
        real = sarvam_language._client

        def split(request):
            if request.url.path.endswith("/chat/completions"):
                return chat(request) if chat else httpx.Response(503, json={"error": {"message": "unavailable"}})
            return handler(request)

        def fake(key, transport):
            return real(key, httpx.MockTransport(split))

        p = patch.object(sarvam_language, "_client", side_effect=fake)
        p.start()
        self.addCleanup(p.stop)

    def test_languages_lists_all_23(self):
        codes = self.client.get("/api/languages").json()["languages"]
        self.assertEqual(len(codes), 23)
        self.assertIn("ta-IN", codes)
        self.assertIn("ur-IN", codes)

    def test_translate_picks_model_by_language_and_caches(self):
        calls = []

        def handler(request):
            body = json.loads(request.content)
            calls.append(body)
            return httpx.Response(200, json={"request_id": "x", "translated_text": f"[{body['target_language_code']}] {body['input']}", "source_language_code": "en-IN"})

        self.route(handler)
        r = self.client.post("/api/translate", json={"texts": ["Play", "Pause", "Play"], "to": "ta-IN"})
        self.assertEqual(r.json(), {"texts": ["[ta-IN] Play", "[ta-IN] Pause", "[ta-IN] Play"]})
        self.assertEqual(len(calls), 2)
        self.assertEqual({c["model"] for c in calls}, {"mayura:v1"})
        self.assertEqual({c["mode"] for c in calls}, {"classic-colloquial"})

        self.client.post("/api/translate", json={"texts": ["Play"], "to": "ta-IN"})
        self.assertEqual(len(calls), 2, "cached text is not sent again")
        self.assertTrue(self.cache_file.exists())

        self.client.post("/api/translate", json={"texts": ["Play"], "to": "ur-IN"})
        self.assertEqual(calls[-1]["model"], "sarvam-translate:v1")

    def test_context_translation_is_used_first_and_validated(self):
        translate_calls, chat_calls = [], []

        def chat(request):
            body = json.loads(request.content)
            chat_calls.append(body)
            texts = json.loads(body["messages"][1]["content"])["texts"]
            # "Pause" comes back in English: rejected, so it falls back to Mayura.
            outs = ["कीमत वापस नीचे आई" if t == "It falls back" else t for t in texts]
            message = {"role": "assistant", "content": json.dumps({"translations": outs}, ensure_ascii=False)}
            return httpx.Response(200, json={"id": "x", "object": "chat.completion", "created": 0, "model": "m",
                                             "choices": [{"index": 0, "message": message, "finish_reason": "stop"}]})

        def handler(request):
            body = json.loads(request.content)
            translate_calls.append(body)
            return httpx.Response(200, json={"request_id": "x", "translated_text": "रोकें", "source_language_code": "en-IN"})

        self.route(handler, chat)
        r = self.client.post("/api/translate", json={"texts": ["It falls back", "Pause"], "to": "hi-IN"})
        self.assertEqual(r.json(), {"texts": ["कीमत वापस नीचे आई", "रोकें"]})
        self.assertEqual(len(chat_calls), 1)
        system = chat_calls[0]["messages"][0]["content"]
        self.assertIn("never that someone refuses", system)
        self.assertIn("resistance", system)
        self.assertEqual([c["input"] for c in translate_calls], ["Pause"])

    def test_context_translation_skipped_for_languages_it_does_not_cover(self):
        self.route(lambda request: httpx.Response(200, json={"request_id": "x", "translated_text": "ٹھیک", "source_language_code": "en-IN"}),
                   chat=lambda request: self.fail("no chat request expected for Urdu"))
        self.assertEqual(self.client.post("/api/translate", json={"texts": ["Play"], "to": "ur-IN"}).json(), {"texts": ["ٹھیک"]})

    def test_english_needs_no_provider(self):
        self.route(lambda request: self.fail("no request expected"))
        r = self.client.post("/api/translate", json={"texts": ["Play"], "to": "en-IN"})
        self.assertEqual(r.json(), {"texts": ["Play"]})

    def test_partial_failure_keeps_english_and_total_failure_is_an_error(self):
        def handler(request):
            body = json.loads(request.content)
            if body["input"] == "Bad":
                return httpx.Response(500, json={"error": {"message": TEST_KEY}})
            return httpx.Response(200, json={"request_id": "x", "translated_text": "ok", "source_language_code": "en-IN"})

        self.route(handler)
        r = self.client.post("/api/translate", json={"texts": ["Good", "Bad"], "to": "hi-IN"})
        self.assertEqual(r.json(), {"texts": ["ok", "Bad"]})
        r = self.client.post("/api/translate", json={"texts": ["Bad"], "to": "hi-IN"})
        self.assertEqual(r.status_code, 502)
        self.assertNotIn(TEST_KEY, r.text)

    def test_translate_validates_before_using_provider(self):
        self.route(lambda request: self.fail("no request expected"))
        for body in ({"texts": ["x"], "to": "xx-IN"}, {"texts": ["x" * 1001], "to": "hi-IN"}, {"texts": ["x"] * 101, "to": "hi-IN"}, {"texts": ["x"]}):
            with self.subTest(body=str(body)[:40]):
                self.assertEqual(self.client.post("/api/translate", json=body).status_code, 422)

    def test_detect_language(self):
        self.route(lambda request: httpx.Response(200, json={"request_id": "x", "language_code": "ta-IN", "script_code": "Taml"}))
        self.assertEqual(self.client.post("/api/detect-language", json={"text": "வணக்கம்"}).json(), {"language": "ta-IN"})

    def test_detect_unsupported_is_none_and_missing_key_is_503(self):
        self.route(lambda request: httpx.Response(200, json={"request_id": "x", "language_code": "fr-FR", "script_code": "Latn"}))
        self.assertEqual(self.client.post("/api/detect-language", json={"text": "bonjour"}).json(), {"language": None})
        with patch.dict(os.environ, {"SARVAM_API_KEY": ""}):
            self.assertEqual(self.client.post("/api/detect-language", json={"text": "hi"}).status_code, 503)

    def test_explained_instead_of_translated_falls_back_then_keeps_english(self):
        calls = []

        def handler(request):
            body = json.loads(request.content)
            calls.append(body["model"])
            if body["model"] == "mayura:v1":
                return httpx.Response(200, json={"request_id": "x", "translated_text": "**Support and Resistance**: " + "x" * 200, "source_language_code": "en-IN"})
            text = "ஆதரவு" if body["input"] == "Support" else "**bad**"
            return httpx.Response(200, json={"request_id": "x", "translated_text": text, "source_language_code": "en-IN"})

        self.route(handler)
        r = self.client.post("/api/translate", json={"texts": ["Support", "Resistance"], "to": "ta-IN"})
        self.assertEqual(r.json(), {"texts": ["ஆதரவு", "Resistance"]})
        self.assertEqual(sorted(calls), ["mayura:v1", "mayura:v1", "sarvam-translate:v1", "sarvam-translate:v1"])

    def test_transcribe_sends_audio_to_saaras_and_returns_language(self):
        seen = {}

        def handler(request):
            seen["path"] = request.url.path
            seen["body"] = request.content
            return httpx.Response(200, json={"request_id": "x", "transcript": " कैंडल क्या है ", "language_code": "hi-IN"})

        self.route(handler)
        audio = b"\x1a\x45\xdf\xa3" + b"\0" * 500
        r = self.client.post("/api/transcribe", content=audio, headers={"Content-Type": "audio/webm;codecs=opus"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"transcript": "कैंडल क्या है", "language": "hi-IN"})
        self.assertEqual(seen["path"], "/speech-to-text")
        self.assertIn(b"saaras:v4", seen["body"])
        self.assertIn(audio, seen["body"])
        self.assertNotIn(b'name="language_code"', seen["body"])

    def test_transcribe_passes_a_chosen_language(self):
        seen = {}

        def handler(request):
            seen["body"] = request.content
            return httpx.Response(200, json={"request_id": "x", "transcript": "ok", "language_code": "ta-IN"})

        self.route(handler)
        r = self.client.post("/api/transcribe?language=ta-IN", content=b"\0" * 500, headers={"Content-Type": "audio/webm"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn(b"ta-IN", seen["body"])

    def test_transcribe_rejects_bad_input_and_hides_the_key(self):
        self.assertEqual(self.client.post("/api/transcribe", content=b"\0" * 500, headers={"Content-Type": "text/plain"}).status_code, 415)
        self.assertEqual(self.client.post("/api/transcribe", content=b"\0" * 10, headers={"Content-Type": "audio/webm"}).status_code, 422)
        self.assertEqual(self.client.post("/api/transcribe", content=b"\0" * 2_000_001, headers={"Content-Type": "audio/webm"}).status_code, 413)
        self.assertEqual(self.client.post("/api/transcribe?language=xx", content=b"\0" * 500, headers={"Content-Type": "audio/webm"}).status_code, 422)
        self.route(lambda request: httpx.Response(500, json={"error": TEST_KEY}))
        r = self.client.post("/api/transcribe", content=b"\0" * 500, headers={"Content-Type": "audio/webm"})
        self.assertEqual(r.status_code, 502)
        self.assertNotIn(TEST_KEY, r.text)
