// Plain JavaScript client for the /api/migrations routes on your server.
const TERMINAL = new Set(["Completed", "CompletedWithErrors", "Failed", "Cancelled"]);
const $ = (id) => document.getElementById(id);
let timer = null;

async function api(path, init) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Request failed (${res.status})`);
  return body;
}

function render(job) {
  $("job").hidden = false;
  $("job-title").textContent = `${job.name ?? "Migration"} (${job.id})`;
  $("job-status").textContent = job.status.replaceAll("_", " ");
  $("job-progress").textContent = job.totalMessages ? `${job.messagesCopied} of ${job.totalMessages}` : "";
  $("job-error").hidden = !job.error;
  $("job-error").textContent = job.error ?? "";

  // OAuth consent links. They carry no API key; the account owner signs in at the provider.
  const auth = $("auth");
  auth.replaceChildren();
  if (job.status === "awaiting_authorization") {
    for (const [side, url] of [["source", job.sourceAuthorizationUrl], ["destination", job.destinationAuthorizationUrl]]) {
      if (!url) continue;
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "button";
      a.textContent = `Authorize ${side} account`;
      auth.append(a);
    }
  }
}

function follow(id) {
  clearTimeout(timer);
  const history = new URL(location.href);
  history.searchParams.set("id", id);
  window.history.replaceState(null, "", history);

  const tick = async () => {
    try {
      const job = await api(`/api/migrations/${encodeURIComponent(id)}`);
      render(job);
      if (!TERMINAL.has(job.status)) timer = setTimeout(tick, 5000);
    } catch (err) {
      $("job-error").hidden = false;
      $("job-error").textContent = err.message;
      timer = setTimeout(tick, 15000);
    }
  };
  tick();
}

$("create").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  const button = e.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    const job = await api("/api/migrations", {
      method: "POST",
      body: JSON.stringify({
        kind: f.get("kind"),
        request: {
          name: f.get("name"),
          source: { provider: f.get("sourceProvider"), username: f.get("sourceUser") },
          destination: { provider: f.get("destinationProvider"), username: f.get("destinationUser") },
          // returnUrl: location.origin,  // after you register this origin on the API Keys panel
        },
      }),
    });
    render(job);
    follow(job.id);
  } catch (err) {
    alert(err.message);
  } finally {
    button.disabled = false;
  }
});

// Back from the consent page with ?id=...&status=... ? Pick the job up again.
const returned = new URLSearchParams(location.search).get("id");
if (returned) follow(returned);
