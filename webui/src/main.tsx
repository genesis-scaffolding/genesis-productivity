import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";

import { AppProviders } from "./providers";
import { queryClient } from "./query-client";
import { router } from "./router";
import "./styles/index.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("#root is missing from index.html");
}

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </QueryClientProvider>
  </StrictMode>,
);

/**
 * The pass-through service worker (ADR-054).
 *
 * Registered after load: the worker is what makes the site
 * installable on iPhone and owns the display path the focus
 * notifications go through. It caches nothing, so a late
 * registration cannot serve a stale bundle.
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
