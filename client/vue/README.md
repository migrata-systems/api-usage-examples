# Vue 3 + Vite

A form that creates a migration through your server, shows the OAuth consent links, and polls status with a `useMigration` composable.

```bash
# start a server example on port 3000 first, e.g. ../../server/node-express
npm install
npm run dev        # http://localhost:5173, /api is proxied to http://127.0.0.1:3000
```

- `src/api.js`: the two calls to your server.
- `src/useMigration.js`: polling composable that stops at `Completed`, `CompletedWithErrors`, `Failed` or `Cancelled`.
- `src/App.vue`: form, status card and consent links.

See the [client README](../README.md) for the flow and the routes.
