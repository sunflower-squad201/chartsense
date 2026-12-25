"""Rebuild synthetic_15m.json: the original day (v1) plus 59 earlier synthetic days.

The original 96 candles are kept exactly, so the default chart is unchanged; history is
prepended and shifted so it ends where the original day opens. Deterministic: run it again
and the file comes out the same.

    .venv/bin/python -m backend.fixtures.generate_synthetic
"""

import json
import math
import random
from pathlib import Path

FIXTURE = Path(__file__).with_name("synthetic_15m.json")
STEP = 15 * 60
EXTRA_DAYS = 59
SOURCE = "ChartSense synthetic fixture v2"


def _history(count: int, seed: int = 20250101):
    rng = random.Random(seed)
    price, drift, rows = 100.0, 0.0, []
    for i in range(count):
        if i % 96 == 0:  # a new regime most days: trend up, down or sideways
            drift = rng.choice((-1, 0, 0, 1)) * rng.uniform(0.004, 0.012)
        vol = 0.11 * (1.6 if (i % 96) in range(36, 52) else 1.0)  # busier mid-session
        pull = (100.0 - price) * 0.0015  # stays in a readable range
        open_ = price
        close = max(1.0, open_ + drift + pull + rng.gauss(0, vol))
        high = max(open_, close) + abs(rng.gauss(0, vol * 0.6))
        low = min(open_, close) - abs(rng.gauss(0, vol * 0.6))
        rows.append([open_, high, low, close])
        price = close
    return rows


def build():
    data = json.loads(FIXTURE.read_text())
    original = [c for c in data["candles"] if c["timestamp"] >= 1735689600][:96]
    first = original[0]
    count = EXTRA_DAYS * 96
    rows = _history(count)
    shift = first["open"] - rows[-1][3]
    start = first["timestamp"] - count * STEP
    history = [
        {"timestamp": start + i * STEP, "open": round(o + shift, 2), "close": round(c + shift, 2),
         "high": round(h + shift, 2), "low": round(lo + shift, 2), "volume": None}
        for i, (o, h, lo, c) in enumerate(rows)
    ]
    # Rounding must not break OHLC: widen high/low to cover open and close.
    for row in history:
        row["high"] = max(row["high"], row["open"], row["close"])
        row["low"] = min(row["low"], row["open"], row["close"])
    data["metadata"]["source"] = SOURCE
    data["candles"] = history + original
    lines = ",\n".join("    " + json.dumps(c, separators=(", ", ": ")) for c in data["candles"])
    FIXTURE.write_text('{\n  "metadata": ' + json.dumps(data["metadata"], separators=(", ", ": ")) + ',\n  "candles": [\n' + lines + "\n  ]\n}\n")
    return len(data["candles"])


if __name__ == "__main__":
    print(build(), "candles")
