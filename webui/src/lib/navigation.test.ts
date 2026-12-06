import { describe, expect, it } from "vitest";

import { isSafeInternalPath, safeInternalPath } from "./navigation";

/**
 * The navigation safety.
 *
 * A path from the URL is user input. `//evil.com` is a
 * protocol-relative URL: the browser leaves this origin with it.
 */
describe("the internal path check", () => {
  it("accepts a path of this origin", () => {
    expect(isSafeInternalPath("/tasks")).toBe(true);
    expect(isSafeInternalPath("/tasks?status=open&page=2")).toBe(true);
    expect(isSafeInternalPath("/")).toBe(true);
  });

  it("rejects a protocol-relative URL", () => {
    expect(isSafeInternalPath("//evil.com")).toBe(false);
    expect(isSafeInternalPath("//evil.com/path")).toBe(false);
  });

  it("rejects the backslash spelling of a protocol-relative URL", () => {
    expect(isSafeInternalPath("/\\evil.com")).toBe(false);
  });

  it("rejects a value that is not a path", () => {
    expect(isSafeInternalPath("https://evil.com")).toBe(false);
    expect(isSafeInternalPath("evil.com")).toBe(false);
    expect(isSafeInternalPath("")).toBe(false);
    expect(isSafeInternalPath(null)).toBe(false);
    expect(isSafeInternalPath(undefined)).toBe(false);
  });

  it("rejects a path with a control character", () => {
    expect(isSafeInternalPath("/tasks\n//evil.com")).toBe(false);
    expect(isSafeInternalPath("/tasks\r")).toBe(false);
  });

  it("falls back to the caller's own path", () => {
    expect(safeInternalPath("//evil.com", "/tasks")).toBe("/tasks");
    expect(safeInternalPath(null, "/tasks")).toBe("/tasks");
    expect(safeInternalPath("/journal?page=2", "/tasks")).toBe("/journal?page=2");
  });
});
