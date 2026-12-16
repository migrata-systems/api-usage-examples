import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * A small Migrata Systems API client on java.net.http (Java 11+).
 * Keep the API key on the server. Never ship it to a browser or mobile app.
 */
final class MigrataClient {
    /** kind -> {create path, validate path} */
    static final Map<String, String[]> KINDS = Map.of(
            "mail", new String[] {"/v1", "/v1/validate-credentials"},
            "files", new String[] {"/v1/files", "/v1/files/validate"},
            "calendars", new String[] {"/v1/calendars", "/v1/calendars/validate"},
            "contacts", new String[] {"/v1/contacts", "/v1/contacts/validate"});

    /** Statuses after which a job will not change again. */
    static final Set<String> TERMINAL = Set.of("Completed", "CompletedWithErrors", "Failed", "Cancelled");

    record Response(int status, String body) {}

    static final class MigrataException extends RuntimeException {
        final int status;
        final String body;
        MigrataException(int status, String body) {
            super("Migrata API " + status + ": " + body);
            this.status = status;
            this.body = body;
        }
    }

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    private final String base;
    private final String key;

    MigrataClient() {
        this.key = System.getenv("MIGRATA_API_KEY");
        if (key == null || key.isBlank()) throw new IllegalStateException("Set MIGRATA_API_KEY.");
        String b = System.getenv().getOrDefault("MIGRATA_API_BASE", "https://api.migrata.systems");
        this.base = b.replaceAll("/+$", "");
    }

    /** One request. Returns status and body without throwing on an HTTP error. */
    Response raw(String method, String path, String jsonBody) throws IOException, InterruptedException {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(base + path))
                .timeout(Duration.ofSeconds(30))
                .header("X-Api-Key", key);
        if (jsonBody != null) {
            req.header("Content-Type", "application/json")
               .method(method, HttpRequest.BodyPublishers.ofString(jsonBody, StandardCharsets.UTF_8));
        } else {
            req.method(method, HttpRequest.BodyPublishers.noBody());
        }
        HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        return new Response(res.statusCode(), res.body());
    }

    /** Retries 429 and 5xx with exponential backoff, throws MigrataException on other errors. */
    Map<String, Object> call(String method, String path, Map<String, Object> body) throws IOException, InterruptedException {
        String json = body == null ? null : Json.stringify(body);
        for (int attempt = 0; ; attempt++) {
            Response r = raw(method, path, json);
            if (r.status() < 400) return r.body().isEmpty() ? Map.of() : Json.object(r.body());
            if ((r.status() == 429 || r.status() >= 500) && attempt < 4) {
                Thread.sleep(1000L << attempt);
                continue;
            }
            throw new MigrataException(r.status(), r.body());
        }
    }

    Map<String, Object> validate(String kind, Map<String, Object> request) throws IOException, InterruptedException {
        Map<String, Object> sides = new LinkedHashMap<>();
        for (String side : new String[] {"source", "destination"})
            if (request.containsKey(side)) sides.put(side, request.get(side));
        return call("POST", KINDS.get(kind)[1], sides);
    }

    Map<String, Object> create(String kind, Map<String, Object> request) throws IOException, InterruptedException {
        return call("POST", KINDS.get(kind)[0], request);
    }

    Map<String, Object> get(String id) throws IOException, InterruptedException {
        return call("GET", "/v1/" + URLEncoder.encode(id, StandardCharsets.UTF_8), null);
    }
}
