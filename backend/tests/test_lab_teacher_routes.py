"""HTTP contract tests; use a minimal FastAPI app to isolate lab from database and auth."""
import json
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.lab_routes import router
from backend.lab_teacher import ModelBudget
from backend.sarvam_provider import ProviderError


class TestLabTeacherRoutes(TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)
        self.budget = patch("backend.lab_routes.model_budget", ModelBudget())
        self.budget.start()
        self.addCleanup(self.budget.stop)

    def test_explicit_events_are_deterministic_and_never_spend_model_calls(self):
        with patch("backend.lab_routes.generate_reply") as reply:
            for event, expected in [("observe", "ask"), ("request_hint", "hint"), ("replay", "silence"), ("reflection", "reflect")]:
                response = self.client.post("/api/lab/twins/event", json={"chart": 0, "reveal": 0, "event": event})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                result = response.json()
                self.assertEqual(result["action"], expected)
                if event == "replay":
                    self.assertIsNone(result["message"])
                else:
                    self.assertIsInstance(result["message"], str)
            reply.assert_not_called()

    def test_provider_receives_only_server_constructed_visible_evidence(self):
        with patch("backend.lab_routes.generate_reply", return_value="Compare the highs.") as model:
            res = self.client.post("/api/lab/twins/ask", json={"chart": 1, "reveal": 1, "message": "What can I see?"})
            self.assertEqual(res.json(), {"reply": "Compare the highs."})
        context = json.loads(model.call_args.kwargs["context"].split("Chart context: ", 1)[1])
        self.assertEqual(len(context["visible_candles"]), 42)
        self.assertTrue(all(i < 42 for i in context["visible_reaction_indices"]))
        self.assertNotIn("outcome", context)

    def test_invalid_input_cannot_reach_model(self):
        questions = [
            {"chart": True, "reveal": 0, "message": "hello"},
            {"chart": 0.0, "reveal": 0, "message": "hello"},
            {"chart": 0, "reveal": True, "message": "hello"},
            {"chart": 0, "reveal": 13, "message": "hello"},
            {"chart": 0, "reveal": 0, "message": " "},
            {"chart": 0, "reveal": 0, "message": "x" * 2001},
            {"chart": 0, "reveal": 0, "message": "hello", "visible_candles": []},
        ]
        with patch("backend.lab_routes.generate_reply") as model:
            for q in questions:
                with self.subTest(q=q):
                    response = self.client.post("/api/lab/twins/ask", json=q)
                    self.assertEqual(response.status_code, 422)
            model.assert_not_called()

    def test_provider_errors_and_budget_rejection_are_safe(self):
        question = {"chart": 0, "reveal": 0, "message": "What can I see?"}
        with patch("backend.lab_routes.model_budget", ModelBudget(max_calls=1)), patch(
            "backend.lab_routes.generate_reply", side_effect=ProviderError("provider_timeout", "private provider information")
        ) as model:
            failed = self.client.post("/api/lab/twins/ask", json=question)
            self.assertEqual(failed.status_code, 503)
            self.assertEqual(failed.json(), {"detail": {"code": "provider_timeout"}})
            self.assertEqual(failed.headers["Cache-Control"], "no-store")
            rejected = self.client.post("/api/lab/twins/ask", json=question)
            self.assertEqual(rejected.status_code, 429)
            self.assertEqual(rejected.json(), {"detail": {"code": "lab_busy"}})
            self.assertIn("Retry-After", rejected.headers)
            self.assertEqual(model.call_count, 1)

    def test_non_string_empty_and_oversized_replies_are_not_returned(self):
        for value in (None, "  ", "x" * 4001):
            with self.subTest(value=type(value)), patch("backend.lab_routes.generate_reply", return_value=value):
                response = self.client.post("/api/lab/twins/ask", json={"chart": 0, "reveal": 0, "message": "What?"})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), {"detail": {"code": "provider_payload"}})

    def test_discovery_failure_applies_to_all_routes_before_performing_model_call(self):
        with patch("backend.lab_routes.demo_pair", side_effect=OSError("private filesystem detail")), patch("backend.lab_routes.generate_reply") as model:
            response = self.client.get("/api/lab/twins")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"detail": "Synthetic scenario discovery unavailable"})
            response = self.client.post("/api/lab/twins/ask", json={"chart": 0, "reveal": 0, "message": "What?"})
            self.assertEqual(response.status_code, 503)
            response = self.client.post("/api/lab/twins/event", json={"chart": 0, "reveal": 0, "event": "observe"})
            self.assertEqual(response.status_code, 503)
            model.assert_not_called()
