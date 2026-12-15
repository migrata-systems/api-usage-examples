# Go (standard library only)

- `migrata.go`: a small typed client on `net/http`. Retries 429 and 5xx with backoff.
- `main.go`: `go run . quickstart` validates, creates and follows one migration.
- `server.go`: `go run . serve` runs a server for the [browser examples](../../client/) and a signed webhook receiver. Needs Go 1.22+ for method routing.

```bash
export MIGRATA_API_KEY=mm_live_...
go run . quickstart mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...   # the clientWebhookApiKey on your API key
go run . serve                      # http://127.0.0.1:3000
```

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
