import unittest

from backend.mastery import AttemptEvidence as A, estimate


class MasteryRuleTests(unittest.TestCase):
    """Contract section 7 boundaries."""

    def test_no_attempts_is_not_started(self):
        result = estimate([])
        self.assertEqual(result.status, "not_started")
        self.assertEqual(result.evidence, "No practice yet.")

    def test_any_attempt_is_practising(self):
        for assessment in (None, "partial", "unsupported"):
            with self.subTest(assessment=assessment):
                self.assertEqual(estimate([A("s1", assessment, 0)]).status, "practising")

    def test_completion_signals_without_sound_never_pass_practising(self):
        # Many attempts with no assessment (Milestone 1 clients, lesson completion) stay practising.
        attempts = [A(f"s{i}", None, 0) for i in range(10)]
        self.assertEqual(estimate(attempts).status, "practising")

    def test_one_sound_is_developing(self):
        self.assertEqual(estimate([A("s1", "sound", 3)]).status, "developing")

    def test_same_scenario_twice_is_only_developing(self):
        result = estimate([A("s1", "sound", 0), A("s1", "sound", 0)])
        self.assertEqual(result.status, "developing")
        self.assertEqual(result.sound_scenario_count, 1)

    def test_two_different_scenarios_is_demonstrated(self):
        result = estimate([A("s1", "sound", 1), A("s2", "sound", 0)])
        self.assertEqual(result.status, "demonstrated")
        self.assertEqual(result.sound_scenario_count, 2)
        self.assertEqual(result.hints_used, 1)
        self.assertEqual(result.evidence, "Estimate: 2 practice attempts, 2 different charts read soundly, 1 hint used on the charts that count.")

    def test_hint_limit_is_at_most_one(self):
        self.assertEqual(estimate([A("s1", "sound", 2), A("s2", "sound", 0)]).status, "developing")
        self.assertEqual(estimate([A("s1", "sound", 1), A("s2", "sound", 1)]).status, "demonstrated")

    def test_a_later_low_hint_read_of_the_same_chart_counts(self):
        self.assertEqual(estimate([A("s1", "sound", 4), A("s2", "sound", 0), A("s1", "sound", 0)]).status, "demonstrated")

    def test_latest_unsupported_blocks_demonstrated(self):
        result = estimate([A("s1", "sound", 0), A("s2", "sound", 0), A("s3", "unsupported", 0)])
        self.assertEqual(result.status, "developing")
        self.assertIn("latest answer was not supported by the chart", result.evidence)
        # A later partial answer is not unsupported, so the estimate recovers.
        recovered = estimate([A("s1", "sound", 0), A("s2", "sound", 0), A("s3", "unsupported", 0), A("s3", "partial", 2)])
        self.assertEqual(recovered.status, "demonstrated")

    def test_evidence_is_labelled_an_estimate(self):
        for attempts in ([A("s1", None, 0)], [A("s1", "sound", 0)], [A("s1", "sound", 0), A("s2", "sound", 1)]):
            self.assertTrue(estimate(attempts).evidence.startswith("Estimate: "))


if __name__ == "__main__":
    unittest.main()
