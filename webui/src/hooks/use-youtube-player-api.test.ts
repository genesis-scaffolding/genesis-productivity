import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetLoaderForTests, useYouTubePlayerApi } from "./use-youtube-player-api";

/**
 * The IFrame Player API loader (ADR-053).
 *
 * The hook injects `https://www.youtube.com/iframe_api` once for the
 * whole page: the load is a module-level promise, so two mounts wait
 * on the same script, and a script error rejects the promise and the
 * hook reports the error.
 *
 * The tests stub the script element: the fake script captures the
 * `onerror` and the global the API calls when it is ready, so the
 * tests decide when the load succeeds and when it fails.
 */

/** The scripts the component tree appended, in order. */
let scripts: HTMLScriptElement[];

function installScriptStub() {
  scripts = [];
  const originalAppend = document.head.appendChild.bind(document.head);
  vi.spyOn(document.head, "appendChild").mockImplementation((node: Node) => {
    if (node instanceof HTMLScriptElement) {
      scripts.push(node);
      return node;
    }
    return originalAppend(node);
  });
}

beforeEach(() => {
  installScriptStub();
  delete window.YT;
  delete window.onYouTubeIframeAPIReady;
  resetLoaderForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the YouTube player API loader", () => {
  it("injects the script once and resolves when the API is ready", async () => {
    const { result } = renderHook(() => useYouTubePlayerApi());

    expect(result.current.status).toBe("loading");
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.src).toBe("https://www.youtube.com/iframe_api");

    // The API is ready: the namespace exists and the global fires.
    window.YT = { Player: class {} } as never;
    window.onYouTubeIframeAPIReady?.();

    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("loads the script once for two mounts", async () => {
    const first = renderHook(() => useYouTubePlayerApi());
    const second = renderHook(() => useYouTubePlayerApi());

    // One script for two mounts: the load is a module-level promise.
    expect(scripts).toHaveLength(1);

    window.YT = { Player: class {} } as never;
    window.onYouTubeIframeAPIReady?.();

    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    await waitFor(() => expect(second.result.current.status).toBe("ready"));
  });

  it("reports the error when the script fails to load", async () => {
    const { result } = renderHook(() => useYouTubePlayerApi());

    expect(result.current.status).toBe("loading");
    // The script fails to load: the browser fires `onerror`.
    scripts[0]?.onerror?.(new Event("error"));

    await waitFor(() => expect(result.current.status).toBe("error"));
    if (result.current.status === "error") {
      expect(result.current.error).toBeInstanceOf(Error);
    }
  });

  it("resolves at once when the API is already loaded", async () => {
    window.YT = { Player: class {} } as never;

    const { result } = renderHook(() => useYouTubePlayerApi());

    expect(result.current.status).toBe("ready");
    // No second script: the namespace was already there.
    expect(scripts).toHaveLength(0);
  });
});
