import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import kraken_market
from backend.app import app

DAY = 86400


def payload(rows=3):
    data = [[1736035200 + i * DAY, "98208.9", "98750.0", "97250.0", "98306.2", "97970.2", "437.30434173", 18687] for i in range(rows)]
    return {"error": [], "result": {"XXBTZUSD": data, "last": data[-2][0]}}


def answering(body, status=200):
    return httpx.MockTransport(lambda request: httpx.Response(status, json=body))


class KrakenMarketTests(unittest.TestCase):
    def setUp(self):
        kraken_market._cache.clear()
        self.client = TestClient(app)

    def test_reads_prices_and_leaves_out_the_candle_still_forming(self):
        series = kraken_market.load("BTC/USD", "1d", transport=answering(payload()))
        self.assertEqual(len(series.candles), 2)
        self.assertEqual((series.candles[0].open, series.candles[0].volume), (98208.9, 437.30434173))
        self.assertEqual(series.metadata.data_kind, "historical")

    def test_asks_for_the_timeframe_in_minutes(self):
        seen = []

        def handler(request):
            seen.append(dict(request.url.params))
            return httpx.Response(200, json=payload())

        kraken_market.load("BTC/USD", "1d", transport=httpx.MockTransport(handler))
        kraken_market.load("BTC/USD", "1d", transport=httpx.MockTransport(handler))
        self.assertEqual(seen, [{"pair": "XBTUSD", "interval": "1440"}])

    def test_each_instrument_is_asked_for_and_kept_apart(self):
        pairs = []

        def handler(request):
            pairs.append(request.url.params["pair"])
            return httpx.Response(200, json=payload())

        for name in kraken_market.INSTRUMENTS:
            self.assertEqual(kraken_market.load(name, "1d", transport=httpx.MockTransport(handler)).metadata.instrument, name)
        self.assertEqual(pairs, ["XBTUSD", "PAXGUSD", "EURUSD"])

    def test_bad_answers_fail_cleanly_and_an_older_copy_is_kept(self):
        for transport in (answering({"error": ["EGeneral:Too many requests"], "result": {}}), answering({}), answering(payload(), 503)):
            with self.assertRaises(kraken_market.MarketUnavailable):
                kraken_market.load("BTC/USD", "1d", transport=transport)
        good = kraken_market.load("BTC/USD", "1d", transport=answering(payload()))
        with patch.object(kraken_market, "FRESH_SECONDS", -1):
            self.assertIs(kraken_market.load("BTC/USD", "1d", transport=answering({}, 500)), good)

    def test_real_data_is_off_until_it_is_switched_on(self):
        with patch.dict(os.environ, {"CHARTSENSE_REAL_DATA": ""}):
            self.assertEqual([x["id"] for x in self.client.get("/api/market/instruments").json() if x["available"]], ["DEMO/USD"])
            self.assertEqual(self.client.get("/api/market/candles", params={"instrument": "BTC/USD"}).status_code, 404)
        with patch.dict(os.environ, {"CHARTSENSE_REAL_DATA": "kraken"}):
            self.assertEqual([x["id"] for x in self.client.get("/api/market/instruments").json()], ["BTC/USD", "PAXG/USD", "EUR/USD", "DEMO/USD"])
            with patch.object(kraken_market, "load", side_effect=kraken_market.MarketUnavailable("down")):
                self.assertEqual(self.client.get("/api/market/candles", params={"instrument": "BTC/USD", "timeframe": "1d"}).status_code, 503)


if __name__ == "__main__":
    unittest.main()
