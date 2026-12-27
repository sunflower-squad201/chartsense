"""Deterministic, offline market discovery. No model, network or future-data inference.

Candidate outcomes and similarity features are private research records. Only
learner_context() is intended as a starting projection for a teaching service.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import tempfile
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional, Sequence

from backend.market_models import Candle, CandleSeries, MarketMetadata, TIMEFRAME_SECONDS

MAX_BYTES = 16 * 1024 * 1024
MAX_ROWS = 25_000
HEADER = ("timestamp", "open", "high", "low", "close", "volume")
VERSION = "scout-v1"


@dataclass(frozen=True)
class Dataset:
    series: CandleSeries
    sha256: str
    permission_ref: Optional[str]


@dataclass(frozen=True)
class ScoutConfig:
    lookback: int = 40
    atr_period: int = 14
    pivot_radius: int = 2
    min_touches: int = 2
    min_spacing: int = 3
    zone_width_atr: float = 0.5
    breakout_margin_atr: float = 0.15
    horizon: int = 12
    max_candidates: int = 200
    twin_max_distance: float = 0.45
    max_pairs: int = 20

    def __post_init__(self) -> None:
        limits = {
            "lookback": (8, 128), "atr_period": (2, 128), "pivot_radius": (1, 8),
            "min_touches": (2, 8), "min_spacing": (2, 64), "horizon": (1, 64),
            "max_candidates": (1, 256), "max_pairs": (1, 128),
        }
        for name, (lo, hi) in limits.items():
            value = getattr(self, name)
            if type(value) is not int or not lo <= value <= hi:
                raise ValueError(f"{name} must be an integer in [{lo}, {hi}]")
        if self.atr_period > self.lookback or self.lookback < (
            2 * self.pivot_radius + 1 + (self.min_touches - 1) * self.min_spacing
        ):
            raise ValueError("lookback cannot contain the requested ATR/pivots")
        for name, lo, hi in (
            ("zone_width_atr", 0.01, 3), ("breakout_margin_atr", 0.01, 3),
            ("twin_max_distance", 0, 5),
        ):
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not lo <= value <= hi:
                raise ValueError(f"{name} must be a finite number in [{lo}, {hi}]")


@dataclass(frozen=True)
class Candidate:
    id: str
    observation_start: int
    observation_end: int
    outcome_end: int
    reaction_indices: tuple[int, ...]
    zone_low: float
    zone_high: float
    atr: float
    outcome: Literal["failed", "sustained", "inconclusive"]
    outcome_first_index: Optional[int]
    dataset_sha256: str
    features: tuple[float, ...]


@dataclass(frozen=True)
class Twin:
    left_id: str
    right_id: str
    distance: float


def _timestamp(raw: str) -> int:
    if raw.isascii() and raw.isdigit():
        return int(raw)
    t = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if t.tzinfo is None or t.utcoffset() is None or t.microsecond:
        raise ValueError("timestamp must be whole Unix seconds or timezone-aware whole-second ISO 8601")
    return int(t.timestamp())


def load_csv(
    path: Path,
    *,
    instrument: str,
    timeframe: str,
    source: str,
    data_kind: Literal["historical", "synthetic"],
    permission_ref: Optional[str] = None,
) -> Dataset:
    """An operator supplies provenance and, for history, a permission reference.

    The reference records an attestation; software cannot independently verify
    a license or the historical authenticity of an arbitrary CSV.
    """
    if timeframe not in TIMEFRAME_SECONDS:
        raise ValueError("unsupported timeframe")
    if data_kind not in ("historical", "synthetic"):
        raise ValueError("data_kind must be historical or synthetic")
    if not source.strip() or not instrument.strip():
        raise ValueError("instrument and source are required")
    if data_kind == "historical" and not (permission_ref and permission_ref.strip()):
        raise ValueError("historical CSV requires a permission reference")
    with Path(path).open("rb") as handle:
        contents = handle.read(MAX_BYTES + 1)
    if len(contents) > MAX_BYTES:
        raise ValueError("CSV exceeds size limit")
    reader = csv.reader(io.StringIO(contents.decode("utf-8-sig"), newline=""), strict=True)
    if tuple(next(reader, ())) != HEADER:
        raise ValueError("CSV header must be timestamp,open,high,low,close,volume")
    candles = []
    step = TIMEFRAME_SECONDS[timeframe]
    for line, row in enumerate(reader, 2):
        if len(candles) >= MAX_ROWS:
            raise ValueError("CSV exceeds row limit")
        try:
            if len(row) != len(HEADER):
                raise ValueError("wrong number of fields")
            stamp = _timestamp(row[0].strip())
            o, h, l, c, v = (float(x) for x in row[1:])
            if min(o, h, l, c) <= 0:
                raise ValueError("prices must be positive")
            candle = Candle(timestamp=stamp, open=o, high=h, low=l, close=c, volume=v)
            if stamp % step:
                raise ValueError("timestamp is off its timeframe grid")
            if candles and stamp != candles[-1].timestamp + step:
                raise ValueError("timestamps must be ordered, unique and contiguous")
            candles.append(candle)
        except (ValueError, OverflowError) as exc:
            raise ValueError(f"CSV row {line}: {exc}") from exc
    if not candles:
        raise ValueError("CSV contains no candles")
    metadata = MarketMetadata(
        instrument=instrument.strip(), timeframe=timeframe, source=source.strip(),
        data_kind=data_kind, volume_unit="declared CSV units (unspecified)",
    )
    return Dataset(
        CandleSeries(metadata=metadata, candles=tuple(candles)),
        hashlib.sha256(contents).hexdigest(),
        permission_ref.strip() if permission_ref else None,
    )


def _atr(candles: Sequence[Candle], start: int, i: int, period: int) -> float:
    trs = []
    for j in range(i - period, i):
        c = candles[j]
        prev = candles[j - 1].close if j > start else c.open
        trs.append(max(c.high - c.low, abs(c.high - prev), abs(c.low - prev)))
    return sum(trs) / period


def _pivot_highs(candles: Sequence[Candle], start: int, end: int, radius: int) -> list[int]:
    # end is exclusive; both neighbours of each pivot MUST have closed before breakout.
    return [
        j for j in range(start + radius, end - radius)
        if candles[j].high == max(c.high for c in candles[j - radius:j + radius + 1])
        and all(candles[j].high > candles[k].high for k in range(j - radius, j))
    ]


def _resistance(candles: Sequence[Candle], start: int, i: int, atr: float, cfg: ScoutConfig):
    w = cfg.zone_width_atr * atr
    margin = cfg.breakout_margin_atr * atr
    pivots = _pivot_highs(candles, start, i, cfg.pivot_radius)
    best = None
    for anchor in pivots:
        level = candles[anchor].high
        zone_low, zone_high = level - w, level + w
        if candles[i - 1].close > zone_high or candles[i].close <= zone_high + margin:
            continue
        touches: list[int] = []
        for p in pivots:
            if abs(candles[p].high - level) <= w and (not touches or p - touches[-1] >= cfg.min_spacing):
                touches.append(p)
        if len(touches) < cfg.min_touches:
            continue
        # No already-confirmed close breakout above the candidate zone since first reaction.
        if any(c.close > zone_high + margin for c in candles[touches[0]:i]):
            continue
        # Most recent, closest crossed resistance; then support by reaction count.
        rank = (zone_high, len(touches), touches[-1], -anchor)
        if best is None or rank > best[0]:
            best = (rank, zone_low, zone_high, tuple(touches))
    return None if best is None else best[1:]


def _features(candles: Sequence[Candle], start: int, i: int, atr: float) -> tuple[float, ...]:
    """Visible initial OHLC geometry anchored to the first open, scaled by prior ATR."""
    anchor = candles[start].open
    return tuple(
        (v - anchor) / atr
        for c in candles[start:i + 1]
        for v in (c.open, c.high, c.low, c.close)
    )


def _candidate_id(dataset: Dataset, start: int, i: int, cfg: ScoutConfig) -> str:
    # Only visible values participate: changing unseen candles cannot change this ID.
    identity = {
        "v": VERSION, "instrument": dataset.series.metadata.instrument,
        "timeframe": dataset.series.metadata.timeframe, "config": asdict(cfg),
        "visible": [c.model_dump() for c in dataset.series.candles[start:i + 1]],
    }
    payload = json.dumps(identity, sort_keys=True, separators=(",", ":"))
    return "scout-" + hashlib.sha256(payload.encode()).hexdigest()[:24]


def discover(dataset: Dataset, config: ScoutConfig = ScoutConfig()) -> tuple[Candidate, ...]:
    """Find deterministic repeated resistance breakouts, then classify a fixed replay horizon.

    Candidate existence and features are based only on the observation window.
    The trailing horizon is used solely for the offline outcome label.
    """
    candles = dataset.series.candles
    found = []
    for i in range(config.lookback, len(candles) - config.horizon):
        start = i - config.lookback
        atr = _atr(candles, start, i, config.atr_period)
        if not math.isfinite(atr) or atr <= 0 or candles[i].close <= candles[i - 1].close:
            continue
        resistance = _resistance(candles, start, i, atr, config)
        if resistance is None:
            continue
        low, high, touches = resistance
        end = i + config.horizon
        future = candles[i + 1:end + 1]
        failed_index = next((j for j in range(i + 1, end + 1) if candles[j].close <= low), None)
        if failed_index is not None:
            outcome, first_index = "failed", failed_index
        elif all(c.close > high for c in future):
            outcome, first_index = "sustained", end
        else:
            outcome, first_index = "inconclusive", None
        features = _features(candles, start, i, atr)
        if not all(math.isfinite(v) for v in features):
            continue
        found.append(Candidate(
            _candidate_id(dataset, start, i, config), start, i, end, touches,
            low, high, atr, outcome, first_index, dataset.sha256, features,
        ))
        if len(found) >= config.max_candidates:
            break
    return tuple(found)


def market_twins(candidates: Sequence[Candidate], config: ScoutConfig = ScoutConfig()) -> tuple[Twin, ...]:
    """Pairs from independent non-overlapping source windows with opposite observed endings.

    Distance is RMS difference of normalized visible OHLC vectors (lower = closer).
    Same dataset and feature length required. No answer information in distance.
    """
    eligible = list(candidates[:config.max_candidates])
    pairs = []
    for i, a in enumerate(eligible):
        for b in eligible[i + 1:]:
            if a.dataset_sha256 != b.dataset_sha256 or {a.outcome, b.outcome} != {"failed", "sustained"}:
                continue
            left, right = sorted((a, b), key=lambda c: c.observation_start)
            if left.outcome_end >= right.observation_start or len(left.features) != len(right.features) or not left.features:
                continue
            distance = math.dist(left.features, right.features) / math.sqrt(len(left.features))
            if math.isfinite(distance) and distance <= config.twin_max_distance:
                pairs.append(Twin(left.id, right.id, distance))
    return tuple(sorted(pairs, key=lambda p: (p.distance, p.left_id, p.right_id))[:config.max_pairs])


def learner_context(dataset: Dataset, candidate: Candidate) -> dict:
    """Initial chart context, without future candles, private labels or hints to the answer.

    Only call with candidates generated from this dataset; no arbitrary browser cursor.
    """
    if candidate.dataset_sha256 != dataset.sha256:
        raise ValueError("candidate dataset does not match")
    if not 0 <= candidate.observation_start <= candidate.observation_end < candidate.outcome_end < len(dataset.series.candles):
        raise ValueError("candidate boundaries are invalid")
    # Absolute timestamps omitted from the instructor context; known market events
    # can otherwise disclose outcomes even without the actual future candles.
    candles = dataset.series.candles[candidate.observation_start:candidate.observation_end + 1]
    return {
        "scenario_id": candidate.id,
        "instrument": dataset.series.metadata.instrument,
        "timeframe": dataset.series.metadata.timeframe,
        "data_kind": dataset.series.metadata.data_kind,
        "candles": [
            {"index": i, **c.model_dump(exclude={"timestamp"})}
            for i, c in enumerate(candles)
        ],
    }


def private_report(dataset: Dataset, config: ScoutConfig = ScoutConfig()) -> dict:
    candidates = discover(dataset, config)
    return {
        "visibility": "private-research-only",
        "algorithm": VERSION,
        "dataset": {
            **dataset.series.metadata.model_dump(),
            "sha256": dataset.sha256, "permission_ref": dataset.permission_ref,
            "row_count": len(dataset.series.candles),
        },
        "config": asdict(config),
        "candidate_limit_reached": len(candidates) == config.max_candidates,
        "candidates": [asdict(c) for c in candidates],
        "twins": [asdict(t) for t in market_twins(candidates, config)],
    }


def write_synthetic_demo(path: Path) -> None:
    """Two independently generated synthetic market episodes, different price scales.

    Repeated pivots and breakout are identical in normalized geometry; the next
    episode's data is generated independently rather than rewriting one ending.
    No row represents an actual date/instrument's traded price.
    """
    step = 900
    stamp = 1_735_689_600
    rows = []
    for base, unit, failed in [(100.0, 1.0, True), (230.0, 2.0, False)]:
        # 40 observations; local highs at four regularly spaced pivots.
        pattern = [1, 2, 4, 6, 4, 2, 1, 2, 3, 2]
        closes = [pattern[k % len(pattern)] for k in range(40)]
        closes.append(8.5)
        closes.extend(([6, 4, 2, 2, 3, 2, 1, 2, 3, 3, 2, 2] if failed else
                       [9, 10, 9, 11, 10, 10, 11, 12, 11, 13, 12, 12]))
        for k, c in enumerate(closes):
            o = c - 0.35
            rows.append((stamp, base + unit * o, base + unit * (c + 0.5),
                         base + unit * (o - 0.5), base + unit * c, 100 + k))
            stamp += step
    with Path(path).open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(HEADER)
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sources = parser.add_mutually_exclusive_group(required=True)
    sources.add_argument("--csv", type=Path)
    sources.add_argument("--demo", action="store_true")
    parser.add_argument("--output", type=Path, required=True, help="Private local JSON report (not a public asset)")
    parser.add_argument("--instrument")
    parser.add_argument("--timeframe", choices=TIMEFRAME_SECONDS, default="15m")
    parser.add_argument("--source")
    parser.add_argument("--data-kind", choices=["synthetic", "historical"])
    parser.add_argument("--permission-ref")
    args = parser.parse_args()
    try:
        if args.demo:
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "scout-demo.csv"
                write_synthetic_demo(path)
                dataset = load_csv(path, instrument="DEMO/USD", timeframe="15m",
                                   source="ChartSense generated synthetic twin fixture", data_kind="synthetic")
        else:
            if not (args.instrument and args.source and args.data_kind):
                raise ValueError("--csv requires --instrument, --source and --data-kind")
            if args.csv.resolve() == args.output.resolve():
                raise ValueError("output must not overwrite the input CSV")
            dataset = load_csv(args.csv, instrument=args.instrument, timeframe=args.timeframe,
                               source=args.source, data_kind=args.data_kind, permission_ref=args.permission_ref)
        report = private_report(dataset)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        # Exclusive create prevents overwriting an existing report or accidental data file.
        with args.output.open("x", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2, allow_nan=False)
            handle.write("\n")
    except (ValueError, OSError, csv.Error) as exc:
        parser.error(str(exc))
    print(f"{dataset.series.metadata.data_kind}: {len(report['candidates'])} candidates, "
          f"{len(report['twins'])} twin pairs; saved private report to {args.output}")


if __name__ == "__main__":
    main()
