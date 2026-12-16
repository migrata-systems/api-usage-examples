// Calls go to YOUR server, never to api.migrata.systems: the API key must not reach the browser.
export const TERMINAL = new Set(["Completed", "CompletedWithErrors", "Failed", "Cancelled"]);

async function request(path, init) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Request failed (${res.status})`);
  return body;
}

export const createMigration = (kind, body) =>
  request("/api/migrations", { method: "POST", body: JSON.stringify({ kind, request: body }) });

export const getMigration = (id) => request(`/api/migrations/${encodeURIComponent(id)}`);
