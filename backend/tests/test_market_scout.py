"""Offline Scout acceptance tests; no network, no market claim, no model calls."""
import csv
import hashlib
import json
import tempfile
from dataclasses import replace
from pathlib import Path
from unittest import TestCase

from backend.market_scout import (
    Candidate, ScoutConfig, discover, learner_context, load_csv,
    market_twins, private_report, write_synthetic_demo,
)


class ScoutTests(TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "demo.csv"
        write_synthetic_demo(self.path)

    def load(self, **overrides):
        return load_csv(self.path, **{
            "instrument": "DEMO/USD", "timeframe": "15m",
            "source": "Generated test fixture", "data_kind": "synthetic", **overrides,
        })

    def mutate(self, transform):
        with self.path.open(newline="") as handle:
            rows = list(csv.reader(handle))
        transform(rows)
        with self.path.open("w", newline="") as handle:
            csv.writer(handle).writerows(rows)

    def test_synthetic_twins_are_discovered_with_opposite_outcomes(self):
        dataset = self.load()
        candidates = discover(dataset)
        self.assertEqual(len(candidates), 2)
        a, b = candidates
        self.assertEqual((a.outcome, b.outcome), ("failed", "sustained"))
        self.assertLess(a.outcome_end, b.observation_start)
        self.assertEqual(a.observation_end - a.observation_start, 40)
        candles = dataset.series.candles
        for candidate in candidates:
            self.assertGreaterEqual(len(candidate.reaction_indices), 2)
            self.assertGreater(candles[candidate.observation_end].close, candidate.zone_high)
            for j in candidate.reaction_indices:
                self.assertLess(j, candidate.observation_end)
                self.assertGreaterEqual(candles[j].high, candidate.zone_low)
                self.assertLessEqual(candles[j].high, candidate.zone_high)
        self.assertLessEqual(candles[a.outcome_first_index].close, a.zone_low)
        self.assertTrue(all(c.close > b.zone_high for c in candles[b.observation_end + 1:b.outcome_end + 1]))
        twins = market_twins(candidates)
        self.assertEqual(len(twins), 1)
        self.assertEqual((twins[0].left_id, twins[0].right_id), (a.id, b.id))
        self.assertLess(twins[0].distance, 1e-9)

    def test_future_mutation_cannot_change_initial_context_or_geometry(self):
        original = self.load()
        a = discover(original)[0]
        projection = learner_context(original, a)
        def change_ending(rows):
            for j in range(a.observation_end + 1, a.outcome_end + 1):
                rows[j + 1][1:5] = ["110", "112", "109", "111"]
        self.mutate(change_ending)
        changed = self.load()
        b = discover(changed)[0]
        self.assertEqual(b.outcome, "sustained")
        self.assertNotEqual(changed.sha256, original.sha256)
        self.assertEqual(a.id, b.id)
        self.assertEqual(a.features, b.features)
        self.assertEqual(a.reaction_indices, b.reaction_indices)
        self.assertEqual(learner_context(changed, b), projection)
        self.assertEqual(set(projection), {"scenario_id", "instrument", "timeframe", "data_kind", "candles"})
        self.assertEqual(len(projection["candles"]), 41)
        self.assertEqual(projection["candles"][-1]["close"], original.series.candles[a.observation_end].close)
        self.assertTrue(all(set(c) == {"index", "open", "high", "low", "close", "volume"} for c in projection["candles"]))
        with self.assertRaisesRegex(ValueError, "dataset does not match"):
            learner_context(changed, a)

    def test_no_overlap_different_dataset_or_same_outcome_can_be_a_twin(self):
        a, b = discover(self.load())
        self.assertFalse(market_twins((a, replace(b, observation_start=a.outcome_end))))
        self.assertFalse(market_twins((a, replace(b, dataset_sha256="different"))))
        self.assertFalse(market_twins((a, replace(b, outcome="failed"))))
        self.assertFalse(market_twins((a, replace(b, features=tuple(x + 1 for x in b.features)))))
        self.assertFalse(market_twins((a, replace(b, features=()))))

    def test_stable_provenance_and_report_roundtrip(self):
        dataset = self.load()
        self.assertEqual(dataset.sha256, hashlib.sha256(self.path.read_bytes()).hexdigest())
        report = private_report(dataset)
        self.assertEqual(report, private_report(self.load()))
        self.assertEqual(report["dataset"]["data_kind"], "synthetic")
        self.assertEqual(report["visibility"], "private-research-only")
        self.assertFalse(report["candidate_limit_reached"])
        self.assertEqual(json.loads(json.dumps(report, allow_nan=False))["dataset"]["sha256"], dataset.sha256)

    def test_permission_attestation_is_required_for_historical_data(self):
        for ref in (None, "", " "):
            with self.subTest(ref=ref), self.assertRaisesRegex(ValueError, "permission reference"):
                self.load(data_kind="historical", permission_ref=ref)
        historical = self.load(data_kind="historical", permission_ref="operator-attested-test")
        self.assertEqual(historical.permission_ref, "operator-attested-test")
        # An attestation is metadata; it is not proof that data is genuine.
        self.assertEqual(historical.series.metadata.data_kind, "historical")

    def test_strict_csv_validation(self):
        operations = [
            lambda r: r[0].__setitem__(0, "time"),
            lambda r: r[1].__setitem__(1, "nan"),
            lambda r: r[1].__setitem__(2, "inf"),
            lambda r: r[1].__setitem__(2, "0.5"),
            lambda r: r[1].__setitem__(3, "0"),
            lambda r: r[1].__setitem__(5, "-1"),
            lambda r: r[1].__setitem__(0, "2025-01-01T00:00:00"),
            lambda r: r[2].__setitem__(0, r[1][0]),
            lambda r: r[2].__setitem__(0, str(int(r[2][0]) + 1)),
            lambda r: r[2].append("extra"),
            lambda r: r.pop(2),
        ]
        for operation in operations:
            with self.subTest(operation=operation):
                write_synthetic_demo(self.path)
                self.mutate(operation)
                with self.assertRaises(ValueError):
                    self.load()

    def test_accepts_timezone_aware_iso_8601(self):
        self.mutate(lambda r: r[1].__setitem__(0, "2025-01-01T05:30:00+05:30"))
        self.assertEqual(self.load().series.candles[0].timestamp, 1_735_689_600)

    def test_bounds_and_incomplete_horizon(self):
        with self.assertRaises(ValueError):
            ScoutConfig(max_candidates=300)
        with self.assertRaises(ValueError):
            ScoutConfig(atr_period=80)
        report = private_report(self.load(), ScoutConfig(max_candidates=1))
        self.assertTrue(report["candidate_limit_reached"])
        self.assertEqual(len(report["candidates"]), 1)
        self.assertFalse(report["twins"])
        self.mutate(lambda r: r.__delitem__(slice(45, None)))
        self.assertFalse(discover(self.load()))
