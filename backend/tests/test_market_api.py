import json
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import app
from backend.market_api import FIXTURE
from backend.market_models import CandleSeries


class MarketApiTests(TestCase):
    def setUp(self):
        # Real prices are off for these tests, whatever the developer's local .env says.
        real_data = patch.dict("os.environ", {"CHARTSENSE_REAL_DATA": ""})
        real_data.start()
        self.addCleanup(real_data.stop)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_fixture_values_survive_the_http_contract(self):
        original = json.loads(FIXTURE.read_text())
        response = self.client.get("/api/market/candles", params={"limit": 2})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["candles"], original["candles"][-2:])
        self.assertEqual(data["metadata"], original["metadata"])
        self.assertEqual(CandleSeries.model_validate(data).metadata.data_kind, "synthetic")

    def test_unsupported_series_and_invalid_queries_are_distinct(self):
        for query, expected in (
            ({"instrument": "BTC/USD"}, 404),
            ({"timeframe": "5m"}, 404),
            ({"instrument": "../sample"}, 422),
            ({"timeframe": "minute"}, 422),
            ({"limit": 0}, 422),
            ({"limit": 2001}, 422),
        ):
            with self.subTest(query=query):
                response = self.client.get("/api/market/candles", params=query)
                self.assertEqual(response.status_code, expected)

    def test_unavailable_fixture_is_reported_safely(self):
        with patch("backend.market_api.load_synthetic_series", side_effect=OSError("private path")):
            response = self.client.get("/api/market/candles")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"]["code"], "dataset_unavailable")
        self.assertNotIn("private path", response.text)

    def test_openapi_references_the_canonical_series_schema(self):
        schema = self.client.get("/openapi.json").json()
        response = schema["paths"]["/api/market/candles"]["get"]["responses"]["200"]
        self.assertEqual(response["content"]["application/json"]["schema"], {"$ref": "#/components/schemas/CandleSeries"})

    def test_longer_timeframes_are_built_from_15_minute_candles(self):
        base = self.client.get("/api/market/candles", params={"limit": 2000}).json()["candles"]
        for timeframe, step in (("30m", 1800), ("1h", 3600), ("4h", 14400), ("1d", 86400)):
            with self.subTest(timeframe=timeframe):
                r = self.client.get("/api/market/candles", params={"timeframe": timeframe, "limit": 2000})
                self.assertEqual(r.status_code, 200)
                data = r.json()
                self.assertEqual(data["metadata"]["timeframe"], timeframe)
                candles = data["candles"]
                self.assertTrue(all(c["timestamp"] % step == 0 for c in candles))
                last = candles[-1]
                rows = [c for c in base if last["timestamp"] <= c["timestamp"] < last["timestamp"] + step]
                self.assertEqual(last["open"], rows[0]["open"])
                self.assertEqual(last["close"], rows[-1]["close"])
                self.assertEqual(last["high"], max(c["high"] for c in rows))
                self.assertEqual(last["low"], min(c["low"] for c in rows))
                CandleSeries.model_validate(data)

    def test_the_fixture_holds_sixty_days(self):
        data = self.client.get("/api/market/candles", params={"timeframe": "1d", "limit": 2000}).json()
        self.assertEqual(len(data["candles"]), 60)
