<script>
  import { createMigration, getMigration, TERMINAL } from "./api.js";

  let form = $state({
    kind: "files",
    name: "Alice files",
    sourceProvider: "dropbox",
    sourceUser: "alice@example.com",
    destinationProvider: "onedrive",
    destinationUser: "alice@contoso.com",
  });

  // Back from a consent page with ?id=...&status=... ? Pick the job up again.
  let jobId = $state(new URLSearchParams(window.location.search).get("id"));
  let job = $state(null);
  let error = $state(null);
  let busy = $state(false);
  let submitError = $state(null);

  // Poll the job every 5 seconds until it reaches a terminal status.
  $effect(() => {
    const id = jobId;
    if (!id) return;
    let timer;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getMigration(id);
        if (cancelled) return;
        job = next;
        error = null;
        if (!TERMINAL.has(next.status)) timer = setTimeout(tick, 5000);
      } catch (err) {
        if (cancelled) return;
        error = err.message;
        timer = setTimeout(tick, 15000);
      }
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });

  let authLinks = $derived(
    job?.status === "awaiting_authorization"
      ? [
          ["source", job.sourceAuthorizationUrl],
          ["destination", job.destinationAuthorizationUrl],
        ].filter(([, url]) => url)
      : [],
  );

  async function submit(event) {
    event.preventDefault();
    busy = true;
    submitError = null;
    try {
      const created = await createMigration(form.kind, {
        name: form.name,
        source: { provider: form.sourceProvider, username: form.sourceUser },
        destination: { provider: form.destinationProvider, username: form.destinationUser },
        // returnUrl: window.location.origin,  // after you register this origin on the API Keys panel
      });
      jobId = created.id;
      window.history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      submitError = err.message;
    } finally {
      busy = false;
    }
  }
</script>

<main>
  <h1>Start a migration</h1>
  <p class="note">This page talks to your server at <code>/api/migrations</code>. Your server holds the API key.</p>

  <form onsubmit={submit}>
    <label>Kind
      <select bind:value={form.kind}>
        <option value="mail">Mailbox</option>
        <option value="files">Files</option>
        <option value="calendars">Calendar</option>
        <option value="contacts">Contacts</option>
      </select>
    </label>
    <label>Job name <input bind:value={form.name} required /></label>
    <fieldset>
      <legend>Source</legend>
      <label>Provider <input bind:value={form.sourceProvider} required /></label>
      <label>Account <input bind:value={form.sourceUser} type="email" required /></label>
    </fieldset>
    <fieldset>
      <legend>Destination</legend>
      <label>Provider <input bind:value={form.destinationProvider} required /></label>
      <label>Account <input bind:value={form.destinationUser} type="email" required /></label>
    </fieldset>
    <button type="submit" disabled={busy}>{busy ? "Creating..." : "Create migration"}</button>
    {#if submitError}<p class="error">{submitError}</p>{/if}
  </form>

  {#if job}
    <section aria-live="polite">
      <h2>{job.name ?? "Migration"} ({job.id})</h2>
      <p>
        Status: <strong>{job.status.replaceAll("_", " ")}</strong>
        {#if job.totalMessages > 0}{job.messagesCopied} of {job.totalMessages}{/if}
      </p>
      {#if job.error || error}<p class="error">{job.error || error}</p>{/if}
      <!-- Consent links carry no API key. The account owner signs in at the provider. -->
      {#each authLinks as [side, url] (side)}
        <a class="button" href={url} target="_blank" rel="noopener noreferrer">Authorize {side} account</a>
      {/each}
    </section>
  {/if}
</main>
