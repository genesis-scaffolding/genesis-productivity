import os from "node:os";
import { fileURLToPath, URL } from "node:url";

import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

/**
 * The hosts the dev server answers to.
 *
 * Vite refuses a request whose `Host` header is not on this list. The
 * refusal is the defence against DNS rebinding: a web page cannot
 * point a name it owns at the dev machine and read it. The dev
 * instance is meant to be reached by name from the LAN, so the
 * machine's own hostname is allowed, along with the mDNS names that
 * resolve to it. Vite allows `localhost` and every IP address on its
 * own.
 *
 * `VITE_ALLOWED_HOSTS` adds more, comma separated, for the name the
 * LAN happens to use.
 */
const allowedHosts = (() => {
  const hosts = new Set<string>();

  const hostname = os.hostname().trim();
  if (hostname) {
    hosts.add(hostname);
    const short = hostname.split(".")[0];
    if (short) hosts.add(short);
  }
  hosts.add(".local");

  for (const extra of (process.env.VITE_ALLOWED_HOSTS ?? "").split(",")) {
    const value = extra.trim();
    if (value) hosts.add(value);
  }

  return [...hosts];
})();

const apiHost = process.env.API_HOST ?? "127.0.0.1";
const apiPort = process.env.API_PORT ?? "8765";
const apiTarget = `http://${apiHost}:${apiPort}`;

// The build id: the persisted query cache's buster (ADR-060 D2).
// A deploy changes it, and the next cold start drops the previous
// build's persisted store outright. `Date.now()` is the dev-time
// value; the production build stamps the time it was built.
const buildId = `genesis-${Date.now()}`;

export default defineConfig({
  root: "webui",
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
  },
  plugins: [
    react(),
    tailwindcss(),
    // The shell worker (ADR-060 D1, amending ADR-054). The worker
    // source stays at webui/public/sw.js; the plugin injects the
    // precache manifest and builds it. manifest: false keeps the
    // repo's hand-written manifest.webmanifest authoritative,
    // injectRegister: null keeps the manual registration in
    // main.tsx, and devOptions.enabled: false leaves the dev
    // server untouched.
    VitePWA({
      strategies: "injectManifest",
      srcDir: "public",
      filename: "sw.js",
      injectManifest: {
        rollupFormat: "iife",
      },
      manifest: false,
      injectRegister: null,
      devOptions: {
        enabled: false,
      },
    }),
  ],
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
    allowedHosts,
    // The API's own paths. `/api` covers `/api/v1/*` once the version
    // prefix lands; `/health` is the unversioned liveness probe.
    // `/backgrounds` is the app's own background images (ADR-045).
    // `/music` is the app's own music tracks (ADR-049).
    // `changeOrigin: false` keeps the browser's `Host` header, so the
    // cookie's scope and the CSRF `Origin` check see the same origin.
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
      "/health": { target: apiTarget, changeOrigin: false },
      "/backgrounds": { target: apiTarget, changeOrigin: false },
      "/music": { target: apiTarget, changeOrigin: false },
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
