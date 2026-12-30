import { describe, expect, it } from "vitest";

import { newClientUid } from "./uid";

/**
 * The client UID generator (ADR-060 S1): the shape
 * `^[tl]-[a-z0-9]{6}$` and uniqueness over 10k draws.
 */

describe("the client uid generator", () => {
  it("generates the server's shape for tasks", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(newClientUid("t")).toMatch(/^t-[a-z0-9]{6}$/);
    }
  });

  it("generates the server's shape for time log entries", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(newClientUid("l")).toMatch(/^l-[a-z0-9]{6}$/);
    }
  });

  it("is unique over 10k draws", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      seen.add(newClientUid("t"));
    }
    expect(seen.size).toBe(10_000);
  });
});