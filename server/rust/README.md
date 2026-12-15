# Rust (reqwest + axum)

- `src/migrata.rs`: a small async client on `reqwest`. Retries 429 and 5xx with backoff.
- `src/webhook.rs`: signature verification, with unit tests against the shared test vector.
- `src/main.rs`: `quickstart` validates, creates and follows one migration. `serve` runs an axum server for the [browser examples](../../client/) and a signed webhook receiver.

```bash
export MIGRATA_API_KEY=mm_live_...
cargo run -- quickstart mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...   # the clientWebhookApiKey on your API key
cargo run -- serve                  # http://127.0.0.1:3000
cargo test                          # signature tests
```

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
