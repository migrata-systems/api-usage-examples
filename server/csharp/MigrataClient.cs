// A small Migrata Systems API client for .NET 8+ (HttpClient + System.Text.Json).
// Keep the API key on the server. Never ship it to a browser or mobile app.
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MigrataExample;

public sealed record Kind(string Path, string ValidatePath);

public sealed record Migration(
    string Id, string? Kind, string Name, string Status, string? StatusMessage,
    string? SourceAuthorizationUrl, string? DestinationAuthorizationUrl,
    long TotalMessages, long MessagesCopied, long TotalSizeBytes, long? SizeBytesCopied,
    DateTimeOffset? CreatedAt, DateTimeOffset? StartAt, DateTimeOffset? StartedAt,
    DateTimeOffset? CompletedAt, string? Error);

public sealed record SideCheck(bool Verified, string? ProviderName, string? FailureReason, string? Message);

public sealed record Validation(SideCheck? Source, SideCheck? Destination);

public sealed class MigrataException(HttpStatusCode status, string? code, string? message)
    : Exception($"Migrata API {(int)status}: {code} {message}")
{
    public HttpStatusCode Status { get; } = status;
    public string? Code { get; } = code;
}

public sealed class MigrataClient
{
    public static readonly IReadOnlyDictionary<string, Kind> Kinds = new Dictionary<string, Kind>
    {
        ["mail"] = new("/v1", "/v1/validate-credentials"),
        ["files"] = new("/v1/files", "/v1/files/validate"),
        ["calendars"] = new("/v1/calendars", "/v1/calendars/validate"),
        ["contacts"] = new("/v1/contacts", "/v1/contacts/validate"),
    };

    public static readonly ISet<string> Terminal = new HashSet<string> { "Completed", "CompletedWithErrors", "Failed", "Cancelled" };

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _http;

    public MigrataClient(HttpClient http) => _http = http;

    /// <summary>Builds an HttpClient from MIGRATA_API_KEY and MIGRATA_API_BASE.</summary>
    public static HttpClient CreateHttpClient()
    {
        var key = Environment.GetEnvironmentVariable("MIGRATA_API_KEY")
            ?? throw new InvalidOperationException("Set MIGRATA_API_KEY.");
        var baseUrl = Environment.GetEnvironmentVariable("MIGRATA_API_BASE") ?? "https://api.migrata.systems";
        var http = new HttpClient { BaseAddress = new Uri(baseUrl.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(30) };
        http.DefaultRequestHeaders.Add("X-Api-Key", key);
        return http;
    }

    /// <summary>One request. Returns the status and raw JSON without throwing on an HTTP error.</summary>
    public async Task<(HttpStatusCode Status, string Body)> RawAsync(HttpMethod method, string path, JsonNode? body = null, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(method, path.TrimStart('/'));
        if (body is not null) req.Content = new StringContent(body.ToJsonString(Json), Encoding.UTF8, "application/json");
        using var res = await _http.SendAsync(req, ct);
        return (res.StatusCode, await res.Content.ReadAsStringAsync(ct));
    }

    /// <summary>Retries 429 and 5xx with exponential backoff, throws on other errors.</summary>
    public async Task<T> CallAsync<T>(HttpMethod method, string path, JsonNode? body = null, CancellationToken ct = default)
    {
        for (var attempt = 0; ; attempt++)
        {
            var (status, text) = await RawAsync(method, path, body?.DeepClone(), ct);
            if ((int)status < 400) return JsonSerializer.Deserialize<T>(text, Json)!;
            if ((status == HttpStatusCode.TooManyRequests || (int)status >= 500) && attempt < 4)
            {
                await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
                continue;
            }
            string? code = null, message = null;
            try
            {
                var err = JsonNode.Parse(text);
                code = (string?)err?["code"];
                message = (string?)err?["message"];
            }
            catch (JsonException) { }
            throw new MigrataException(status, code, message);
        }
    }

    public Task<Validation> ValidateAsync(string kind, JsonObject request, CancellationToken ct = default)
    {
        var sides = new JsonObject();
        foreach (var side in new[] { "source", "destination" })
            if (request[side] is { } v) sides[side] = v.DeepClone();
        return CallAsync<Validation>(HttpMethod.Post, Kinds[kind].ValidatePath, sides, ct);
    }

    public Task<Migration> CreateAsync(string kind, JsonObject request, CancellationToken ct = default)
        => CallAsync<Migration>(HttpMethod.Post, Kinds[kind].Path, request, ct);

    public Task<Migration> GetAsync(string id, CancellationToken ct = default)
        => CallAsync<Migration>(HttpMethod.Get, "/v1/" + Uri.EscapeDataString(id), null, ct);
}
