"""Validate, create and follow one migration.

    MIGRATA_API_KEY=... python quickstart.py mail ../../requests/mail-imap.json
"""
import json
import os
import sys
import time
from datetime import datetime, timezone

from migrata import KINDS, TERMINAL, Migrata

if len(sys.argv) != 3 or sys.argv[1] not in KINDS:
    sys.exit("Usage: python quickstart.py <mail|files|calendars|contacts> <request.json>")
kind, path = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as f:
    request = json.load(f)

api = Migrata()

# 1. Pre-flight. Wrong credentials are the most common reason a job fails.
check = api.validate(kind, request)
for side in ("source", "destination"):
    r = check.get(side)
    if r:
        state = "OK" if r.get("verified") else f"FAILED ({r.get('failureReason')})"
        print(f"{side}: {state} {r.get('message') or ''}")

# 2. Create the job.
job = api.create(kind, request)
print(f"Created {job['id']} ({job['status']})")

# 3. OAuth accounts must consent in a browser. Never send the API key on these links.
if job["status"] == "awaiting_authorization":
    for side in ("source", "destination"):
        url = job.get(f"{side}AuthorizationUrl")
        if url:
            print(f"Open to authorize the {side}: {url}")

# 4. Poll (or use webhooks instead, see server.py).
interval = float(os.environ.get("POLL_SECONDS", "10"))
while job["status"] not in TERMINAL:
    time.sleep(interval)
    job = api.get(job["id"])
    progress = f" {job['messagesCopied']}/{job['totalMessages']}" if job.get("totalMessages") else ""
    print(f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ} {job['status']}{progress}")

print("Done." if job["status"] == "Completed" else f"Ended: {job['status']} {job.get('error') or ''}")
