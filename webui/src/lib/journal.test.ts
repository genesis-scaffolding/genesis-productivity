import { describe, expect, it } from "vitest";

import { journalPeriodTarget } from "./journal";

/**
 * The journal's vocabulary, and the period resolver.
 *
 * The resolver is the journals page's "New entry" drop-down ported
 * into one pure function, so the page's menu and the `?period=`
 * parameter share it and cannot disagree (plan round 3, section
 * 6.3).
 */

/**
 * The period resolver, the journals page's "New entry" drop-down
 * ported into one pure function (plan round 3, section 6.3).
 */
describe("the period resolver", () => {
  it("opens the entry that owns the period", () => {
    expect(journalPeriodTarget("daily", { date: "2026-12-29", entry: { uid: "j-1" } }, "2026-12-29")).toEqual({
      kind: "open",
      uid: "j-1",
    });
  });

  it("writes the entry on the date the answer names when there is none", () => {
    expect(journalPeriodTarget("weekly", { date: "2026-12-28", entry: null }, "2026-12-29")).toEqual({
      kind: "create",
      type: "weekly",
      date: "2026-12-28",
    });
  });

  it("writes the entry on today when the answer has not landed", () => {
    expect(journalPeriodTarget("monthly", undefined, "2026-12-29")).toEqual({
      kind: "create",
      type: "monthly",
      date: "2026-12-29",
    });
    expect(journalPeriodTarget("yearly", {}, "2026-12-29")).toEqual({
      kind: "create",
      type: "yearly",
      date: "2026-12-29",
    });
  });

  it("ignores an entry without a uid", () => {
    expect(journalPeriodTarget("daily", { date: "2026-12-29", entry: {} }, "2026-12-29")).toEqual({
      kind: "create",
      type: "daily",
      date: "2026-12-29",
    });
  });
});
