import unittest
from unittest import mock

from fastapi.testclient import TestClient
from sqlalchemy.exc import ProgrammingError

from backend import app as app_module
from backend import sarita_store


class FailingStore:
    durable = True

    def consume_recommendation(self, *args, **kwargs):
        raise ProgrammingError("INSERT ...", {}, Exception("relation does not exist"))


class StorageErrorTests(unittest.TestCase):
    def test_database_error_is_503_without_details(self):
        client = TestClient(app_module.app, raise_server_exceptions=False)
        env = {"CHARTSENSE_GUEST_SECRET": "x" * 48}
        with mock.patch.dict("os.environ", env):
            token = client.post("/api/sarita/guest").json()["guest_token"]
            with mock.patch.object(sarita_store, "get_store", return_value=FailingStore()):
                response = client.post(
                    "/api/sarita/recommend",
                    headers={"X-ChartSense-Guest": token},
                    json={"turns": [{"role": "learner", "text": "What is support?"}], "language": None, "lesson_context": None},
                )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"detail": {"code": "storage_unavailable"}})
        self.assertNotIn("relation", response.text)
        self.assertEqual(response.headers["cache-control"], "no-store")


if __name__ == "__main__":
    unittest.main()
