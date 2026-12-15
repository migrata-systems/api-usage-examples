import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// /api goes to a server example on port 3000, which holds the API key.
export default defineConfig({
  plugins: [svelte()],
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});
