import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";

import { AppProviders } from "./providers";
import { startOutboxEngine } from "./api/outbox-queue";
import { queryClient, startPersistence } from "./query-client";
import { router } from "./router";
import "./styles/index.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("#root is missing from index.html");
}

// The persisted query cache is restored before the first render,
// so a cold offline start renders the task list and the running
// session from IndexedDB instead of an empty shell (ADR-060 D2).
// The restore is the one thing the first render waits for; a
// failure leaves the cache empty, the way it was before.
// The replay engine drains on start, after the restore, and on
// the `online` event, the tick, and every debounced enqueue
// (ADR-060 D3). The engine is a root-file concern: it needs the
// module-level query client for its invalidations.
const [, restore] = startPersistence();
void restore
  .catch(() => {
    // The persisted store is unreadable: start empty, the way
    // it was before persistence existed.
  })
  .then(() => {
    // The replay engine starts after the restore, and drains on
    // the `online` event, the tick, and every debounced enqueue.
    startOutboxEngine(queryClient);
    createRoot(container).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <AppProviders>
            <RouterProvider router={router} />
          </AppProviders>
        </QueryClientProvider>
      </StrictMode>,
    );
  });

/**
 * The precaching service worker (ADR-060, amending ADR-054).
 *
 * Registered after load: the worker is what makes the site
 * installable on iPhone and owns the display path the focus
 * notifications go through. It precaches the shell (ADR-060
 * D1), and the cache name is hashed from the manifest, so a
 * late registration cannot serve a stale bundle. The
 * registration stays manual: the build only injects the
 * manifest into the worker, it does not register it.
 */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // A worker that fails to register costs the PWA install and the
      // notification display path, nothing else: the app works as it
      // did before.
    });
  });
}
