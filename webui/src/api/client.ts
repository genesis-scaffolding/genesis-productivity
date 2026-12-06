/**
 * Typed fetch wrapper for the productivity API.
 *
 * The base URL is relative by default, so the browser sees one origin in
 * dev (the vite dev server proxies to FastAPI) and in production (FastAPI
 * serves the built SPA). No CORS configuration is needed.
 *
 * The base URL is `VITE_API_BASE_URL`, and the default is empty (same
 * origin). Phase 1 moves the API under `/api/v1` (ADR-037 section 3a);
 * that phase changes the one default below to `"/api/v1"` and nothing
 * else. Until then the API still serves its routes unprefixed.
 */

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, detail: unknown, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function readDetail(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function messageFor(status: number, detail: unknown): string {
  if (detail !== null && typeof detail === "object" && "detail" in detail) {
    const payload = (detail as { detail: unknown }).detail;
    if (typeof payload === "string") return payload;
  }
  if (typeof detail === "string" && detail !== "") return detail;
  return `Request failed with status ${status}`;
}

/** Call the API and return the parsed JSON body. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  if (!response.ok) {
    const detail = await readDetail(response);
    throw new ApiError(response.status, detail, messageFor(response.status, detail));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  return (text === "" ? undefined : JSON.parse(text)) as T;
}

/** Call the API with a JSON body. */
export function apiSend<T>(path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
