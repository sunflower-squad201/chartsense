"""Real Bitcoin, gold and euro history from Kraken's public OHLC endpoint. Off unless CHARTSENSE_REAL_DATA=kraken.

Public access is not a licence. Kraken's terms ask for permission for uses such as showing its data
in another app, so keep this for local use until you have that in writing. See docs/MARKET_DATA.md.
"""

import os
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Dict, Optional, Tuple

from dotenv import dotenv_values
import httpx

from .market_models import TIMEFRAME_SECONDS, CandleSeries

URL = "https://api.kraken.com/0/public/OHLC"
# Kraken has no spot gold. PAXG is a token backed by one troy ounce of gold, so it follows gold closely, not exactly.
INSTRUMENTS = {
    "BTC/USD": {"pair": "XBTUSD", "unit": "BTC"},
    "PAXG/USD": {"pair": "PAXGUSD", "unit": "PAXG"},
    "EUR/USD": {"pair": "EURUSD", "unit": "EUR"},
}
FRESH_SECONDS = 15 * 60
ENV_FILE = Path(__file__).resolve().parents[1] / ".env"

_cache: Dict[Tuple[str, str], Tuple[float, CandleSeries]] = {}
_lock = Lock()


class MarketUnavailable(Exception):
    """Kraken could not be reached or sent something unusable."""


def enabled() -> bool:
    value = os.environ.get("CHARTSENSE_REAL_DATA")
    if value is None:
        value = dotenv_values(ENV_FILE, interpolate=False).get("CHARTSENSE_REAL_DATA")
    return (value or "").strip().lower() == "kraken"


def parse(payload: object, instrument: str, timeframe: str) -> CandleSeries:
    """Kraken rows are [time, open, high, low, close, vwap, volume, count], prices as text."""
    try:
        if payload["error"]:  # type: ignore[index]
            raise MarketUnavailable("Kraken returned an error.")
        result = payload["result"]  # type: ignore[index]
        key, = (name for name in result if name != "last")
        # Rows after `last` are still forming: a candle that can change is not history yet.
        rows = [row for row in result[key] if row[0] <= result["last"]]
        return CandleSeries.model_validate({
            "metadata": {
                "instrument": instrument, "timeframe": timeframe, "currency": "USD",
                "source": "Kraken", "data_kind": "historical", "volume_unit": INSTRUMENTS[instrument]["unit"],
            },
            "candles": [
                {"timestamp": row[0], "open": float(row[1]), "high": float(row[2]), "low": float(row[3]),
                 "close": float(row[4]), "volume": float(row[6])}
                for row in rows
            ],
        })
    except (KeyError, IndexError, TypeError, ValueError) as error:
        raise MarketUnavailable("Kraken sent data in an unexpected shape.") from error


def load(instrument: str, timeframe: str, *, transport: Optional[httpx.BaseTransport] = None) -> CandleSeries:
    """Cached for 15 minutes. If Kraken then fails, the last good copy is used."""
    with _lock:
        held = _cache.get((instrument, timeframe))
        if held and monotonic() - held[0] < FRESH_SECONDS:
            return held[1]
        try:
            with httpx.Client(transport=transport, timeout=15.0, follow_redirects=False) as client:
                response = client.get(URL, params={"pair": INSTRUMENTS[instrument]["pair"], "interval": TIMEFRAME_SECONDS[timeframe] // 60})
                response.raise_for_status()
                series = parse(response.json(), instrument, timeframe)
        except (httpx.HTTPError, ValueError, MarketUnavailable) as error:
            if held:
                return held[1]
            raise MarketUnavailable("Kraken could not be reached.") from error
        _cache[(instrument, timeframe)] = (monotonic(), series)
        return series
