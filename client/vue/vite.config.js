import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// /api goes to a server example on port 3000, which holds the API key.
export default defineConfig({
  plugins: [vue()],
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});
