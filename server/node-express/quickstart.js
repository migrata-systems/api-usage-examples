// Validate, create and follow one migration.
//   MIGRATA_API_KEY=... node quickstart.js mail ../../requests/mail-imap.json
import { readFile } from "node:fs/promises";
import { KINDS, TERMINAL, validate, createMigration, getMigration } from "./migrata.js";

const [kind, file] = process.argv.slice(2);
if (!KINDS[kind] || !file) {
  console.error("Usage: node quickstart.js <mail|files|calendars|contacts> <request.json>");
  process.exit(2);
}
const request = JSON.parse(await readFile(file, "utf8"));

// 1. Pre-flight. Wrong credentials are the most common reason a job fails.
const check = await validate(kind, request);
for (const side of ["source", "destination"]) {
  const r = check[side];
  if (r) console.log(`${side}: ${r.verified ? "OK" : `FAILED (${r.failureReason})`} ${r.message ?? ""}`);
}

// 2. Create the job.
let job = await createMigration(kind, request);
console.log(`Created ${job.id} (${job.status})`);

// 3. OAuth accounts must consent in a browser. Never send the API key on these links.
if (job.status === "awaiting_authorization") {
  if (job.sourceAuthorizationUrl) console.log("Open to authorize the source:     ", job.sourceAuthorizationUrl);
  if (job.destinationAuthorizationUrl) console.log("Open to authorize the destination:", job.destinationAuthorizationUrl);
}

// 4. Poll (or use webhooks instead, see server.js).
const interval = Number(process.env.POLL_SECONDS || 10) * 1000;
while (!TERMINAL.has(job.status)) {
  await new Promise((r) => setTimeout(r, interval));
  job = await getMigration(job.id);
  const progress = job.totalMessages ? ` ${job.messagesCopied}/${job.totalMessages}` : "";
  console.log(`${new Date().toISOString()} ${job.status}${progress}`);
}
console.log(job.status === "Completed" ? "Done." : `Ended: ${job.status} ${job.error ?? ""}`);
