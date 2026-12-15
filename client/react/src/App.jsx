import { useState } from "react";
import { createMigration } from "./api.js";
import { useMigration } from "./useMigration.js";

// Back from a consent page with ?id=...&status=... ? Pick the job up again.
const returnedId = new URLSearchParams(window.location.search).get("id");

export default function App() {
  const [form, setForm] = useState({
    kind: "files",
    name: "Alice files",
    sourceProvider: "dropbox",
    sourceUser: "alice@example.com",
    destinationProvider: "onedrive",
    destinationUser: "alice@contoso.com",
  });
  const [jobId, setJobId] = useState(returnedId);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const { job, error } = useMigration(jobId);

  const field = (name) => ({
    name,
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setSubmitError(null);
    try {
      const created = await createMigration(form.kind, {
        name: form.name,
        source: { provider: form.sourceProvider, username: form.sourceUser },
        destination: { provider: form.destinationProvider, username: form.destinationUser },
        // returnUrl: window.location.origin,  // after you register this origin on the API Keys panel
      });
      setJobId(created.id);
      window.history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Start a migration</h1>
      <p className="note">This page talks to your server at <code>/api/migrations</code>. Your server holds the API key.</p>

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
        {submitError && <p className="error">{submitError}</p>}
      </form>

      {job && <JobCard job={job} error={error} />}
    </main>
  );
}

function JobCard({ job, error }) {
  const links = [
    ["source", job.sourceAuthorizationUrl],
    ["destination", job.destinationAuthorizationUrl],
  ].filter(([, url]) => url && job.status === "awaiting_authorization");

  return (
    <section aria-live="polite">
      <h2>{job.name ?? "Migration"} ({job.id})</h2>
      <p>
        Status: <strong>{job.status.replaceAll("_", " ")}</strong>{" "}
        {job.totalMessages > 0 && `${job.messagesCopied} of ${job.totalMessages}`}
      </p>
      {(job.error || error) && <p className="error">{job.error || error}</p>}
      {/* Consent links carry no API key. The account owner signs in at the provider. */}
      {links.map(([side, url]) => (
        <a key={side} className="button" href={url} target="_blank" rel="noopener noreferrer">
          Authorize {side} account
        </a>
      ))}
    </section>
  );
}
