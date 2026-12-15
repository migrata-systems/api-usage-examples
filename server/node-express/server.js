// Express server with:
//   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
//   GET  /api/migrations/:id   status for the browser
//   POST /webhooks/migrata     signed webhook receiver
//
//   MIGRATA_API_KEY=... MIGRATA_WEBHOOK_SECRET=... node server.js
import crypto from "node:crypto";
import express from "express";
import { KINDS, raw } from "./migrata.js";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const WEBHOOK_SECRET = process.env.MIGRATA_WEBHOOK_SECRET || "";
const ID = /^[A-Za-z0-9_-]{1,100}$/;

// IMPORTANT: in a real app, authenticate your own user on the /api routes and
// check that they may start a migration. This example leaves that out.

app.post("/api/migrations", express.json({ limit: "100kb" }), async (req, res, next) => {
  try {
    const { kind, request } = req.body ?? {};
    if (!Object.hasOwn(KINDS, kind) || typeof request !== "object" || request === null) {
      return res.status(400).json({ code: "invalid_body", message: "kind must be mail, files, calendars or contacts." });
    }
    const out = await raw("POST", KINDS[kind].path, request);
    res.status(out.status).json(out.body);
  } catch (err) { next(err); }
});

app.get("/api/migrations/:id", async (req, res, next) => {
  try {
    if (!ID.test(req.params.id)) return res.status(400).json({ code: "invalid_id", message: "Bad id." });
    const out = await raw("GET", `/v1/${req.params.id}`);
    res.status(out.status).json(out.body);
  } catch (err) { next(err); }
});

// --- Webhooks ---------------------------------------------------------------
// Verify against the raw bytes, so use express.raw here, not express.json.
const seen = new Set(); // use a database or cache in production

export function verifySignature(rawBody, timestamp, signature, secret, now = Date.now() / 1000) {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 300) return false; // 5 minute window
  const expected = "sha256=" + crypto.createHmac("sha256", secret)
    .update(`${timestamp}.`).update(rawBody).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post("/webhooks/migrata", express.raw({ type: "*/*", limit: "1mb" }), (req, res) => {
  const ok = verifySignature(
    req.body,
    req.get("X-MailMigrata-Timestamp"),
    req.get("X-MailMigrata-Signature"),
    WEBHOOK_SECRET,
  );
  if (!ok) return res.sendStatus(401);

  const delivery = req.get("X-MailMigrata-Delivery");
  res.sendStatus(200); // answer fast; work after
  if (delivery && seen.has(delivery)) return; // retries can repeat a delivery
  if (delivery) seen.add(delivery);

  const event = JSON.parse(req.body.toString("utf8"));
  setImmediate(() => handleEvent(event));
});

function handleEvent(event) {
  const job = event.data ?? {};
  switch (event.event) {
    case "migration.completed": console.log(`Job ${job.id} completed`); break;
    case "migration.failed": console.log(`Job ${job.id} failed: ${job.error}`); break;
    default: console.log(`${event.event} for ${job.id}: ${job.status}`);
  }
}

// Optional: serve the plain JavaScript client from the same origin.
//   STATIC_DIR=../../client/vanilla-js node server.js
if (process.env.STATIC_DIR) app.use(express.static(process.env.STATIC_DIR));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(502).json({ code: "upstream_error", message: "Could not reach the Migrata API." });
});

app.listen(PORT, "127.0.0.1", () => console.log(`Listening on http://127.0.0.1:${PORT}`));
