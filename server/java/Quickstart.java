import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;

/**
 * Validate, create and follow one migration.
 *   java Quickstart.java mail ../../requests/mail-imap.json      (Java 22+)
 */
public class Quickstart {
    public static void main(String[] args) throws Exception {
        if (args.length != 2 || !MigrataClient.KINDS.containsKey(args[0])) {
            System.err.println("Usage: java Quickstart.java <mail|files|calendars|contacts> <request.json>");
            System.exit(2);
        }
        String kind = args[0];
        Map<String, Object> request = Json.object(Files.readString(Path.of(args[1])));
        MigrataClient api = new MigrataClient();

        // 1. Pre-flight. Wrong credentials are the most common reason a job fails.
        Map<String, Object> check = api.validate(kind, request);
        for (String side : new String[] {"source", "destination"}) {
            if (check.get(side) instanceof Map<?, ?> r) {
                boolean ok = Boolean.TRUE.equals(r.get("verified"));
                System.out.println(side + ": " + (ok ? "OK" : "FAILED (" + r.get("failureReason") + ")") + " " + r.get("message"));
            }
        }

        // 2. Create the job.
        Map<String, Object> job = api.create(kind, request);
        System.out.println("Created " + job.get("id") + " (" + job.get("status") + ")");

        // 3. OAuth accounts must consent in a browser. Never send the API key on these links.
        if ("awaiting_authorization".equals(job.get("status"))) {
            if (job.get("sourceAuthorizationUrl") != null)
                System.out.println("Open to authorize the source:      " + job.get("sourceAuthorizationUrl"));
            if (job.get("destinationAuthorizationUrl") != null)
                System.out.println("Open to authorize the destination: " + job.get("destinationAuthorizationUrl"));
        }

        // 4. Poll (or use webhooks instead, see Server.java).
        long intervalMs = (long) (Double.parseDouble(System.getenv().getOrDefault("POLL_SECONDS", "10")) * 1000);
        while (!MigrataClient.TERMINAL.contains(String.valueOf(job.get("status")))) {
            Thread.sleep(intervalMs);
            job = api.get(String.valueOf(job.get("id")));
            Object total = job.get("totalMessages");
            String progress = total instanceof Number n && n.longValue() > 0 ? " " + job.get("messagesCopied") + "/" + total : "";
            System.out.println(Instant.now().truncatedTo(ChronoUnit.SECONDS) + " " + job.get("status") + progress);
        }
        System.out.println("Completed".equals(job.get("status")) ? "Done." : "Ended: " + job.get("status") + " " + job.get("error"));
    }
}
