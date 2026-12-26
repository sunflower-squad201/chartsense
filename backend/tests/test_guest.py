from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import app
from backend.guest import TOKEN_SECONDS, issue_guest_token, issue_limiter, verify_guest_token

SECRET = b"test-only-guest-secret-0123456789abcdef"
CONF = {"CHARTSENSE_GUEST_SECRET": SECRET.decode(), "CHARTSENSE_GUEST_PER_IP_PER_HOUR": "3"}


class GuestTokenTests(TestCase):
    def test_round_trip_tamper_expiry_and_wrong_secret(self):
        token, expires = issue_guest_token(SECRET, now=1000)
        self.assertEqual(expires, 1000 + TOKEN_SECONDS)
        guest = verify_guest_token(SECRET, token, now=2000)
        self.assertTrue(guest)
        self.assertIsNone(verify_guest_token(SECRET, token, now=expires + 1))
        self.assertIsNone(verify_guest_token(b"another-secret-of-sufficient-length!!", token, now=2000))
        prefix, gid, exp, sig = token.split(".")
        self.assertIsNone(verify_guest_token(SECRET, ".".join([prefix, gid, str(int(exp) + 999), sig]), now=2000))
        self.assertIsNone(verify_guest_token(SECRET, ".".join([prefix, gid[::-1], exp, sig]), now=2000))
        for junk in ("", "g1", "x" * 500, "g1.a.b.c", "é"):
            self.assertIsNone(verify_guest_token(SECRET, junk, now=2000))

    def test_tokens_are_random(self):
        self.assertNotEqual(issue_guest_token(SECRET)[0], issue_guest_token(SECRET)[0])


class GuestRouteTests(TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        issue_limiter.clear()
        self.addCleanup(issue_limiter.clear)

    def test_issue_and_rate_limit_per_ip(self):
        with patch("backend.guest.settings", return_value=CONF):
            responses = [self.client.post("/api/sarita/guest") for _ in range(4)]
        self.assertEqual([r.status_code for r in responses], [200, 200, 200, 429])
        body = responses[0].json()
        self.assertEqual(set(body), {"guest_token", "expires_at"})
        self.assertTrue(body["expires_at"].endswith("Z"))
        self.assertTrue(verify_guest_token(SECRET, body["guest_token"]))
        self.assertEqual(responses[0].headers["cache-control"], "no-store")
        self.assertEqual(responses[3].json()["detail"]["code"], "guest_rate_limited")

    def test_missing_or_short_secret_is_not_configured(self):
        for conf in ({}, {"CHARTSENSE_GUEST_SECRET": "short"}):
            with patch("backend.guest.settings", return_value=conf):
                response = self.client.post("/api/sarita/guest")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["detail"]["code"], "guest_not_configured")
