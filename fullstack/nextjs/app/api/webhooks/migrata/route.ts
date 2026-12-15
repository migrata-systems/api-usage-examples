// POST /api/webhooks/migrata  signed webhook receiver.
// Set this URL (on your public https domain) as the webhook URL on your API key.
import { after } from "next/server";
import { verifySignature } from "@/lib/migrata";

const seen = new Set<string>(); // use a database or cache in production

export async function POST(req: Request) {
  const raw = Buffer.from(await req.arrayBuffer()); // verify the raw bytes, before any JSON parsing
  const ok = verifySignature(
    raw,
    req.headers.get("X-MailMigrata-Timestamp"),
    req.headers.get("X-MailMigrata-Signature"),
    process.env.MIGRATA_WEBHOOK_SECRET,
  );
  if (!ok) return new Response(null, { status: 401 });

  const delivery = req.headers.get("X-MailMigrata-Delivery");
  if (delivery && seen.has(delivery)) return new Response(null, { status: 200 }); // retries can repeat a delivery
  if (delivery) seen.add(delivery);

  const event = JSON.parse(raw.toString("utf8"));
  after(() => {
    // runs after the 200 is sent: answer fast, work after
    console.log(`${event.event} for ${event.data?.id}: ${event.data?.status}`);
  });
  return new Response(null, { status: 200 });
}
