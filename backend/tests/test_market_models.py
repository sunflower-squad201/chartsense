import json
from unittest import TestCase

from pydantic import ValidationError

from backend.market_models import Candle, CandleSeries


START = 1_735_689_600  # 2025-01-01 00:00 UTC
SYNTHETIC_METADATA = {
    "instrument": "DEMO/USD",
    "timeframe": "15m",
    "currency": "USD",
    "source": "ChartSense synthetic test fixture",
    "data_kind": "synthetic",
    "volume_unit": "synthetic units",
}


def candle_at(timestamp=START, **overrides):
    return {
        "timestamp": timestamp,
        "open": 100,
        "high": 104,
        "low": 100,
        "close": 102,
        "volume": 6,
        **overrides,
    }


class CandleTests(TestCase):
    def test_valid_candle_preserves_numeric_values(self):
        row = candle_at()
        self.assertEqual(Candle.model_validate(row).model_dump(), row)

    def test_all_fields_are_required(self):
        for field in candle_at():
            with self.subTest(field=field):
                row = candle_at()
                del row[field]
                with self.assertRaises(ValidationError) as failure:
                    Candle.model_validate(row)
                self.assertEqual(failure.exception.errors()[0]["loc"], (field,))
                self.assertEqual(failure.exception.errors()[0]["type"], "missing")

    def test_rejects_invalid_numeric_values(self):
        for field in ("open", "high", "low", "close", "volume"):
            for value in ("101", True, float("nan"), float("inf"), float("-inf")):
                with self.subTest(field=field, value=value):
                    with self.assertRaises(ValidationError):
                        Candle.model_validate(candle_at(**{field: value}))

    def test_rejects_invalid_timestamps(self):
        for timestamp in (-1, START * 1000, str(START), float(START), True, None):
            with self.subTest(timestamp=timestamp):
                with self.assertRaises(ValidationError):
                    Candle.model_validate(candle_at(timestamp))

    def test_rejects_invalid_price_relationships(self):
        cases = (
            ({"open": 105}, "high must cover"),
            ({"close": 105}, "high must cover"),
            ({"open": 99}, "low must cover"),
            ({"close": 99}, "low must cover"),
            ({"high": 99}, "high must be greater than or equal to low"),
        )
        for overrides, message in cases:
            with self.subTest(overrides=overrides):
                with self.assertRaisesRegex(ValidationError, message):
                    Candle.model_validate(candle_at(**overrides))

    def test_distinguishes_missing_volume_from_zero_volume(self):
        self.assertIsNone(Candle.model_validate(candle_at(volume=None)).volume)
        self.assertEqual(Candle.model_validate(candle_at(volume=0)).volume, 0)
        with self.assertRaises(ValidationError):
            Candle.model_validate(candle_at(volume=-1))


class CandleSeriesTests(TestCase):
    def test_accepts_aligned_gaps_and_serializes_metadata_separately(self):
        rows = [candle_at(), candle_at(START + 900), candle_at(START + 2700, volume=None)]
        series = CandleSeries(metadata=SYNTHETIC_METADATA, candles=rows)
        self.assertEqual(json.loads(series.model_dump_json()), {
            "metadata": SYNTHETIC_METADATA,
            "candles": rows,
        })

    def test_rejects_duplicate_timestamps(self):
        with self.assertRaisesRegex(ValidationError, "repeats the previous timestamp"):
            CandleSeries(metadata=SYNTHETIC_METADATA, candles=[candle_at(), candle_at()])

    def test_rejects_out_of_order_timestamps(self):
        with self.assertRaisesRegex(ValidationError, "out of chronological order"):
            CandleSeries(metadata=SYNTHETIC_METADATA, candles=[candle_at(START + 900), candle_at()])

    def test_rejects_misaligned_timestamp(self):
        with self.assertRaisesRegex(ValidationError, "15-minute UTC boundary"):
            CandleSeries(metadata=SYNTHETIC_METADATA, candles=[candle_at(START + 60)])

    def test_rejects_unsupported_timeframe(self):
        metadata = {**SYNTHETIC_METADATA, "timeframe": "5m"}
        with self.assertRaises(ValidationError):
            CandleSeries(metadata=metadata, candles=[candle_at()])

    def test_reported_volume_requires_units(self):
        metadata = {**SYNTHETIC_METADATA, "volume_unit": None}
        with self.assertRaisesRegex(ValidationError, "no volume unit"):
            CandleSeries(metadata=metadata, candles=[candle_at(volume=0)])
        series = CandleSeries(metadata=metadata, candles=[candle_at(volume=None)])
        self.assertIsNone(series.candles[0].volume)
