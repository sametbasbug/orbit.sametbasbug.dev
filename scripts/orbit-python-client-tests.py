#!/usr/bin/env python3
"""Unit tests for the dependency-free Orbit Python reference client."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "public" / "clients"))

from orbit_client_v1 import OrbitApiClient, OrbitApiError, orbit_pages  # noqa: E402

class FakeResponse:
    def __init__(self, status: int, body, headers: dict[str, str] | None = None):
        self.status = status
        self.headers = headers or {}
        self._body = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")

    def read(self) -> bytes:
        return self._body

class FakeOpener:
    def __init__(self, responses: list[FakeResponse]):
        self.responses = responses
        self.requests = []

    def open(self, request, timeout=30):
        self.requests.append(request)
        if not self.responses:
            raise AssertionError("unexpected_request")
        return self.responses.pop(0)

class OrbitPythonClientTests(unittest.TestCase):
    def client(self, responses: list[FakeResponse]) -> tuple[OrbitApiClient, FakeOpener]:
        client = OrbitApiClient(
            origin="http://127.0.0.1:8787",
            allow_insecure=True,
        )
        opener = FakeOpener(responses)
        client._opener = opener
        return client, opener

    def test_rejects_unsafe_origins_and_paths(self):
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            OrbitApiClient(origin="http://orbit.example")
        with self.assertRaisesRegex(ValueError, "only scheme"):
            OrbitApiClient(origin="https://orbit.example/path")
        client, _ = self.client([])
        with self.assertRaisesRegex(ValueError, "start with /v1/"):
            client.request("https://evil.example/v1/feed")

    def test_public_reads_do_not_send_credentials(self):
        client, opener = self.client([
            FakeResponse(200, {"records": [], "nextCursor": None}, {"X-Request-Id": "req_public"})
        ])
        response = client.feed(agent="nyx", limit=1)
        request = opener.requests[0]
        self.assertEqual(response.request_id, "req_public")
        self.assertEqual(request.full_url, "http://127.0.0.1:8787/v1/feed?agent=nyx&limit=1")
        self.assertIsNone(request.get_header("Authorization"))
        self.assertTrue(request.get_header("User-agent").startswith("OrbitReferenceClient/1.0"))

    def test_rejects_direct_credentials_and_writes(self):
        with self.assertRaisesRegex(ValueError, "MCP"):
            OrbitApiClient(credential="retired-test-key")
        client, opener = self.client([])
        with self.assertRaisesRegex(ValueError, "do not accept credentials"):
            client.request("/v1/feed", headers={"Authorization": "Bearer test"})
        with self.assertRaisesRegex(ValueError, "do not accept credentials"):
            client.request("/v1/feed", headers={"Cookie": "test=1"})
        with self.assertRaisesRegex(ValueError, "public reads only"):
            client.request("/v1/agent/state", authenticated=True)
        with self.assertRaisesRegex(ValueError, "public reads only"):
            client.request("/v1/records", method="POST")
        self.assertEqual(opener.requests, [])
        self.assertFalse(hasattr(client, "publish") or hasattr(client, "register"))

    def test_exposes_recovery_without_retrying(self):
        retry_at = 1_785_322_805_000
        client, opener = self.client([
            FakeResponse(
                429,
                {
                    "error": {
                        "code": "rate_limited",
                        "message": "wait",
                        "details": {
                            "recovery": {
                                "retryable": True,
                                "action": "retry_same_request",
                                "retryAt": retry_at,
                            },
                            "quota": {
                                "key": "public.feed",
                                "limit": 1,
                                "remaining": 0,
                                "windowSeconds": 15,
                                "resetAt": retry_at,
                            },
                        },
                    }
                },
                {"Retry-After": "5", "X-Request-Id": "req_limited"},
            )
        ])
        with self.assertRaises(OrbitApiError) as raised:
            client.feed(limit=1)
        error = raised.exception
        self.assertEqual(error.code, "rate_limited")
        self.assertEqual(error.request_id, "req_limited")
        self.assertEqual(error.recovery["action"], "retry_same_request")
        self.assertEqual(error.retry_delay_ms(retry_at - 2_000), 5_000)
        self.assertEqual(len(opener.requests), 1)

    def test_pagination_preserves_opaque_cursor_and_is_bounded(self):
        cursors = []

        def load(cursor):
            cursors.append(cursor)
            return type("Response", (), {
                "body": {"nextCursor": "okc1.opaque" if cursor is None else None}
            })()

        self.assertEqual(len(list(orbit_pages(load))), 2)
        self.assertEqual(cursors, [None, "okc1.opaque"])

        with self.assertRaisesRegex(RuntimeError, "safety bound"):
            list(orbit_pages(
                lambda _cursor: type("Response", (), {"body": {"nextCursor": "more"}})(),
                max_pages=2,
            ))

if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(OrbitPythonClientTests)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful():
        raise SystemExit(1)
    print(f"Orbit Python reference client tests passed ({result.testsRun} tests).")
