from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from backend.market_scout import discover, load_csv, write_synthetic_demo
from backend.scenario_architect import (
    approve_scenario, draft_scenario, instructor_context, learner_view,
    review_packet, validate_scenario,
)


class ScenarioArchitectTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "synthetic.csv"
        write_synthetic_demo(self.path)
        self.dataset = load_csv(self.path, instrument="DEMO/USD", timeframe="15m", source="synthetic fixture", data_kind="synthetic")
        candidates = discover(self.dataset)
        self.assertGreaterEqual(len(candidates), 2)
        self.candidate = candidates[0]

    def test_synthetic_demo_separates_review_and_visible_data(self):
        dataset, candidate = self.dataset, self.candidate
        draft = draft_scenario(dataset, candidate)
        validate_scenario(dataset, draft)
        private = review_packet(dataset, draft)
        self.assertEqual(private["candidate"]["outcome"], candidate.outcome)
        self.assertTrue(private["plan"]["rubric"])
        self.assertTrue(private["plan"]["alternative_interpretations"])
        self.assertEqual(private["dataset_sha256"], dataset.sha256)
        with self.assertRaises(PermissionError):
            learner_view(dataset, draft)
        view = learner_view(dataset, draft, synthetic_demo=True)
        self.assertEqual(view["review_status"], "synthetic_demo_review_pending")
        self.assertEqual(view["generation_mode"], "deterministic_template")
        self.assertEqual(len(view["candles"]), candidate.observation_end - candidate.observation_start + 1)
        self.assertEqual(view["candles"][-1], dataset.series.candles[candidate.observation_end].model_dump(mode="json"))
        self.assertEqual(set(view), {"scenario_id", "data_kind", "instrument", "timeframe", "source", "objective", "difficulty", "tasks", "hints", "candles", "hidden_count", "review_status", "generation_mode"})
        after = learner_view(dataset, draft, synthetic_demo=True, reveal=1)
        self.assertEqual(after["candles"][:-1], view["candles"])
        self.assertEqual(after["hidden_count"], view["hidden_count"] - 1)
        for bad in (-1, True, 999):
            with self.assertRaises(ValueError):
                learner_view(dataset, draft, synthetic_demo=True, reveal=bad)
        context = instructor_context(dataset, draft, synthetic_demo=True)
        self.assertEqual(set(context), {"instrument", "timeframe", "data_kind", "objective", "difficulty", "visible_candles", "days_uncovered_since_call"})
        self.assertEqual(set(context["visible_candles"][0]), {"day", "open", "high", "low", "close"})

    def test_model_selects_plan_from_observations_only(self):
        dataset, candidate = self.dataset, self.candidate
        def fake_model(payload):
            self.assertEqual(set(payload), {"task", "permitted_plans", "candles", "reaction_indices"})
            self.assertEqual(payload["candles"][-1]["index"], candidate.observation_end)
            self.assertNotIn("timestamp", payload["candles"][0])
            return {"plan_id": "retest_and_uncertainty", "evidence_indices": list(candidate.reaction_indices[:2])}
        draft = draft_scenario(dataset, candidate, fake_model)
        self.assertEqual(draft.generation_mode, "model_selected_plan")
        self.assertEqual(learner_view(dataset, draft, synthetic_demo=True)["difficulty"], "intermediate")
        self.assertEqual(draft, draft_scenario(dataset, candidate, fake_model))

    def test_rejects_malformed_or_untrusted_model_output(self):
        dataset, candidate = self.dataset, self.candidate
        good = list(candidate.reaction_indices[:2])
        for kind in ("future", "unrelated", "unknown_plan", "extra_prose", "wrong_type", "duplicate"):
            with self.subTest(kind=kind):
                response = {"plan_id": "evidence_before_conclusion", "evidence_indices": good}
                if kind == "future":
                    response["evidence_indices"] = [good[0], candidate.observation_end + 1]
                elif kind == "unrelated":
                    response["evidence_indices"] = [candidate.observation_start, candidate.observation_end]
                elif kind == "unknown_plan":
                    response["plan_id"] = "predict the future"
                elif kind == "extra_prose":
                    response["answer"] = "Price will fall next."
                elif kind == "wrong_type":
                    response["evidence_indices"] = [str(x) for x in good]
                elif kind == "duplicate":
                    response["evidence_indices"] = [good[0], good[0]]
                with self.assertRaises(ValueError):
                    draft_scenario(dataset, candidate, lambda _: response)

    def test_historical_requires_explicit_review_even_in_demo_mode(self):
        # Synthetic file marked historical solely to exercise the policy gate;
        # not a claim of historical authenticity or permission.
        dataset = load_csv(self.path, instrument="TEST", timeframe="15m", source="policy fixture", data_kind="historical", permission_ref="test-only")
        draft = draft_scenario(dataset, discover(dataset)[0])
        with self.assertRaises(PermissionError):
            learner_view(dataset, draft, synthetic_demo=True)
        with self.assertRaises(ValueError):
            approve_scenario(dataset, draft, reviewer="", review_note="test")
        approval = approve_scenario(dataset, draft, reviewer="test reviewer", review_note="policy fixture reviewed in test")
        self.assertEqual(learner_view(dataset, draft, approval=approval)["review_status"], "expert_reviewed")
        with self.assertRaises(ValueError):
            learner_view(dataset, draft, approval=replace(approval, content_sha256="bad"))

    def test_invalid_candidate_and_tamper(self):
        dataset, candidate = self.dataset, self.candidate
        draft = draft_scenario(dataset, candidate)
        for bad in (replace(candidate, dataset_sha256="other"),
                    replace(candidate, outcome_end=len(dataset.series.candles)),
                    replace(candidate, outcome="inconclusive", outcome_first_index=None),
                    replace(candidate, reaction_indices=(candidate.observation_start, candidate.observation_end + 1))):
            with self.assertRaises(ValueError):
                draft_scenario(dataset, bad)
        with self.assertRaises(ValueError):
            validate_scenario(dataset, replace(draft, scenario_id="tampered"))

    def test_hidden_outcome_change_does_not_change_initial_projection(self):
        dataset, candidate = self.dataset, self.candidate
        # Deliberately perturb only hidden synthetic candles for leakage testing.
        # This is not a published alternative ending or historical data.
        rows = list(dataset.series.candles)
        for i in range(candidate.observation_end + 1, candidate.outcome_end + 1):
            value = candidate.zone_high + 4
            rows[i] = rows[i].model_copy(update={"open": value, "high": value + 1, "low": value - 1, "close": value})
        modified = replace(dataset, series=dataset.series.model_copy(update={"candles": tuple(rows)}), sha256="test-altered-hash")
        modified_candidate = next(c for c in discover(modified) if c.id == candidate.id)
        self.assertNotEqual(candidate.outcome, modified_candidate.outcome)
        original = draft_scenario(dataset, candidate)
        altered = draft_scenario(modified, modified_candidate)
        self.assertEqual(original.scenario_id, altered.scenario_id)
        self.assertEqual(learner_view(dataset, original, synthetic_demo=True), learner_view(modified, altered, synthetic_demo=True))
        self.assertEqual(instructor_context(dataset, original, synthetic_demo=True), instructor_context(modified, altered, synthetic_demo=True))
