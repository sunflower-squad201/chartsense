"""Inspect one public Kraken BTC/USD OHLC response without persisting data."""

from datetime import datetime, timezone
import json
import sys

import httpx

URL = "https://api.kraken.com/0/public/OHLC"
PARAMS = {"pair": "XBTUSD", "interval": 15}


def main() -> int:
    try:
        response = httpx.get(URL, params=PARAMS, timeout=15, follow_redirects=False)
        print("Request:", response.request.url)
        print("HTTP:", response.status_code)
        response.raise_for_status()
        payload = response.json()
    except httpx.HTTPStatusError as error:
        print(f"Kraken returned HTTP {error.response.status_code}.", file=sys.stderr)
        return 1
    except httpx.RequestError as error:
        print(f"Could not reach Kraken ({type(error).__name__}).", file=sys.stderr)
        return 1
    except ValueError:
        print("Kraken did not return readable JSON.", file=sys.stderr)
        return 1

    try:
        errors = payload["error"]
        print("Provider errors:", json.dumps(errors))
        if errors:
            return 1

        result = payload["result"]
        pair_key, = (key for key in result if key != "last")
        rows = result[pair_key]
        closed_row, current_row = rows[-2:]
        closed_utc = datetime.fromtimestamp(closed_row[0], tz=timezone.utc)
        current_utc = datetime.fromtimestamp(current_row[0], tz=timezone.utc)
        cursor = result["last"]
    except (AttributeError, KeyError, IndexError, TypeError, ValueError, OverflowError, OSError):
        print("Unexpected Kraken response shape.", file=sys.stderr)
        return 1

    print("Result keys:", list(result))
    print("Row count:", len(rows))
    print("Closed row:", json.dumps(closed_row), closed_utc.isoformat())
    print("Current row:", json.dumps(current_row), current_utc.isoformat())
    print("Cursor:", cursor)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
