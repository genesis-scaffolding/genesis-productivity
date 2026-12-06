import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * The SPA's route table against the API's owned paths.
 *
 * The API owns its path prefixes and the SPA owns everything else. A
 * collision would mean that a browser page request is answered by an API
 * route, or the other way round.
 *
 * The prefix list follows the API: phase 1 moves the API under
 * `/api/v1` and updates this list in the same change.
 */

const SRC_ROOT = dirname(fileURLToPath(import.meta.url));
const ROUTER = join(SRC_ROOT, "router.tsx");

const API_PREFIXES = ["/api/v1", "/productivity", "/profile", "/game", "/auth"];

function spaRoutes(): Array<string> {
  const source = readFileSync(ROUTER, "utf8");
  return [...source.matchAll(/path:\s*"([^"]*)"/g)].map((match) => match[1] ?? "");
}

describe("the SPA's route table", () => {
  it("finds the routes", () => {
    expect(spaRoutes().length).toBeGreaterThan(0);
  });

  it("starts no route with an API prefix", () => {
    for (const route of spaRoutes()) {
      for (const prefix of API_PREFIXES) {
        expect(route === prefix || route.startsWith(`${prefix}/`)).toBe(false);
      }
    }
  });

  it("defines no health route", () => {
    expect(spaRoutes()).not.toContain("/health");
  });
});
