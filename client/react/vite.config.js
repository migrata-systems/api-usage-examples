import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api goes to a server example on port 3000, which holds the API key.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});
