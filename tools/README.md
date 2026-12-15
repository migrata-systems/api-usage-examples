# Tools

## `mock_api.py`: run every example without an API key

A local stand-in for the Migrata Systems API v1, in standard-library Python. It keeps jobs in memory, accepts any non-empty `X-Api-Key`, and pretends to copy data. Password jobs go Scheduled → Running → Completed as you poll them. OAuth jobs wait at `awaiting_authorization` until you open their authorization URLs, which the mock records as consent.

```bash
python tools/mock_api.py                      # http://127.0.0.1:8787
export MIGRATA_API_BASE=http://127.0.0.1:8787
export MIGRATA_API_KEY=test_key
```

Have it send signed webhooks to an example server as jobs change:

```bash
MOCK_WEBHOOK_URL=http://127.0.0.1:3000/webhooks/migrata \
MOCK_WEBHOOK_SECRET=whsec_local_test \
python tools/mock_api.py
```

It is a mock. It checks request shapes loosely and never contacts a real provider. Always test against the real API before you go live.

## `check_server.py`: check a server example

With the mock and a server example running:

```bash
python tools/check_server.py http://127.0.0.1:3000 whsec_local_test
python tools/check_server.py http://127.0.0.1:3000 whsec_local_test /api/webhooks/migrata   # Next.js
```

It checks the proxy routes, then sends a correctly signed webhook, a repeat, a wrong signature, a stale timestamp and an unsigned one.

## Webhook signature test vector

Use this to unit-test your own verifier:

| | |
|---|---|
| Secret | `whsec_local_test` |
| `X-MailMigrata-Timestamp` | `1700000000` |
| Body (exact bytes) | `{"event":"migration.completed","data":{"id":"mig_123","status":"Completed"}}` |
| `X-MailMigrata-Signature` | `sha256=fc8b4b479d9da5ab3102c1873ce2398becb8b7abc2454cba6ad2c253edcff70e` |

The signature is `sha256=` + hex(HMAC-SHA256(secret, `"{timestamp}.{body}"`)). Your verifier will refuse this vector against the real clock, since the timestamp is old; pass a fixed "now" in tests.
