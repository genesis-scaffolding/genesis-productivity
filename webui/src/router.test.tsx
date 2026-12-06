import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoaderFunctionArgs } from "react-router-dom";

import { guardLoader } from "./router";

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
