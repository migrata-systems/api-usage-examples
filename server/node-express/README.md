# Node.js + Express

- `migrata.js`: a small client built on the `fetch` in Node 18+. Retries 429 and 5xx with backoff.
- `quickstart.js`: validate, create and follow one migration from the command line.
- `server.js`: an Express server for the [browser examples](../../client/) and a signed webhook receiver.

```bash
npm install
export MIGRATA_API_KEY=mm_live_...            # PowerShell: $env:MIGRATA_API_KEY="mm_live_..."
node quickstart.js mail ../../requests/mail-imap.json
node quickstart.js files ../../requests/files-dropbox-to-onedrive.json

export MIGRATA_WEBHOOK_SECRET=...             # the clientWebhookApiKey on your API key
node server.js                                # http://127.0.0.1:3000
```

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
