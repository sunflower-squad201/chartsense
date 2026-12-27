from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from backend.lab_teacher import BudgetExceeded, ModelBudget, decide_event, teacher_context
from backend.market_scout import discover, load_csv, market_twins, write_synthetic_demo
from backend.scenario_architect import draft_scenario


class TestTeacherPolicy(TestCase):
    @classmethod
    def setUpClass(cls):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "synthetic.csv"
            write_synthetic_demo(path)
            cls.dataset = load_csv(path, instrument="DEMO/USD", timeframe="15m", source="test fixture", data_kind="synthetic")
        candidates = discover(cls.dataset)
        twins = market_twins(candidates)
        by_id = {c.id: c for c in candidates}
        cls.drafts = [draft_scenario(cls.dataset, by_id[i]) for i in (twins[0].left_id, twins[0].right_id)]

    def test_teacher_context_only_contains_already_visible_local_references(self):
        for draft in self.drafts:
            for reveal in (0, 1, 12):
                with self.subTest(draft=draft.scenario_id, reveal=reveal):
                    context = teacher_context(self.dataset, draft, reveal)
                    visible = context["visible_candles"]
                    first = draft.candidate.observation_start
                    end = draft.candidate.observation_end + reveal
                    self.assertEqual(len(visible), end - first + 1)
                    self.assertEqual([row["day"] for row in visible], list(range(len(visible))))
                    self.assertEqual(context["visible_reaction_indices"], [i - first for i in draft.evidence_indices])
                    self.assertTrue(all(0 <= i < len(visible) for i in context["visible_reaction_indices"]))
                    for i, row in enumerate(visible, first):
                        self.assertEqual(set(row), {"day", "open", "high", "low", "close"})
                        self.assertEqual(row["close"], self.dataset.series.candles[i].close)
                    self.assertNotIn("outcome", context)
                    self.assertNotIn("rubric", context)
                    self.assertNotIn("timestamp", context)
                    self.assertNotIn("dataset_sha256", context)

    def test_teacher_remains_silent_on_replay_and_hints_only_when_requested(self):
        context = teacher_context(self.dataset, self.drafts[0], 0)
        decision = decide_event("replay", context)
        self.assertEqual((decision.action, decision.message), ("silence", None))
        hint = decide_event("request_hint", context)
        self.assertEqual(hint.action, "hint")
        refs = ", ".join(str(i + 1) for i in context["visible_reaction_indices"][:3])
        self.assertIn(refs, hint.message)
        self.assertEqual(decide_event("reflection", context).action, "reflect")
        self.assertEqual(decide_event("observe", context).action, "ask")

    def test_outside_replay_window_refused(self):
        with self.assertRaises(ValueError):
            teacher_context(self.dataset, self.drafts[0], 13)


class TestModelBudget(TestCase):
    def test_sliding_window_releases_budget(self):
        now = [0.0]
        budget = ModelBudget(max_calls=2, window_seconds=10, clock=lambda: now[0])
        with budget.admit():
            pass
        now[0] = 3
        with budget.admit():
            pass
        with self.assertRaises(BudgetExceeded) as rejected:
            with budget.admit():
                self.fail("admitted over budget")
        self.assertEqual(rejected.exception.retry_after, 7)
        now[0] = 10
        with budget.admit():
            pass

    def test_in_flight_guard_and_exception_release(self):
        budget = ModelBudget(max_calls=10, max_in_flight=1)
        with self.assertRaises(RuntimeError):
            with budget.admit():
                with self.assertRaises(BudgetExceeded):
                    with budget.admit():
                        self.fail("admitted a simultaneous call")
                raise RuntimeError("provider failed")
        with budget.admit():
            pass

    def test_failed_attempt_counts_toward_budget(self):
        budget = ModelBudget(max_calls=1)
        with self.assertRaises(ValueError):
            with budget.admit():
                raise ValueError("provider failed")
        with self.assertRaises(BudgetExceeded):
            with budget.admit():
                self.fail("a failed provider attempt must count toward the budget")
