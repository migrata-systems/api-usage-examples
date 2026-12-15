# Angular 17+ (standalone component, signals)

Drop-in files for an existing Angular app:

- `src/app/migrations/migration.service.ts`: typed calls to your server, plus the status types.
- `src/app/migrations/start-migration.component.ts`: form, status card and consent links. Polls with RxJS until the job finishes.
- `proxy.conf.json`: sends `/api` to a server example on port 3000 during `ng serve`.

1. Copy `src/app/migrations` into your app.
2. Make sure `provideHttpClient()` is in your `app.config.ts` providers.
3. Add a route, for example `{ path: 'migrate', component: StartMigrationComponent }`.
4. Run with the proxy:

```bash
ng serve --proxy-config proxy.conf.json
```

Uses the built-in control flow (`@if`, `@for`), so it needs Angular 17 or later.

See the [client README](../README.md) for the flow and the routes.
