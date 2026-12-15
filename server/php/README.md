# PHP (plain PHP 8.1+, curl)

- `Migrata.php`: a small client on the curl extension. Retries 429 and 5xx with backoff. Includes `Migrata::verifySignature`.
- `quickstart.php`: validate, create and follow one migration.
- `server.php`: a front controller for the [browser examples](../../client/) and a signed webhook receiver. Works with PHP's built-in server.

```bash
export MIGRATA_API_KEY=mm_live_...
php quickstart.php mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...      # the clientWebhookApiKey on your API key
php -S 127.0.0.1:3000 server.php
```

Using Laravel or Symfony? Call `Migrata::verifySignature($request->getContent(), ...)` in your controller, and exclude the webhook route from CSRF checks.

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
