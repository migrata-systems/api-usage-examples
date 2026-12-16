"""A small Migrata Systems API client for Python 3.9+ (uses requests).

Keep the API key on the server. Never ship it to a browser or mobile app.
"""
from __future__ import annotations

import os
import time
from urllib.parse import quote

import requests

BASE = os.environ.get("MIGRATA_API_BASE", "https://api.migrata.systems").rstrip("/")

#: kind -> (create path, validate path)
KINDS = {
    "mail": ("/v1", "/v1/validate-credentials"),
    "files": ("/v1/files", "/v1/files/validate"),
    "calendars": ("/v1/calendars", "/v1/calendars/validate"),
    "contacts": ("/v1/contacts", "/v1/contacts/validate"),
}

#: Statuses after which a job will not change again.
TERMINAL = {"Completed", "CompletedWithErrors", "Failed", "Cancelled"}


class MigrataError(Exception):
    def __init__(self, status: int, body: dict | None):
        self.status = status
        self.body = body or {}  # {"code", "message", "details"} when the API sends one
        super().__init__(f"Migrata API {status}: {self.body.get('message') or self.body.get('code') or 'request failed'}")


class Migrata:
    def __init__(self, api_key: str | None = None, base: str = BASE, timeout: float = 30):
        key = api_key or os.environ.get("MIGRATA_API_KEY")
        if not key:
            raise RuntimeError("Set MIGRATA_API_KEY.")
        self.base = base
        self.timeout = timeout
        self.http = requests.Session()
        self.http.headers["X-Api-Key"] = key

    def raw(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict | None]:
        """One request. Returns (status, json body) and never raises on an HTTP error."""
        res = self.http.request(method, self.base + path, json=body, timeout=self.timeout)
        try:
            data = res.json() if res.content else None
        except ValueError:
            data = {"message": res.text}
        return res.status_code, data

    def call(self, method: str, path: str, body: dict | None = None, retries: int = 4) -> dict:
        """Retries 429 and 5xx with exponential backoff, raises MigrataError on other errors."""
        for attempt in range(retries + 1):
            status, data = self.raw(method, path, body)
            if status < 400:
                return data or {}
            if not (status == 429 or status >= 500) or attempt == retries:
                raise MigrataError(status, data)
            time.sleep(2 ** attempt)
        raise AssertionError("unreachable")

    def validate(self, kind: str, request: dict) -> dict:
        sides = {k: request[k] for k in ("source", "destination") if k in request}
        return self.call("POST", KINDS[kind][1], sides)

    def create(self, kind: str, request: dict) -> dict:
        return self.call("POST", KINDS[kind][0], request)

    def get(self, job_id: str) -> dict:
        return self.call("GET", f"/v1/{quote(job_id, safe='')}")

    def get_bulk(self, bulk_id: str) -> dict:
        return self.call("GET", f"/v1/bulk-migrations/{quote(bulk_id, safe='')}")
