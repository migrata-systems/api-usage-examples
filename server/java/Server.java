import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * JDK-only HTTP server with:
 *   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
 *   GET  /api/migrations/{id}  status for the browser
 *   POST /webhooks/migrata     signed webhook receiver
 *
 * IMPORTANT: in a real app, authenticate your own user on the /api routes and
 * check that they may start a migration. This example leaves that out.
 *
 * The same verifySignature method drops into a Spring Boot @RestController:
 * take the body as byte[] (@RequestBody byte[] body) so it is not re-serialized.
 */
public class Server {
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9_-]{1,100}$");
    private static final Set<String> SEEN = ConcurrentHashMap.newKeySet(); // use a database or cache in production

    public static void main(String[] args) throws IOException {
        MigrataClient api = new MigrataClient();
        String secret = System.getenv().getOrDefault("MIGRATA_WEBHOOK_SECRET", "");
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "3000"));
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());

        server.createContext("/api/migrations", ex -> {
            try (ex) {
                String path = ex.getRequestURI().getRawPath();
                String method = ex.getRequestMethod();
                if (method.equals("POST") && path.equals("/api/migrations")) {
                    Map<String, Object> in;
                    try { in = Json.object(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)); }
                    catch (IllegalArgumentException e) { in = Map.of(); }
                    Object kind = in.get("kind");
                    if (!(kind instanceof String k) || !MigrataClient.KINDS.containsKey(k) || !(in.get("request") instanceof Map<?, ?> req)) {
                        send(ex, 400, "{\"code\":\"invalid_body\",\"message\":\"kind must be mail, files, calendars or contacts.\"}");
                        return;
                    }
                    MigrataClient.Response r = api.raw("POST", MigrataClient.KINDS.get(k)[0], Json.stringify(req));
                    send(ex, r.status(), r.body());
                } else if (method.equals("GET") && path.startsWith("/api/migrations/")) {
                    String id = path.substring("/api/migrations/".length());
                    if (!ID.matcher(id).matches()) {
                        send(ex, 400, "{\"code\":\"invalid_id\",\"message\":\"Bad id.\"}");
                        return;
                    }
                    MigrataClient.Response r = api.raw("GET", "/v1/" + id, null);
                    send(ex, r.status(), r.body());
                } else {
                    send(ex, 404, "{\"code\":\"not_found\"}");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (IOException e) {
                send(ex, 502, "{\"code\":\"upstream_error\",\"message\":\"Could not reach the Migrata API.\"}");
            }
        });

        server.createContext("/webhooks/migrata", ex -> {
            try (ex) {
                if (!ex.getRequestMethod().equals("POST")) { send(ex, 405, ""); return; }
                byte[] raw = ex.getRequestBody().readAllBytes(); // verify the raw bytes, before any JSON parsing
                var h = ex.getRequestHeaders();
                if (!verifySignature(raw, h.getFirst("X-MailMigrata-Timestamp"), h.getFirst("X-MailMigrata-Signature"),
                        secret, System.currentTimeMillis() / 1000)) {
                    send(ex, 401, "");
                    return;
                }
                send(ex, 200, ""); // answer fast; work after
                String delivery = h.getFirst("X-MailMigrata-Delivery");
                if (delivery != null && !SEEN.add(delivery)) return; // retries can repeat a delivery
                Thread.startVirtualThread(() -> handleEvent(Json.object(new String(raw, StandardCharsets.UTF_8))));
            }
        });

        server.start();
        System.out.println("Listening on http://127.0.0.1:" + port);
    }

    /** X-MailMigrata-Signature is sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")). */
    static boolean verifySignature(byte[] body, String timestamp, String signature, String secret, long nowSeconds) {
        if (secret == null || secret.isEmpty() || timestamp == null || signature == null) return false;
        long ts;
        try { ts = Long.parseLong(timestamp); } catch (NumberFormatException e) { return false; }
        if (Math.abs(nowSeconds - ts) > 300) return false; // 5 minute window
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
            String expected = "sha256=" + HexFormat.of().formatHex(mac.doFinal(body));
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII), signature.getBytes(StandardCharsets.US_ASCII));
        } catch (Exception e) {
            return false;
        }
    }

    private static void handleEvent(Map<String, Object> event) {
        Object data = event.get("data");
        Object id = data instanceof Map<?, ?> d ? d.get("id") : null;
        Object status = data instanceof Map<?, ?> d ? d.get("status") : null;
        System.out.println(event.get("event") + " for " + id + ": " + status);
    }

    private static void send(HttpExchange ex, int status, String body) {
        try {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > 0) ex.getResponseHeaders().set("Content-Type", "application/json");
            ex.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
            if (bytes.length > 0) ex.getResponseBody().write(bytes);
        } catch (IOException ignored) {
            // the client went away
        }
    }
}
