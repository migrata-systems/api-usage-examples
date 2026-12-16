// A small Migrata Systems API client for Node.js 18+ (uses the built-in fetch).
// Keep the API key on the server. Never ship it to a browser or mobile app.

const BASE = (process.env.MIGRATA_API_BASE || "https://api.migrata.systems").replace(/\/$/, "");
const KEY = process.env.MIGRATA_API_KEY;

/** Path for each kind of job: create is POST {path}, validate is POST {validatePath}. */
export const KINDS = {
  mail: { path: "/v1", validatePath: "/v1/validate-credentials" },
  files: { path: "/v1/files", validatePath: "/v1/files/validate" },
  calendars: { path: "/v1/calendars", validatePath: "/v1/calendars/validate" },
  contacts: { path: "/v1/contacts", validatePath: "/v1/contacts/validate" },
};

/** Statuses after which a job will not change again. */
export const TERMINAL = new Set(["Completed", "CompletedWithErrors", "Failed", "Cancelled"]);

export class MigrataError extends Error {
  constructor(status, body) {
    super(`Migrata API ${status}: ${body?.message ?? body?.code ?? "request failed"}`);
    this.status = status;
    this.body = body; // { code, message, details } when the API sends one
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Raw call: returns { status, body } and never throws on an HTTP error. */
export async function raw(method, path, body) {
  if (!KEY) throw new Error("Set MIGRATA_API_KEY.");
  const res = await fetch(BASE + path, {
    method,
    headers: { "X-Api-Key": KEY, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { message: text }; }
  return { status: res.status, body: parsed };
}

/** Call with retries on 429 and 5xx (exponential backoff), throwing on other errors. */
export async function call(method, path, body, { retries = 4 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await raw(method, path, body);
    if (res.status < 400) return res.body;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= retries) throw new MigrataError(res.status, res.body);
    await sleep(1000 * 2 ** attempt);
  }
}

export const validate = (kind, { source, destination }) =>
  call("POST", KINDS[kind].validatePath, { source, destination });

export const createMigration = (kind, request) => call("POST", KINDS[kind].path, request);

export const getMigration = (id) => call("GET", `/v1/${encodeURIComponent(id)}`);

export const getBulkMigration = (id) => call("GET", `/v1/bulk-migrations/${encodeURIComponent(id)}`);
