# Java (JDK only, no build tool)

- `MigrataClient.java`: a small client on `java.net.http`. Retries 429 and 5xx with backoff.
- `Quickstart.java`: validate, create and follow one migration.
- `Server.java`: a server for the [browser examples](../../client/) and a signed webhook receiver, on the JDK's built-in HTTP server and virtual threads.
- `Json.java`: a tiny JSON helper so nothing needs downloading. Use Jackson or Gson in a real project.

Java 22 or later runs these straight from source. On Java 21, compile first with `javac -d out *.java` and run with `java -cp out Quickstart ...`.

```bash
export MIGRATA_API_KEY=mm_live_...
java Quickstart.java mail ../../requests/mail-imap.json

export MIGRATA_WEBHOOK_SECRET=...   # the clientWebhookApiKey on your API key
java Server.java                    # http://127.0.0.1:3000
```

Using Spring Boot? `verifySignature` in `Server.java` works unchanged in a `@RestController`. Take the body as `@RequestBody byte[]` so it is checked exactly as sent.

Try it with no key against the [local mock](../../tools/): set `MIGRATA_API_BASE=http://127.0.0.1:8787` and any `MIGRATA_API_KEY`.
