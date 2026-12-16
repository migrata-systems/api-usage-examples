# Migrata Systems API: usage examples

Working examples for the [Migrata Systems Public API](https://migrata.systems/api-reference), which creates and monitors **email (IMAP), file, calendar and contact migrations**. It covers Gmail, Microsoft 365 / Outlook, Google Drive, OneDrive, SharePoint, Dropbox, Box, Zoho, pCloud, Amazon S3, FTP/FTPS, WebDAV, CalDAV and CardDAV.

Server-side examples in **Node.js, Python, Go, Java, C#/.NET, PHP, Ruby, Rust and cURL**. Browser examples in **plain JavaScript, React, Vue, Svelte and Angular**, plus a full-stack **Next.js** app.

Every example does the same things, so you can compare languages line for line:

1. **Validate** credentials before creating a job (wrong credentials are the most common reason a job fails).
2. **Create** a mailbox, file, calendar or contact migration.
3. **Authorize** OAuth accounts: send the account owner to the consent links. The API key never goes on those links.
4. **Follow** the job by polling `GET /v1/{id}`, or by receiving **signed webhooks**.
5. **Retry** `429 Too Many Requests` and `5xx` responses with exponential backoff.

## Pick an example

### Server side: your API key lives here

| Language | Stack | Folder |
|---|---|---|
| JavaScript | Node.js 18+, Express | [`server/node-express`](server/node-express/) |
| Python | requests, FastAPI | [`server/python`](server/python/) |
| Go | standard library only | [`server/go`](server/go/) |
| Java | JDK only (`java.net.http`), runs without a build tool | [`server/java`](server/java/) |
| C# | .NET, ASP.NET Core minimal API | [`server/csharp`](server/csharp/) |
| PHP | PHP 8.1+, curl, works in Laravel or Symfony | [`server/php`](server/php/) |
| Ruby | net/http, Sinatra | [`server/ruby`](server/ruby/) |
| Rust | reqwest, axum, tokio | [`server/rust`](server/rust/) |
| Shell | cURL + jq | [`server/curl`](server/curl/) |

Each server folder has a **quickstart** (validate → create → follow, from the command line) and a **server** with:

- `POST /api/migrations` and `GET /api/migrations/{id}`: a small proxy for the browser examples, so the key stays on the server;
- `POST /webhooks/migrata`: a webhook receiver that checks the `X-MailMigrata-Signature` HMAC, refuses stale timestamps and skips repeat deliveries.

### Client side: never put your API key here

| Framework | Folder |
|---|---|
| Plain HTML + JavaScript | [`client/vanilla-js`](client/vanilla-js/) |
| React 19 + Vite | [`client/react`](client/react/) |
| Vue 3 + Vite | [`client/vue`](client/vue/) |
| Svelte 5 + Vite | [`client/svelte`](client/svelte/) |
| Angular 17+ | [`client/angular`](client/angular/) |
| Next.js (client and server) | [`fullstack/nextjs`](fullstack/nextjs/) |

Every browser example works with every server example. See [`client/README.md`](client/README.md) for the flow.

### Request bodies

[`requests/`](requests/) holds sample bodies every quickstart can send:

| File | Kind |
|---|---|
| `mail-imap.json` | Mailbox, IMAP with app passwords |
| `mail-gmail-oauth.json` | Mailbox, Gmail OAuth |
| `files-dropbox-to-onedrive.json` | Files, OAuth on both sides |
| `files-s3-to-googledrive.json` | Files, S3 access key to Google Drive |
| `calendars-google-to-m365.json` | Calendar |
| `contacts-zoho-to-google.json` | Contacts |

## Try it without an API key

[`tools/mock_api.py`](tools/) is a local mock of the API, in standard-library Python. Every example can run against it:

```bash
python tools/mock_api.py                        # terminal 1

cd server/node-express && npm install           # terminal 2
MIGRATA_API_BASE=http://127.0.0.1:8787 MIGRATA_API_KEY=test_key \
  node quickstart.js mail ../../requests/mail-imap.json
```

## Configuration

| Variable | Used by | Meaning |
|---|---|---|
| `MIGRATA_API_KEY` | all servers | Your API key, from the Migrata Systems dashboard. Server-side only. |
| `MIGRATA_API_BASE` | all servers | Defaults to `https://api.migrata.systems`. Use `https://test.api.migrata.systems` for test, or the mock. |
| `MIGRATA_WEBHOOK_SECRET` | servers | Signing secret configured on your API key (via the API Keys panel or `PUT /v1/webhooks`). |
| `PORT` | servers | Defaults to `3000`. |
| `POLL_SECONDS` | quickstarts | Polling interval. Defaults to `10`. |

## API at a glance

| | |
|---|---|
| Base URL | `https://api.migrata.systems` (all routes start with `/v1`) |
| Auth | `X-Api-Key` header. Scopes: `credentials:validate`, `migrations:create`, `migrations:read` |
| Create | `POST /v1` (mail), `POST /v1/files`, `POST /v1/calendars`, `POST /v1/contacts` |
| Validate | `POST /v1/validate-credentials` (mail), `POST /v1/{files,calendars,contacts}/validate` |
| Read | `GET /v1/{id}`, `GET /v1/bulk-migrations/{id}` |
| OAuth apps | `GET/POST /v1/oauth-apps`, `GET/PUT/DELETE /v1/oauth-apps/{id}`, `sourceOauthAppId` / `destinationOauthAppId` |
| Webhooks API | `GET/PUT/DELETE /v1/webhooks`, `POST /v1/webhooks/test`, `GET /v1/webhooks/deliveries` |
| Statuses | `awaiting_authorization`, `Scheduled`, `Running`, `Completed`, `CompletedWithErrors`, `Failed`, `Cancelled` |
| Rate limits | 60 requests/minute per key, 10/minute on validate routes. `429` when exceeded |
| Webhooks | `webhook.test`, `migration.scheduled`, `.started`, `.progress`, `.completed`, `.failed`, `bulk.progress`, `bulk.completed` |

The [full API reference](https://migrata.systems/api-reference) covers every field, the OAuth provider list, registering your own OAuth app, and webhook retries.

## Security checklist

- Keep the API key on the server. Never commit it, and never put it in browser or mobile code.
- Authenticate your own users on your `/api` routes before they can start a migration. The examples leave this out to stay short.
- Verify webhook signatures against the **raw** request body, before parsing JSON.
- Store delivery ids (`X-MailMigrata-Delivery`) in a database to skip repeats. The examples keep them in memory.
- Do not log passwords or app passwords from request bodies.

## Products

The API powers [MailMigrata](https://mailmigrata.com/?utm_source=github&utm_medium=readme&utm_campaign=api-usage-examples) (email), [FileMigrata](https://filemigrata.com/?utm_source=github&utm_medium=readme&utm_campaign=api-usage-examples) (files), [CalendarMigrata](https://calendarmigrata.com/?utm_source=github&utm_medium=readme&utm_campaign=api-usage-examples) (calendars) and [ContactMigrata](https://contactmigrata.com/?utm_source=github&utm_medium=readme&utm_campaign=api-usage-examples) (contacts), by [Migrata Systems](https://migrata.systems/?utm_source=github&utm_medium=readme&utm_campaign=api-usage-examples).

Questions: support@mailmigrata.com · [Helpdesk](https://migrata.systems/helpdesk)

## License

[MIT](LICENSE)
