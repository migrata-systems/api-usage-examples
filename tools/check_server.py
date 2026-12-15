#!/usr/bin/env python3
"""Check that an example server behaves the way the browser examples expect.

Start the mock API and one example server first, then:

    python tools/check_server.py http://127.0.0.1:3000 whsec_local_test
    python tools/check_server.py http://127.0.0.1:3000 whsec_local_test /api/webhooks/migrata   # Next.js

It checks the two proxy routes and the webhook signature rules:
  * POST /api/migrations creates a job through the server
  * GET  /api/migrations/{id} reads it back, and a bad id is refused
  * POST /webhooks/migrata (or the path given) accepts a correctly signed delivery
  * ... and refuses a wrong signature, a stale timestamp and a missing one

Standard library only.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import sys
import time
import urllib.error
import urllib.request


def call(method: str, url: str, body: bytes | None = None, headers: dict | None = None):
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def signed(secret: str, body: bytes, ts: int) -> str:
    return "sha256=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()


def main() -> int:
    if len(sys.argv) not in (3, 4):
        print(__doc__)
        return 2
    base, secret = sys.argv[1].rstrip("/"), sys.argv[2]
    webhook_path = sys.argv[3] if len(sys.argv) == 4 else "/webhooks/migrata"
    failures = 0

    def check(label: str, ok: bool, detail: str = "") -> None:
        nonlocal failures
        print(("PASS " if ok else "FAIL ") + label + (f"  ({detail})" if detail and not ok else ""))
        failures += 0 if ok else 1

    # Proxy: create, then read back.
    create = json.dumps({
        "kind": "files",
        "request": {
            "name": "Proxy check",
            "source": {"provider": "dropbox", "username": "alice@example.com"},
            "destination": {"provider": "onedrive", "username": "alice@contoso.com"},
        },
    }).encode()
    status, raw = call("POST", f"{base}/api/migrations", create, {"Content-Type": "application/json"})
    job = json.loads(raw or b"{}") if raw else {}
    check("POST /api/migrations returns 201", status == 201, f"got {status}: {raw[:200]!r}")
    check("created job is awaiting authorization",
          job.get("status") == "awaiting_authorization" and "sourceAuthorizationUrl" in job, repr(job)[:200])

    if job.get("id"):
        status, raw = call("GET", f"{base}/api/migrations/{job['id']}")
        check("GET /api/migrations/{id} returns 200", status == 200, f"got {status}")

    status, _ = call("POST", f"{base}/api/migrations",
                     json.dumps({"kind": "../v1", "request": {}}).encode(), {"Content-Type": "application/json"})
    check("unknown kind is refused with 400", status == 400, f"got {status}")
    status, _ = call("GET", f"{base}/api/migrations/bad%2Fid")
    check("malformed id is refused (400 or 404)", status in (400, 404), f"got {status}")

    # Webhooks.
    body = json.dumps({"event": "migration.completed", "deliveryId": "evt_check",
                       "occurredAt": "2026-01-01T00:00:00Z",
                       "data": {"id": "mig_check", "status": "Completed"}}).encode()

    def hook(ts: int | None, sig: str | None, delivery: str):
        headers = {"Content-Type": "application/json", "X-MailMigrata-Event": "migration.completed",
                   "X-MailMigrata-Delivery": delivery}
        if ts is not None:
            headers["X-MailMigrata-Timestamp"] = str(ts)
        if sig is not None:
            headers["X-MailMigrata-Signature"] = sig
        return call("POST", f"{base}{webhook_path}", body, headers)[0]

    ts = int(time.time())
    check("valid signature is accepted (2xx)", 200 <= hook(ts, signed(secret, body, ts), "dlv_1") < 300)
    check("repeat delivery is still acknowledged (2xx)", 200 <= hook(ts, signed(secret, body, ts), "dlv_1") < 300)
    check("wrong signature is refused (401)", hook(ts, signed("wrong-secret", body, ts), "dlv_2") == 401)
    old = ts - 3600
    check("stale timestamp is refused (401)", hook(old, signed(secret, body, old), "dlv_3") == 401)
    check("missing signature is refused (401)", hook(ts, None, "dlv_4") == 401)

    print(f"\n{'All checks passed.' if not failures else f'{failures} check(s) failed.'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
