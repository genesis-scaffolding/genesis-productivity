import { useEffect, useState } from "react";

import type { YTNamespace } from "@/lib/youtube";

/**
 * The loader of Google's IFrame Player API (ADR-053).
 *
 * The API is a script the page loads once, from
 * `https://www.youtube.com/iframe_api`. The script defines
 * `window.YT` and calls `window.onYouTubeIframeAPIReady` when it is
 * ready. This hook injects the script once for the whole page: the
 * load is a module-level promise, so two overlays never load it
 * twice, and every mount that asks for it waits on the same promise.
 *
 * The result is the `YT` namespace, or an error when the script
 * fails to load: the overlay's music then says "Music failed", the
 * failure state of ADR-049's machine, rather than staying silent.
 *
 * The types live in `webui/src/lib/youtube.ts`: there is no npm
 * package for the API, and the surface used is small.
 */

/** The script's source. Pinned by ADR-053 and the CSP's script-src. */
const IFRAME_API_URL = "https://www.youtube.com/iframe_api";

/**
 * The load, as a module-level promise.
 *
 * It is created the first time anyone asks for the API and reused
 * after that, resolved or rejected: the script is injected once, and
 * a rejection stays a rejection, so a page that failed to load the
 * API does not retry on every overlay.
 */
let apiPromise: Promise<YTNamespace> | undefined;

function loadApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("The YouTube API needs a window."));
  }
  if (window.YT) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = IFRAME_API_URL;
    script.async = true;
    script.onerror = () => {
      apiPromise = undefined;
      reject(new Error("The YouTube player API could not be loaded."));
    };
    // The API calls this global when it is ready. It is assigned
    // before the script loads, so the callback always finds it.
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) {
        resolve(window.YT);
      } else {
        reject(new Error("The YouTube player API loaded without its namespace."));
      }
    };
    document.head.appendChild(script);
  });

  return apiPromise;
}

/**
 * The state of the API load, for one mount.
 *
 * `"loading"` until the script has loaded or failed, then the
 * namespace or the error. A component that only renders once the
 * API is there reads `"ready"` and takes the namespace.
 */
export type YouTubeApiState =
  | { status: "loading" }
  | { status: "ready"; yt: YTNamespace }
  | { status: "error"; error: Error };

/**
 * Load the IFrame Player API, once per page.
 *
 * The hook is safe to call from any number of mounts: they all wait
 * on the same module-level promise. The load starts when the first
 * mount asks for it and never restarts.
 */
export function useYouTubePlayerApi(): YouTubeApiState {
  // The state starts as the namespace when it is already there, so
  // the already-loaded case needs no effect and no set-state.
  const [state, setState] = useState<YouTubeApiState>(() =>
    typeof window !== "undefined" && window.YT ? { status: "ready", yt: window.YT } : { status: "loading" },
  );

  useEffect(() => {
    if (typeof window !== "undefined" && window.YT) return;
    let cancelled = false;
    loadApi().then(
      (yt) => {
        if (!cancelled) setState({ status: "ready", yt });
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({ status: "error", error: error instanceof Error ? error : new Error(String(error)) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

/**
 * Forget the module-level load promise.
 *
 * The promise lives for the whole page, which is the point: one
 * script per page. The tests of this file run in one module scope,
 * so they call this between tests to let a second mount load the
 * script again. Application code never calls it.
 */
export function resetLoaderForTests(): void {
  apiPromise = undefined;
}
