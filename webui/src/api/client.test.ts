import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch, apiFetchUnversioned } from "./client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch", () => {
  it("returns the parsed body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ status: "ok" })));

    await expect(apiFetch<{ status: string }>("/productivity/tasks")).resolves.toEqual({ status: "ok" });
  });

  it("issues the call under the version prefix", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/productivity/tasks");

    expect(fetchMock).toHaveBeenCalledWith("/api/v1/productivity/tasks", expect.anything());
  });

  it("fetches a path outside the version prefix as it is", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetchUnversioned("/health");

    expect(fetchMock).toHaveBeenCalledWith("/health", expect.anything());
  });

  it("sends the cookies of the same origin", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/productivity/tasks");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/productivity/tasks",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it("sets a json content type when there is a body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/v1/thing", { method: "POST", body: JSON.stringify({ name: "x" }) });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  });

  it("throws an ApiError with the status and the detail payload", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ detail: "Not Found" }, 404))));

    const error = await apiFetch("/api/v1/nope").catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      detail: { detail: "Not Found" },
      message: "Not Found",
    });
  });
});
