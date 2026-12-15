# Next.js (App Router, TypeScript): client and server in one app

- `lib/migrata.ts`: server-only API helper and webhook signature check.
- `app/api/migrations/route.ts` and `app/api/migrations/[id]/route.ts`: route handlers that add the key on the server.
- `app/api/webhooks/migrata/route.ts`: signed webhook receiver. Uses `after()` to work once the 200 is sent.
- `app/page.tsx`: the client component: form, status and consent links.

```bash
cp .env.example .env.local     # then fill in MIGRATA_API_KEY and MIGRATA_WEBHOOK_SECRET
npm install
npm run dev                    # http://localhost:3000
```

The key has no `NEXT_PUBLIC_` prefix, so Next.js never bundles it into browser code. Keep it that way.

The webhook path here is `/api/webhooks/migrata` (the other servers use `/webhooks/migrata`).

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
