"use client";
// The browser half. It calls this app's own /api routes, which hold the key.
import { useEffect, useState, type FormEvent } from "react";

type Migration = {
  id: string;
  name?: string;
  status: string;
  sourceAuthorizationUrl?: string;
  destinationAuthorizationUrl?: string;
  totalMessages?: number;
  messagesCopied?: number;
  error?: string | null;
};

const TERMINAL = new Set(["Completed", "CompletedWithErrors", "Failed", "Cancelled"]);

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Request failed (${res.status})`);
  return body as T;
}

export default function Page() {
  const [form, setForm] = useState({
    kind: "files",
    name: "Alice files",
    sourceProvider: "dropbox",
    sourceUser: "alice@example.com",
    destinationProvider: "onedrive",
    destinationUser: "alice@contoso.com",
  });
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Migration | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Back from a consent page with ?id=...&status=... ? Pick the job up again.
  useEffect(() => {
    setJobId(new URLSearchParams(window.location.search).get("id"));
  }, []);

  // Poll every 5 seconds until the job reaches a terminal status.
  useEffect(() => {
    if (!jobId) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await call<Migration>(`/api/migrations/${encodeURIComponent(jobId)}`);
        if (cancelled) return;
        setJob(next);
        setError(null);
        if (!TERMINAL.has(next.status)) timer = setTimeout(tick, 5000);
      } catch (err) {
        if (cancelled) return;
        setError((err as Error).message);
        timer = setTimeout(tick, 15000);
      }
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await call<Migration>("/api/migrations", {
        method: "POST",
        body: JSON.stringify({
          kind: form.kind,
          request: {
            name: form.name,
            source: { provider: form.sourceProvider, username: form.sourceUser },
            destination: { provider: form.destinationProvider, username: form.destinationUser },
            // returnUrl: window.location.origin,  // after you register this origin on the API Keys panel
          },
        }),
      });
      setJob(created);
      setJobId(created.id);
      window.history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = (name: keyof typeof form) => ({
    name,
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  const links = job?.status === "awaiting_authorization"
    ? ([["source", job.sourceAuthorizationUrl], ["destination", job.destinationAuthorizationUrl]] as const).filter(([, u]) => u)
    : [];

  return (
    <main>
      <h1>Start a migration</h1>
      <p className="note">This page calls this app&apos;s own <code>/api/migrations</code> route. The API key stays on the server.</p>
      <form onSubmit={onSubmit}>
        <label>Kind
          <select {...field("kind")}>
            <option value="mail">Mailbox</option>
            <option value="files">Files</option>
            <option value="calendars">Calendar</option>
            <option value="contacts">Contacts</option>
          </select>
        </label>
        <label>Job name <input required {...field("name")} /></label>
        <fieldset>
          <legend>Source</legend>
          <label>Provider <input required {...field("sourceProvider")} /></label>
          <label>Account <input type="email" required {...field("sourceUser")} /></label>
        </fieldset>
        <fieldset>
          <legend>Destination</legend>
          <label>Provider <input required {...field("destinationProvider")} /></label>
          <label>Account <input type="email" required {...field("destinationUser")} /></label>
        </fieldset>
        <button type="submit" disabled={busy}>{busy ? "Creating..." : "Create migration"}</button>
      </form>
      {error && <p className="error">{error}</p>}
      {job && (
        <section aria-live="polite">
          <h2>{job.name ?? "Migration"} ({job.id})</h2>
          <p>
            Status: <strong>{job.status.replaceAll("_", " ")}</strong>{" "}
            {!!job.totalMessages && `${job.messagesCopied} of ${job.totalMessages}`}
          </p>
          {job.error && <p className="error">{job.error}</p>}
          {/* Consent links carry no API key. The account owner signs in at the provider. */}
          {links.map(([side, url]) => (
            <a key={side} className="button" href={url} target="_blank" rel="noopener noreferrer">
              Authorize {side} account
            </a>
          ))}
        </section>
      )}
    </main>
  );
}
