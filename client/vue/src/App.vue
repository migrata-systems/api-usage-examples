<script setup>
import { computed, reactive, ref } from "vue";
import { createMigration } from "./api.js";
import { useMigration } from "./useMigration.js";

const form = reactive({
  kind: "files",
  name: "Alice files",
  sourceProvider: "dropbox",
  sourceUser: "alice@example.com",
  destinationProvider: "onedrive",
  destinationUser: "alice@contoso.com",
});

// Back from a consent page with ?id=...&status=... ? Pick the job up again.
const jobId = ref(new URLSearchParams(window.location.search).get("id"));
const busy = ref(false);
const submitError = ref(null);
const { job, error } = useMigration(jobId);

const authLinks = computed(() =>
  job.value?.status === "awaiting_authorization"
    ? [
        ["source", job.value.sourceAuthorizationUrl],
        ["destination", job.value.destinationAuthorizationUrl],
      ].filter(([, url]) => url)
    : [],
);

async function submit() {
  busy.value = true;
  submitError.value = null;
  try {
    const created = await createMigration(form.kind, {
      name: form.name,
      source: { provider: form.sourceProvider, username: form.sourceUser },
      destination: { provider: form.destinationProvider, username: form.destinationUser },
      // returnUrl: window.location.origin,  // after you register this origin on the API Keys panel
    });
    jobId.value = created.id;
    window.history.replaceState(null, "", `?id=${encodeURIComponent(created.id)}`);
  } catch (err) {
    submitError.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main>
    <h1>Start a migration</h1>
    <p class="note">This page talks to your server at <code>/api/migrations</code>. Your server holds the API key.</p>

    <form @submit.prevent="submit">
      <label>Kind
        <select v-model="form.kind">
          <option value="mail">Mailbox</option>
          <option value="files">Files</option>
          <option value="calendars">Calendar</option>
          <option value="contacts">Contacts</option>
        </select>
      </label>
      <label>Job name <input v-model="form.name" required /></label>
      <fieldset>
        <legend>Source</legend>
        <label>Provider <input v-model="form.sourceProvider" required /></label>
        <label>Account <input v-model="form.sourceUser" type="email" required /></label>
      </fieldset>
      <fieldset>
        <legend>Destination</legend>
        <label>Provider <input v-model="form.destinationProvider" required /></label>
        <label>Account <input v-model="form.destinationUser" type="email" required /></label>
      </fieldset>
      <button type="submit" :disabled="busy">{{ busy ? "Creating..." : "Create migration" }}</button>
      <p v-if="submitError" class="error">{{ submitError }}</p>
    </form>

    <section v-if="job" aria-live="polite">
      <h2>{{ job.name ?? "Migration" }} ({{ job.id }})</h2>
      <p>
        Status: <strong>{{ job.status.replaceAll("_", " ") }}</strong>
        <span v-if="job.totalMessages > 0"> {{ job.messagesCopied }} of {{ job.totalMessages }}</span>
      </p>
      <p v-if="job.error || error" class="error">{{ job.error || error }}</p>
      <!-- Consent links carry no API key. The account owner signs in at the provider. -->
      <a v-for="[side, url] in authLinks" :key="side" class="button" :href="url" target="_blank" rel="noopener noreferrer">
        Authorize {{ side }} account
      </a>
    </section>
  </main>
</template>
