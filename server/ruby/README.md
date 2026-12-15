# Ruby (standard library client, Sinatra server)

- `migrata.rb`: a small client on `net/http`. Retries 429 and 5xx with backoff. Includes `Migrata.verify_signature`.
- `quickstart.rb`: validate, create and follow one migration. No gems needed.
- `server.rb`: a Sinatra server for the [browser examples](../../client/) and a signed webhook receiver.

```bash
export MIGRATA_API_KEY=mm_live_...
ruby quickstart.rb mail ../../requests/mail-imap.json

bundle install
export MIGRATA_WEBHOOK_SECRET=...   # the clientWebhookApiKey on your API key
bundle exec ruby server.rb          # http://127.0.0.1:3000
```

Using Rails? Call `Migrata.verify_signature(request.raw_post, ...)` in the webhook action and skip CSRF protection for it.

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
