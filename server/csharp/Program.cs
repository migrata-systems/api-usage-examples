// dotnet run -- quickstart <mail|files|calendars|contacts> <request.json>
// dotnet run -- serve
using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MigrataExample;

if (args is ["quickstart", var kind, var file]) return await Quickstart(kind, file);
if (args is ["serve", ..]) { Serve(); return 0; }
Console.Error.WriteLine("Usage: dotnet run -- quickstart <mail|files|calendars|contacts> <request.json>\n       dotnet run -- serve");
return 2;

static async Task<int> Quickstart(string kind, string file)
{
    if (!MigrataClient.Kinds.ContainsKey(kind)) { Console.Error.WriteLine($"Unknown kind {kind}"); return 2; }
    var request = JsonNode.Parse(await File.ReadAllTextAsync(file))!.AsObject();
    var api = new MigrataClient(MigrataClient.CreateHttpClient());

    // 1. Pre-flight. Wrong credentials are the most common reason a job fails.
    var check = await api.ValidateAsync(kind, request);
    foreach (var (name, side) in new[] { ("source", check.Source), ("destination", check.Destination) })
        if (side is not null)
            Console.WriteLine($"{name}: {(side.Verified ? "OK" : $"FAILED ({side.FailureReason})")} {side.Message}");

    // 2. Create the job.
    var job = await api.CreateAsync(kind, request);
    Console.WriteLine($"Created {job.Id} ({job.Status})");

    // 3. OAuth accounts must consent in a browser. Never send the API key on these links.
    if (job.Status == "awaiting_authorization")
    {
        if (job.SourceAuthorizationUrl is { } s) Console.WriteLine($"Open to authorize the source:      {s}");
        if (job.DestinationAuthorizationUrl is { } d) Console.WriteLine($"Open to authorize the destination: {d}");
    }

    // 4. Poll (or use webhooks instead, see Serve below).
    var interval = TimeSpan.FromSeconds(double.TryParse(Environment.GetEnvironmentVariable("POLL_SECONDS"),
        System.Globalization.CultureInfo.InvariantCulture, out var secs) ? secs : 10);
    while (!MigrataClient.Terminal.Contains(job.Status))
    {
        await Task.Delay(interval);
        job = await api.GetAsync(job.Id);
        var progress = job.TotalMessages > 0 ? $" {job.MessagesCopied}/{job.TotalMessages}" : "";
        Console.WriteLine($"{DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ} {job.Status}{progress}");
    }
    Console.WriteLine(job.Status == "Completed" ? "Done." : $"Ended: {job.Status} {job.Error}");
    return job.Status == "Completed" ? 0 : 1;
}

// Minimal API server with:
//   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
//   GET  /api/migrations/{id}  status for the browser
//   POST /webhooks/migrata     signed webhook receiver
// IMPORTANT: in a real app, authenticate your own user on the /api routes and
// check that they may start a migration. This example leaves that out.
static void Serve()
{
    var builder = WebApplication.CreateBuilder();
    builder.WebHost.UseUrls($"http://127.0.0.1:{Environment.GetEnvironmentVariable("PORT") ?? "3000"}");
    builder.Services.AddSingleton(_ => new MigrataClient(MigrataClient.CreateHttpClient()));
    var app = builder.Build();
    var secret = Environment.GetEnvironmentVariable("MIGRATA_WEBHOOK_SECRET");
    var seen = new ConcurrentDictionary<string, bool>(); // use a database or cache in production
    var id = new Regex("^[A-Za-z0-9_-]{1,100}$");

    app.MapPost("/api/migrations", async (JsonObject? body, MigrataClient api) =>
    {
        var kind = (string?)body?["kind"];
        if (kind is null || !MigrataClient.Kinds.TryGetValue(kind, out var k) || body!["request"] is not JsonObject request)
            return Results.Json(new { code = "invalid_body", message = "kind must be mail, files, calendars or contacts." }, statusCode: 400);
        var (status, text) = await api.RawAsync(HttpMethod.Post, k.Path, request.DeepClone());
        return Results.Content(text, "application/json", statusCode: (int)status);
    });

    app.MapGet("/api/migrations/{jobId}", async (string jobId, MigrataClient api) =>
    {
        if (!id.IsMatch(jobId)) return Results.Json(new { code = "invalid_id", message = "Bad id." }, statusCode: 400);
        var (status, text) = await api.RawAsync(HttpMethod.Get, "/v1/" + jobId);
        return Results.Content(text, "application/json", statusCode: (int)status);
    });

    app.MapPost("/webhooks/migrata", async (HttpRequest req, ILogger<MigrataClient> log) =>
    {
        using var buffer = new MemoryStream();
        await req.Body.CopyToAsync(buffer); // verify the raw bytes, before any JSON parsing
        var raw = buffer.ToArray();
        if (!Webhooks.VerifySignature(raw, req.Headers["X-MailMigrata-Timestamp"], req.Headers["X-MailMigrata-Signature"],
                secret, DateTimeOffset.UtcNow))
            return Results.Unauthorized();

        var delivery = req.Headers["X-MailMigrata-Delivery"].ToString();
        if (delivery.Length > 0 && !seen.TryAdd(delivery, true)) return Results.Ok(); // retries can repeat a delivery

        _ = Task.Run(() => // answer fast; work after
        {
            using var doc = JsonDocument.Parse(raw);
            var evt = doc.RootElement.GetProperty("event").GetString();
            var data = doc.RootElement.GetProperty("data");
            var jobId = data.TryGetProperty("id", out var i) ? i.GetString() : null;
            log.LogInformation("{Event} for {Id}", evt, jobId);
        });
        return Results.Ok();
    });

    app.Run();
}
