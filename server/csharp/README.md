# C# / .NET (ASP.NET Core minimal API)

- `MigrataClient.cs`: a small typed client on `HttpClient`. Retries 429 and 5xx with backoff.
- `Webhooks.cs`: signature verification you can reuse in MVC controllers or Azure Functions.
- `Program.cs`: `quickstart` validates, creates and follows one migration. `serve` runs a server for the [browser examples](../../client/) and a signed webhook receiver.

Targets .NET 10. It also builds on .NET 8 if you change `TargetFramework`.

```bash
export MIGRATA_API_KEY=mm_live_...
dotnet run -- quickstart mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...   # the clientWebhookApiKey on your API key
dotnet run -- serve                 # http://127.0.0.1:3000
```

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
