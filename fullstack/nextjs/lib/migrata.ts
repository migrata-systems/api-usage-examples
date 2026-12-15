// Server-only Migrata Systems API helpers. Import this only from route handlers or
// server components: the API key must never reach the browser.
import crypto from "node:crypto";

export const KINDS = {
  mail: "/v1",
  files: "/v1/files",
  calendars: "/v1/calendars",
  contacts: "/v1/contacts",
} as const;

export type Kind = keyof typeof KINDS;

export const isKind = (k: unknown): k is Kind => typeof k === "string" && Object.hasOwn(KINDS, k);

const base = () => (process.env.MIGRATA_API_BASE || "https://api.migrata.systems").replace(/\/$/, "");

/** One request to the API. Passes the status and body through unchanged. */
export async function migrata(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
  const key = process.env.MIGRATA_API_KEY;
  if (!key) throw new Error("Set MIGRATA_API_KEY in .env.local.");
  const res = await fetch(base() + path, {
    method,
    headers: { "X-Api-Key": key, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
}

/** X-MailMigrata-Signature is sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")). */
export function verifySignature(raw: Buffer, timestamp: string | null, signature: string | null, secret: string | undefined): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false; // 5 minute window
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
