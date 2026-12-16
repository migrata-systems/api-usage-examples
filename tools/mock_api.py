#!/usr/bin/env python3
"""A local stand-in for the Migrata Systems Public API (v1).

It lets you run every example in this repository without an API key and
without touching real mailboxes. It follows the public reference at
https://migrata.systems/api-reference, but it is a mock: it keeps jobs in
memory, pretends to copy data, and accepts any non-empty X-Api-Key.

    python tools/mock_api.py                  # listens on http://127.0.0.1:8787
    MIGRATA_API_BASE=http://127.0.0.1:8787    # point an example at it

Optional: send signed webhooks to an example server while jobs progress.

    MOCK_WEBHOOK_URL=http://127.0.0.1:3000/webhooks/migrata
    MOCK_WEBHOOK_SECRET=whsec_local_test

Standard library only. Python 3.9+.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlencode, urlparse

HOST = os.environ.get("MOCK_HOST", "127.0.0.1")
PORT = int(os.environ.get("MOCK_PORT", "8787"))
WEBHOOK_URL = os.environ.get("MOCK_WEBHOOK_URL", "")
WEBHOOK_SECRET = os.environ.get("MOCK_WEBHOOK_SECRET", "")

OAUTH_PROVIDERS = {
    "mail": {"gmail", "outlook"},
    "files": {"googledrive", "onedrive", "sharepoint", "dropbox", "box", "zoho", "pcloud"},
    "calendar": {"google workspace", "microsoft 365", "zoho"},
    "contacts": {"google workspace", "microsoft 365", "zoho"},
}
PASSWORD_PROVIDERS = {
    "files": {"s3", "awss3", "ftp", "ftps", "webdav"},
    "calendar": {"caldav"},
    "contacts": {"carddav"},
}
KIND_BY_PATH = {"files": "files", "calendars": "calendar", "contacts": "contacts"}

jobs: dict[str, dict] = {}
oauth_apps: dict[int, dict] = {}
next_app_id = 1
webhook_config: dict = {"url": WEBHOOK_URL or None, "secretSet": bool(WEBHOOK_SECRET), "enabled": bool(WEBHOOK_URL)}
lock = threading.Lock()


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def error(code: str, message: str, details: dict | None = None) -> dict:
    body = {"code": code, "message": message}
    if details:
        body["details"] = details
    return body


def side_error(kind: str, side: dict | None) -> str | None:
    """Return an error string for one source/destination object, or None."""
    if not isinstance(side, dict):
        return "Required."
    provider = str(side.get("provider") or "").strip().lower()
    if kind == "mail" and not provider:
        if not side.get("username") or not side.get("password"):
            return "Server, username and password are required."
        return None
    if not provider:
        return "provider is required."
    if not side.get("username"):
        return "username is required."
    if provider in OAUTH_PROVIDERS.get(kind, set()):
        if side.get("password") or side.get("refreshToken"):
            return "OAuth providers do not accept a password or refresh token."
        return None
    if provider in PASSWORD_PROVIDERS.get(kind, set()):
        if not side.get("password"):
            return "password is required."
        return None
    return f"Unknown provider '{side.get('provider')}' for {kind}."


def is_oauth(kind: str, side: dict) -> bool:
    provider = str(side.get("provider") or "").strip().lower()
    return provider in OAUTH_PROVIDERS.get(kind, set())


def public_view(job: dict) -> dict:
    view = {k: v for k, v in job.items() if not k.startswith("_")}
    if view["status"] != "awaiting_authorization":
        view.pop("sourceAuthorizationUrl", None)
        view.pop("destinationAuthorizationUrl", None)
    return view


def send_webhook(event: str, job: dict) -> None:
    if not WEBHOOK_URL:
        return
    body = json.dumps({
        "event": event,
        "deliveryId": "evt_" + secrets.token_hex(8),
        "occurredAt": now(),
        "data": public_view(job),
    }, ensure_ascii=False).encode("utf-8")
    ts = str(int(time.time()))
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "MailMigrata-Webhook/1.0 (mock)",
        "X-MailMigrata-Event": event,
        "X-MailMigrata-Delivery": "dlv_" + secrets.token_hex(8),
        "X-MailMigrata-Timestamp": ts,
    }
    if WEBHOOK_SECRET:
        mac = hmac.new(WEBHOOK_SECRET.encode(), f"{ts}.".encode() + body, hashlib.sha256)
        headers["X-MailMigrata-Signature"] = "sha256=" + mac.hexdigest()
        headers["X-MailMigrata-Client-Key"] = WEBHOOK_SECRET

    def deliver() -> None:
        try:
            req = urllib.request.Request(WEBHOOK_URL, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=10) as res:
                print(f"[mock] webhook {event} -> {res.status}")
        except Exception as exc:  # noqa: BLE001 - a mock only logs delivery failures
            print(f"[mock] webhook {event} failed: {exc}")

    threading.Thread(target=deliver, daemon=True).start()


def advance(job: dict) -> None:
    """Move a job forward one step each time it is read, like a fast worker."""
    status = job["status"]
    if status == "Scheduled":
        job.update(status="Running", startedAt=now(), totalMessages=1200,
                   totalSizeBytes=734003200, sizeBytesCopied=0)
        send_webhook("migration.started", job)
    elif status == "Running":
        copied = min(job["totalMessages"], job["messagesCopied"] + 400)
        job["messagesCopied"] = copied
        job["sizeBytesCopied"] = int(job["totalSizeBytes"] * copied / job["totalMessages"])
        if copied >= job["totalMessages"]:
            job.update(status="Completed", completedAt=now())
            send_webhook("migration.completed", job)
        else:
            send_webhook("migration.progress", job)


class Handler(BaseHTTPRequestHandler):
    server_version = "MigrataMock/1.0"

    def log_message(self, fmt: str, *args) -> None:  # quieter, single-line logs
        print("[mock] " + fmt % args)

    # --- helpers -----------------------------------------------------------
    def send_json(self, status: int, body: dict | None) -> None:
        data = b"" if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        if body is not None:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorized(self) -> bool:
        if self.headers.get("X-Api-Key", "").strip():
            return True
        self.send_json(401, None)
        return False

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        try:
            return json.loads(raw.decode("utf-8")) if raw else None
        except (ValueError, UnicodeDecodeError):
            return None

    # --- routes ------------------------------------------------------------
    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path.rstrip("/")

        m = re.fullmatch(r"/v1/authorize/([\w-]+)/(source|destination)", path)
        if m:  # browser hop: no API key, like the real API
            return self.authorize(m.group(1), m.group(2))

        if not self.authorized():
            return
        if path == "/v1/webhooks":
            with lock:
                return self.send_json(200, dict(webhook_config))
        if path == "/v1/webhooks/deliveries":
            return self.send_json(200, [])
        if path == "/v1/oauth-apps":
            with lock:
                return self.send_json(200, list(oauth_apps.values()))
        m = re.fullmatch(r"/v1/oauth-apps/(\d+)", path)
        if m:
            with lock:
                app = oauth_apps.get(int(m.group(1)))
                return self.send_json(200, app) if app else self.send_json(404, error("not_found", "OAuth app not found."))
        m = re.fullmatch(r"/v1/bulk-migrations/([\w-]+)", path)
        if m:
            return self.send_json(404, error("not_found", "Bulk migration not found."))
        m = re.fullmatch(r"/v1/([\w-]+)", path)
        if m:
            with lock:
                job = jobs.get(m.group(1))
                if job is None:
                    return self.send_json(404, error("not_found", "Migration not found."))
                advance(job)
                return self.send_json(200, public_view(job))
        self.send_json(404, error("not_found", "Route not found."))

    def do_POST(self) -> None:  # noqa: N802
        if not self.authorized():
            return
        path = urlparse(self.path).path.rstrip("/")
        body = self.read_json()
        if not isinstance(body, dict):
            return self.send_json(400, error("invalid_body", "Request body is required."))

        if path == "/v1/webhooks/test":
            with lock:
                target = webhook_config.get("url") or WEBHOOK_URL
            if not target:
                return self.send_json(400, error("invalid_webhook", "No webhook URL configured."))
            send_webhook("webhook.test", {"id": "test", "status": "ok"})
            return self.send_json(200, {"delivered": True, "statusCode": 200})
        if path == "/v1/oauth-apps":
            global next_app_id
            provider = str(body.get("provider") or "").strip().lower()
            mode = str(body.get("mode") or "hosted").strip().lower()
            client_id = str(body.get("clientId") or "").strip()
            if not provider or not client_id:
                return self.send_json(400, error("validation_failed", "provider and clientId are required."))
            if mode in ("hosted", "token") and not str(body.get("clientSecret") or "").strip():
                return self.send_json(400, error("validation_failed", "Client secret is required."))
            if mode == "application" and (provider != "microsoft" or str(body.get("tenantId") or "").strip().lower() in ("", "common")):
                return self.send_json(400, error("validation_failed", "Application mode requires Microsoft and a specific tenantId."))
            with lock:
                app_id = next_app_id
                next_app_id += 1
                status = "active" if mode == "application" else "pending_consent"
                oauth_apps[app_id] = {
                    "id": app_id, "provider": provider, "clientId": client_id,
                    "tenantId": body.get("tenantId"), "dataCenter": body.get("dataCenter"),
                    "hostname": body.get("hostname"), "mode": mode, "status": status,
                }
            return self.send_json(201, {"id": app_id, "status": status})
        if path == "/v1/validate-credentials":
            return self.validate("mail", body)
        m = re.fullmatch(r"/v1/(files|calendars|contacts)/validate", path)
        if m:
            return self.validate(KIND_BY_PATH[m.group(1)], body)
        if path == "/v1":
            return self.create("mail", body)
        m = re.fullmatch(r"/v1/(files|calendars|contacts)", path)
        if m:
            return self.create(KIND_BY_PATH[m.group(1)], body)
        self.send_json(404, error("not_found", "Route not found."))

    def do_PUT(self) -> None:  # noqa: N802
        if not self.authorized():
            return
        path = urlparse(self.path).path.rstrip("/")
        body = self.read_json()
        if not isinstance(body, dict):
            return self.send_json(400, error("invalid_body", "Request body is required."))
        if path == "/v1/webhooks":
            with lock:
                url = str(body.get("url") or "").strip() or None
                webhook_config["url"] = url
                if body.get("secret"):
                    webhook_config["secretSet"] = True
                webhook_config["enabled"] = bool(url)
                return self.send_json(200, dict(webhook_config))
        m = re.fullmatch(r"/v1/oauth-apps/(\d+)", path)
        if m:
            with lock:
                app = oauth_apps.get(int(m.group(1)))
                if not app:
                    return self.send_json(404, error("not_found", "OAuth app not found."))
                for k in ("tenantId", "dataCenter", "hostname"):
                    if body.get(k):
                        app[k] = body[k]
                return self.send_json(200, dict(app))
        self.send_json(404, error("not_found", "Route not found."))

    def do_DELETE(self) -> None:  # noqa: N802
        if not self.authorized():
            return
        path = urlparse(self.path).path.rstrip("/")
        if path == "/v1/webhooks":
            with lock:
                webhook_config.update(url=None, secretSet=False, enabled=False)
            return self.send_json(204, None)
        m = re.fullmatch(r"/v1/oauth-apps/(\d+)", path)
        if m:
            with lock:
                removed = oauth_apps.pop(int(m.group(1)), None)
            return self.send_json(204, None) if removed else self.send_json(404, error("not_found", "OAuth app not found."))
        self.send_json(404, error("not_found", "Route not found."))

    def validate(self, kind: str, body: dict) -> None:
        result = {}
        for side in ("source", "destination"):
            value = body.get(side)
            if value is None:
                continue
            problem = side_error(kind, value)
            if problem:
                return self.send_json(400, error("validation_failed", "One or more fields are invalid.",
                                                 {side: [problem]}))
            result[side] = {
                "verified": True,
                "server": value.get("server"),
                "port": value.get("port", 993 if kind == "mail" else None),
                "useSsl": value.get("useSsl", True),
                "providerName": value.get("provider") or value.get("server"),
                "failureReason": None,
                "message": "Login succeeded. (mock)",
            }
        if not result:
            return self.send_json(400, error("validation_failed",
                                             "At least one of 'source' or 'destination' must be supplied."))
        self.send_json(200, result)

    def create(self, kind: str, body: dict) -> None:
        details = {}
        if not str(body.get("name") or "").strip():
            details["name"] = ["Name is required."]
        for side in ("source", "destination"):
            problem = side_error(kind, body.get(side))
            if problem:
                details[side] = [problem]
        if details:
            return self.send_json(400, error("validation_failed", "One or more fields are invalid.", details))

        job_id = "mig_" + secrets.token_hex(5)
        oauth_sides = [s for s in ("source", "destination") if is_oauth(kind, body[s])]
        base = f"http://{self.headers.get('Host', f'{HOST}:{PORT}')}"
        job = {
            "id": job_id,
            "kind": kind,
            "name": body["name"].strip(),
            "status": "awaiting_authorization" if oauth_sides else "Scheduled",
            "statusMessage": None,
            "totalMessages": 0,
            "messagesCopied": 0,
            "totalSizeBytes": 0,
            "sizeBytesCopied": None,
            "createdAt": now(),
            "startAt": body.get("startAt"),
            "startedAt": None,
            "completedAt": None,
            "error": None,
            "_pending": set(oauth_sides),
            "_returnUrl": body.get("returnUrl"),
        }
        for side in oauth_sides:
            job[f"{side}AuthorizationUrl"] = f"{base}/v1/authorize/{job_id}/{side}"
        with lock:
            jobs[job_id] = job
        if not oauth_sides:
            send_webhook("migration.scheduled", job)
        self.send_json(201, public_view(job))

    def authorize(self, job_id: str, side: str) -> None:
        with lock:
            job = jobs.get(job_id)
            if job is None:
                return self.send_json(404, error("not_found", "Migration not found."))
            job["_pending"].discard(side)
            if not job["_pending"] and job["status"] == "awaiting_authorization":
                job["status"] = "Scheduled"
                send_webhook("migration.scheduled", job)
            status = "authorized"
            return_url = job.get("_returnUrl")
        if return_url:
            origin = "{0.scheme}://{0.netloc}/".format(urlparse(return_url))
            self.send_response(302)
            self.send_header("Location", origin + "?" + urlencode({"id": job_id, "status": status}))
            self.end_headers()
            return
        page = (f"<!doctype html><title>Authorized</title><p>Mock consent recorded for the "
                f"{side} account of {job_id}. You can close this tab.</p>").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)


if __name__ == "__main__":
    print(f"[mock] Migrata Systems API mock on http://{HOST}:{PORT}")
    if WEBHOOK_URL:
        print(f"[mock] sending webhooks to {WEBHOOK_URL} (signed: {bool(WEBHOOK_SECRET)})")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
