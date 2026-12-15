"""FastAPI server with:

    POST /api/migrations       browser -> your server -> Migrata (the key stays here)
    GET  /api/migrations/{id}  status for the browser
    POST /webhooks/migrata     signed webhook receiver

    MIGRATA_API_KEY=... MIGRATA_WEBHOOK_SECRET=... uvicorn server:app --port 3000
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import time

from fastapi import BackgroundTasks, FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from migrata import KINDS, Migrata

app = FastAPI(title="Migrata Systems API example")
api = Migrata()
WEBHOOK_SECRET = os.environ.get("MIGRATA_WEBHOOK_SECRET", "")
ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
seen: set[str] = set()  # use a database or cache in production

# IMPORTANT: in a real app, authenticate your own user on the /api routes and
# check that they may start a migration. This example leaves that out.


@app.post("/api/migrations")
async def create_migration(request: Request) -> JSONResponse:
    try:
        payload = await request.json()
    except ValueError:
        payload = None
    kind = payload.get("kind") if isinstance(payload, dict) else None
    body = payload.get("request") if isinstance(payload, dict) else None
    if kind not in KINDS or not isinstance(body, dict):
        return JSONResponse({"code": "invalid_body", "message": "kind must be mail, files, calendars or contacts."}, 400)
    status, data = await run_in_threadpool(api.raw, "POST", KINDS[kind][0], body)
    return JSONResponse(data, status)


@app.get("/api/migrations/{job_id}")
async def get_migration(job_id: str) -> JSONResponse:
    if not ID.match(job_id):
        return JSONResponse({"code": "invalid_id", "message": "Bad id."}, 400)
    status, data = await run_in_threadpool(api.raw, "GET", f"/v1/{job_id}")
    return JSONResponse(data, status)


def verify_signature(raw: bytes, timestamp: str | None, signature: str | None,
                     secret: str, now: float | None = None) -> bool:
    if not (secret and timestamp and signature):
        return False
    try:
        ts = int(timestamp)
    except ValueError:
        return False
    if abs((now or time.time()) - ts) > 300:  # 5 minute window
        return False
    mac = hmac.new(secret.encode(), f"{timestamp}.".encode() + raw, hashlib.sha256)
    return hmac.compare_digest("sha256=" + mac.hexdigest(), signature)


def handle_event(event: dict) -> None:
    job = event.get("data") or {}
    if event.get("event") == "migration.completed":
        print(f"Job {job.get('id')} completed")
    elif event.get("event") == "migration.failed":
        print(f"Job {job.get('id')} failed: {job.get('error')}")
    else:
        print(f"{event.get('event')} for {job.get('id')}: {job.get('status')}")


@app.post("/webhooks/migrata")
async def webhook(request: Request, background: BackgroundTasks) -> Response:
    raw = await request.body()  # verify the raw bytes, before any JSON parsing
    h = request.headers
    if not verify_signature(raw, h.get("X-MailMigrata-Timestamp"), h.get("X-MailMigrata-Signature"), WEBHOOK_SECRET):
        return Response(status_code=401)
    delivery = h.get("X-MailMigrata-Delivery")
    if delivery and delivery in seen:  # retries can repeat a delivery
        return Response(status_code=200)
    if delivery:
        seen.add(delivery)
    background.add_task(handle_event, json.loads(raw))  # answer fast; work after
    return Response(status_code=200)
