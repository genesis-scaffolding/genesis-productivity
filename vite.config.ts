import { fileURLToPath, URL } from "node:url";

import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

const apiHost = process.env.API_HOST ?? "127.0.0.1";
const apiPort = process.env.API_PORT ?? "8765";
const apiTarget = `http://${apiHost}:${apiPort}`;

export default defineConfig({
  root: "webui",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./webui/src", import.meta.url)),
      // The onboarding wizard's copy: one JSON file, read by Python
      // and by the SPA (ADR-032).
      "@onboarding-copy": fileURLToPath(
        new URL("./src/genesis/onboarding/copy.json", import.meta.url),
      ),
    },
  },
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    // The API's own paths. `/api` covers `/api/v1/*` once the version
    // prefix lands; `/health` is the unversioned liveness probe.
    // `changeOrigin: false` keeps the browser's `Host` header, so the
    // cookie's scope and the CSRF `Origin` check see the same origin.
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
      "/health": { target: apiTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
