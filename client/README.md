# Browser examples

**Never put your Migrata API key in browser code.** Anyone can read it there. Every example in this folder talks to *your* server, and your server holds the key and calls Migrata.

```
Browser  ──POST /api/migrations──▶  Your server  ──X-Api-Key──▶  api.migrata.systems
Browser  ◀──authorization URLs───   Your server  ◀── job ───────
Browser  ──opens consent page (no key)──▶ Google / Microsoft / Dropbox ...
Browser  ──GET /api/migrations/{id}──▶  Your server  ──▶  status
```

Every [server example](../server/) provides these routes, so any client works with any server:

| Route | Body / result |
|---|---|
| `POST /api/migrations` | `{ "kind": "mail" \| "files" \| "calendars" \| "contacts", "request": { ...same body as the API... } }` → the API's response, unchanged |
| `GET /api/migrations/{id}` | the job's status object |

For OAuth accounts (Gmail, Outlook, Google Drive, OneDrive, SharePoint, Dropbox, Box, Zoho, pCloud, Google Workspace, Microsoft 365) the job starts as `awaiting_authorization` with a `sourceAuthorizationUrl` and a `destinationAuthorizationUrl`. Open each in the browser so the account owner can consent. Do not add the API key to those links.

After consent the browser goes to your `returnUrl` origin with `?id=...&status=...` only, or to the Migrata completion page if you sent no `returnUrl`. Each example reads `id` from the query string on load and resumes polling. Register the origin on the API Keys panel before sending `returnUrl`.

| Example | Stack | Run |
|---|---|---|
| [`vanilla-js`](vanilla-js/) | Plain HTML + JavaScript, no build | served by any server, or `python -m http.server` with a proxy |
| [`react`](react/) | React 19 + Vite | `npm install && npm run dev` |
| [`vue`](vue/) | Vue 3 + Vite | `npm install && npm run dev` |
| [`svelte`](svelte/) | Svelte 5 + Vite | `npm install && npm run dev` |
| [`angular`](angular/) | Angular 17+ standalone component and service | copy into your app |
| [`nextjs`](../fullstack/nextjs/) | Next.js App Router, client and server in one app | `npm install && npm run dev` |

The Vite and Angular examples proxy `/api` to `http://127.0.0.1:3000` in development, where a server example is running.
