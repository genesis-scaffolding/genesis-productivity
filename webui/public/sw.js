/**
 * The service worker of the PWA (ADR-054, amended by ADR-060).
 *
 * It owns two things: the display path the notifications go
 * through (`registration.showNotification`, the one path that
 * works on iPhone and desktop alike), and the app shell cache.
 * The shell cache precaches the build's assets and serves the
 * navigation fallback; it never touches `/api/*`, which is the
 * query cache's business (ADR-060 D4). The replay of queued
 * writes runs from the page, not from here (ADR-060 D5).
 *
 * The precache manifest is injected by `vite-plugin-pwa` in
 * `injectManifest` mode. The injection point appears exactly
 * once, and it is read defensively: in the dev instance Vite
 * serves this file raw, so `self.__WB_MANIFEST` is undefined
 * and the precache list is empty, which is today's behaviour.
 * The built worker is a classic script (`rollupFormat: "iife"`),
 * so the manual registration in `main.tsx` accepts it.
 */

const PRECACHE = self.__WB_MANIFEST ?? [];
const PRECACHE_URLS = PRECACHE.map((entry) => (typeof entry === "string" ? entry : entry.url));

// The versioned bucket name carries the precache's own identity:
// a small hash of the manifest's URLs. When the manifest changes,
// the bucket changes, and `activate` drops the old one. In dev
// the manifest is empty, so the bucket is the fixed dev name.
function hashOf(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return String(hash >>> 0);
}
const CACHE_NAME = `genesis-shell-${PRECACHE_URLS.length === 0 ? "dev" : hashOf(PRECACHE_URLS.join("\n"))}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("genesis-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // The API is never intercepted: the query cache holds the data.
  if (url.pathname.startsWith("/api/") || url.pathname === "/health") return;

  if (request.mode === "navigate") {
    // Navigations are network-first: a deploy is seen on the next
    // navigation. The cached index.html is the offline fallback.
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("index.html", { ignoreSearch: true }).then((cached) => cached ?? Response.error()),
      ),
    );
    return;
  }

  // The precached assets are cache-first: the build's hashed
  // assets are immutable, and a cached copy is the right answer
  // offline. Anything else passes through to the network.
  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname).then((cached) => cached ?? fetch(request)),
    );
  }
});

/**
 * A notification was tapped: focus the app's open window, or open
 * the focus page in a new one. The tap leads to `/focus`, the page
 * the session lives on (ADR-044).
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) return client.focus();
        }
        return self.clients.openWindow("/focus");
      }),
  );
});