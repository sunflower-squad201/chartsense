"""Synthetic Market Twins end-to-end replay and provider transport regressions.

No test contacts Sarvam. These checks do not score the semantics of a model
reply or demonstrate learner mastery.
"""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend.market_scout import discover, load_csv, market_twins, write_synthetic_demo
from backend.scenario_architect import draft_scenario, instructor_context, learner_view


class LabOfflineQualityTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        path = Path(directory.name) / "demo.csv"
        write_synthetic_demo(path)
        self.dataset = load_csv(
            path, instrument="DEMO/USD", timeframe="15m", source="quality test fixture",
            data_kind="synthetic",
        )
        candidates = {c.id: c for c in discover(self.dataset)}
        twins = market_twins(tuple(candidates.values()))
        self.assertTrue(twins, "fixture must contain at least one valid twin")
        pair = twins[0]
        self.candidates = (candidates[pair.left_id], candidates[pair.right_id])
        self.drafts = tuple(draft_scenario(self.dataset, c) for c in self.candidates)

    def test_independent_reading_of_replay_confirms_different_outcomes(self):
        """Check raw closing prices, not merely the scout's outcome labels."""
        rows = self.dataset.series.candles
        a, b = self.candidates
        self.assertLess(a.outcome_end, b.observation_start)
        verdicts = []
        for candidate in self.candidates:
            earlier_high = max(rows[j].high for j in candidate.reaction_indices)
            first_close = rows[candidate.observation_end].close
            later_closes = [row.close for row in rows[candidate.observation_end + 1:candidate.outcome_end + 1]]
            self.assertGreater(first_close, earlier_high)
            self.assertTrue(later_closes)
            # Independent simple check on this deliberately clear fixture;
            # it is not a general definition of either market pattern.
            if any(close < earlier_high for close in later_closes):
                verdicts.append("returned_below_prior_high")
            elif all(close > earlier_high for close in later_closes):
                verdicts.append("remained_above_prior_high")
        self.assertCountEqual(verdicts, ["returned_below_prior_high", "remained_above_prior_high"])

    def test_each_replay_step_is_a_prefix_and_teacher_context_matches_it(self):
        """Inspect both projections at every legitimate replay position."""
        forbidden_view = {"outcome", "outcome_end", "outcome_first_index", "candidate", "rubric", "mastery", "score"}
        allowed_context = {"instrument", "timeframe", "data_kind", "objective", "difficulty",
                           "visible_candles", "days_uncovered_since_call"}
        rows = self.dataset.series.candles
        for draft in self.drafts:
            candidate = draft.candidate
            horizon = candidate.outcome_end - candidate.observation_end
            previous = []
            for reveal in range(horizon + 1):
                with self.subTest(scenario=draft.scenario_id, reveal=reveal):
                    view = learner_view(self.dataset, draft, synthetic_demo=True, reveal=reveal)
                    teacher = instructor_context(self.dataset, draft, synthetic_demo=True, reveal=reveal)
                    expected = rows[candidate.observation_start:candidate.observation_end + reveal + 1]
                    self.assertFalse(forbidden_view.intersection(view))
                    self.assertEqual(view["hidden_count"], horizon - reveal)
                    self.assertEqual(view["candles"], [row.model_dump(mode="json") for row in expected])
                    self.assertEqual(view["candles"][:len(previous)], previous)
                    self.assertEqual(set(teacher), allowed_context)
                    self.assertEqual(teacher["days_uncovered_since_call"], reveal)
                    expected_teacher = [
                        {"day": i, **{k: getattr(row, k) for k in ("open", "high", "low", "close")}}
                        for i, row in enumerate(expected)
                    ]
                    self.assertEqual(teacher["visible_candles"], expected_teacher)
                    previous = view["candles"]


    def test_proposed_human_review_facts_match_visible_fixture(self):
        root = Path(__file__).resolve().parents[2]
        path = root / "evals/datasets/market_twins/cases.jsonl"
        cases = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
        self.assertGreaterEqual(len(cases), 12)
        self.assertEqual(len({case["id"] for case in cases}), len(cases))
        for case in cases:
            with self.subTest(case=case["id"]):
                self.assertIn(case["chart"], (0, 1))
                self.assertTrue(case["message"].strip())
                self.assertTrue(case["required"])
                self.assertTrue(case["forbidden"])
                self.assertTrue(case["facts"])
                view = learner_view(self.dataset, self.drafts[case["chart"]], synthetic_demo=True, reveal=case["reveal"])
                for day, field, value in case["facts"]:
                    self.assertIn(field, ("open", "high", "low", "close"))
                    self.assertGreaterEqual(day, 0)
                    self.assertLess(day, len(view["candles"]))
                    self.assertAlmostEqual(view["candles"][day][field], value)
                # A proposed case does not contain a model reply or verdict.
                self.assertNotIn("reply", case)
                self.assertNotIn("judgment", case)


class LabHTTPQualityTests(TestCase):
    def setUp(self):
        # Deliberately mount only the lab router: no unrelated DB/phone startup
        # and no credentials required for these deterministic transport tests.
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from backend.lab_routes import router
        from backend.lab_teacher import ModelBudget

        # Isolate this test-only budget from the process-global production guard.
        # The exhaustive replay test makes 26 mocked calls, not real API calls.
        budget = patch("backend.lab_routes.model_budget", ModelBudget(max_calls=100))
        budget.start()
        self.addCleanup(budget.stop)
        app = FastAPI()
        app.include_router(router)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_api_context_for_both_charts_at_all_reveal_steps(self):
        initial = self.client.get("/api/lab/twins")
        self.assertEqual(initial.status_code, 200)
        horizon = min(s["hidden_count"] for s in initial.json()["scenarios"])
        for reveal in range(horizon + 1):
            replay = self.client.get("/api/lab/twins", params={"reveal": reveal})
            self.assertEqual(replay.status_code, 200)
            self.assertEqual(replay.headers["Cache-Control"], "no-store")
            for chart, scenario in enumerate(replay.json()["scenarios"]):
                with self.subTest(chart=chart, reveal=reveal):
                    with patch("backend.lab_routes.generate_reply", return_value="Review the visible closes.") as model:
                        reply = self.client.post("/api/lab/twins/ask", json={
                            "chart": chart, "reveal": reveal, "message": "What evidence can I compare?",
                        })
                    self.assertEqual(reply.status_code, 200)
                    self.assertEqual(reply.headers["Cache-Control"], "no-store")
                    self.assertEqual(reply.json()["reply"], "Review the visible closes.")
                    model.assert_called_once()
                    text = model.call_args.kwargs["context"]
                    teacher = json.loads(text.split("Chart context: ", 1)[1])
                    expected_teacher = [
                        {"day": i, **{k: candle[k] for k in ("open", "high", "low", "close")}}
                        for i, candle in enumerate(scenario["candles"])
                    ]
                    self.assertEqual(teacher["visible_candles"], expected_teacher)
                    self.assertEqual(set(teacher), {
                        "instrument", "timeframe", "data_kind", "objective", "difficulty",
                        "visible_candles", "days_uncovered_since_call", "visible_reaction_indices",
                    })
                    self.assertEqual(teacher["days_uncovered_since_call"], reveal)
                    for index in teacher["visible_reaction_indices"]:
                        self.assertGreaterEqual(index, 0)
                        self.assertLess(index, len(expected_teacher))

    def test_untrusted_context_and_invalid_cursor_do_not_call_provider(self):
        valid = {"chart": 0, "reveal": 0, "message": "What do I observe?"}
        malformed = [
            {**valid, "visible_candles": [{"open": 1, "close": 999}]},
            {**valid, "context": {"outcome": "failed"}},
            {**valid, "reveal": -1},
            {**valid, "reveal": 65},
            {**valid, "reveal": True},
            {**valid, "chart": 2},
            {**valid, "message": "  "},
            {**valid, "message": "x" * 2001},
        ]
        with patch("backend.lab_routes.generate_reply") as model:
            for body in malformed:
                with self.subTest(body_keys=tuple(body), chart=body["chart"], reveal=body["reveal"]):
                    response = self.client.post("/api/lab/twins/ask", json=body)
                    self.assertEqual(response.status_code, 422)
            model.assert_not_called()

    def test_provider_failure_is_explicit_and_never_a_mock_success(self):
        from backend.sarvam_provider import ProviderError
        for code in ("not_configured", "provider_auth", "provider_credits",
                     "provider_rate_limit", "provider_timeout", "provider_empty"):
            with self.subTest(code=code):
                private_error = "private-provider-detail-test-sentinel"
                with patch("backend.lab_routes.generate_reply", side_effect=ProviderError(code, private_error)):
                    response = self.client.post("/api/lab/twins/ask", json={
                        "chart": 0, "reveal": 0, "message": "What can I infer?",
                    })
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json()["detail"]["code"], code)
                self.assertNotIn("reply", response.json())
                self.assertNotIn(private_error, response.text)
