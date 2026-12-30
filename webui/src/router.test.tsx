import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoaderFunctionArgs } from "react-router-dom";

import { queryKeys } from "./api/keys";
import { queryClient } from "./query-client";
import { guardLoader, guardShouldRevalidate } from "./router";

/**
 * The route guard.
 *
 * It asks two questions: is there a session, and has the onboarding
 * decision been made. The first question redirects to `/login` with a
 * `next` parameter; the second redirects to `/setup`.
 */

function loaderArgs(url: string): LoaderFunctionArgs {
  return {
    request: new Request(url),
    params: {},
    context: undefined,
  } as unknown as LoaderFunctionArgs;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function configDocument(completed: boolean): unknown {
  return {
    fields: [
      {
        path: "onboarding.completed",
        section: "onboarding",
        key: "completed",
        label: "Onboarding completed",
        type: "boolean",
        value: completed,
        stored: completed,
        source: "yaml",
        env_var: null,
        clearable: false,
      },
    ],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  queryClient.clear();
});

describe("the route guard", () => {
  it("redirects to the login page with a next parameter", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "Not authenticated" }, 401)));

    const thrown = await guardLoader(loaderArgs("http://localhost/tasks?status=open")).catch(
      (error: unknown) => error,
    );

    expect(thrown).toBeInstanceOf(Response);
    const response = thrown as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/login?next=%2Ftasks%3Fstatus%3Dopen");
  });

  it("redirects to the setup page when the decision is not made", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ username: "alice" }))
        .mockResolvedValueOnce(jsonResponse(configDocument(false))),
    );

    const thrown = await guardLoader(loaderArgs("http://localhost/tasks")).catch(
      (error: unknown) => error,
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).headers.get("location")).toBe("/setup");
  });

  it("lets the route through when the decision is made", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ username: "alice" }))
        .mockResolvedValueOnce(jsonResponse(configDocument(true))),
    );

    await expect(guardLoader(loaderArgs("http://localhost/tasks"))).resolves.toEqual({
      username: "alice",
    });
  });

  it("revalidates when the cached session answer goes stale", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    queryClient.setQueryData(queryKeys.session.current, { username: "alice" });

    expect(guardShouldRevalidate()).toBe(false);

    vi.setSystemTime(1_000_000 + 29_999);
    expect(guardShouldRevalidate()).toBe(false);

    vi.setSystemTime(1_000_000 + 30_000);
    expect(guardShouldRevalidate()).toBe(true);
  });

  it("revalidates when the cached session answer is invalidated", async () => {
    queryClient.setQueryData(queryKeys.session.current, { username: "alice" });
    await queryClient.invalidateQueries({ queryKey: queryKeys.session.all });

    expect(guardShouldRevalidate()).toBe(true);
  });

  it("revalidates when there is no cached session answer", () => {
    expect(guardShouldRevalidate()).toBe(true);
  });

  it("lets the navigation through when the network is down", async () => {
    // A network failure is not a negative answer (ADR-060 D7): the
    // session may exist, the network is just down. The guard lets
    // the navigation through and the persisted task list serves.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    await expect(guardLoader(loaderArgs("http://localhost/tasks"))).resolves.toEqual({
      username: "",
    });
  });

  it("lets the navigation through when only the configuration is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ username: "alice" }))
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    );

    await expect(guardLoader(loaderArgs("http://localhost/tasks"))).resolves.toEqual({
      username: "alice",
    });
  });

  it("still redirects on a 401 when the network answers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ detail: "Not authenticated" }, 401)),
    );

    const thrown = await guardLoader(loaderArgs("http://localhost/tasks")).catch(
      (error: unknown) => error,
    );

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).headers.get("location")).toBe("/login?next=%2Ftasks");
  });

  it("asks the API under the version prefix", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ username: "alice" }))
      .mockResolvedValueOnce(jsonResponse(configDocument(true)));
    vi.stubGlobal("fetch", fetchMock);

    await guardLoader(loaderArgs("http://localhost/tasks"));

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/auth/me");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/user-config");
  });
});
