/**
 * Typed fetch wrapper for the productivity API.
 *
 * The base URL is relative by default, so the browser sees one origin in
 * dev (the vite dev server proxies to FastAPI) and in production (FastAPI
 * serves the built SPA). No CORS configuration is needed.
 *
 * The base URL is `VITE_API_BASE_URL`, and the default is `/api/v1`:
 * every route of the API lives under that version prefix (ADR-037).
 * The route literals in the SPA's code stay unprefixed, so a call
 * site reads `apiFetch("/productivity/tasks")`.
 *
 * The liveness probe is the one path outside the prefix, so it is
 * fetched with `apiFetchUnversioned`.
 */

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");

/**
 * A network failure: the request never got an answer.
 *
 * The fetch rejection is wrapped in this so the offline branch
 * tests the error's identity (ADR-060 D6), not its shape. An
 * `ApiError` is an HTTP answer, and an HTTP answer is never
 * queueable: the server answered, and the answer is the outcome.
 */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super("Network request failed");
    this.name = "NetworkError";
    this.cause = cause;
  }
}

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
  return apiFetchUnversioned<T>(`${API_BASE_URL}${path}`, init);
}

/**
 * Call a path that is outside the API's version prefix.
 *
 * The liveness probe `/health` is the one path the API serves at the
 * root, so it is fetched without the base URL.
 */
export async function apiFetchUnversioned<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  // A FormData body carries its own multipart boundary, so the
  // content type is left to the browser. Every other body is JSON.
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  if (init?.body !== undefined && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: "same-origin",
    });
  } catch (cause) {
    throw new NetworkError(cause);
  }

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

/**
 * The URL of an API path, for a link the browser follows itself.
 *
 * The download of the backup archive is a plain link: the browser
 * attaches the session cookie, so no JavaScript is involved.
 */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}
