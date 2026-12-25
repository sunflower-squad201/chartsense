import json
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import app
from backend.market_api import FIXTURE
from backend.market_models import CandleSeries


class MarketApiTests(TestCase):
    def setUp(self):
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
            ({"timeframe": "1h"}, 404),
            ({"instrument": "../sample"}, 422),
            ({"timeframe": "minute"}, 422),
            ({"limit": 0}, 422),
            ({"limit": 201}, 422),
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
