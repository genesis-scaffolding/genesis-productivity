import { describe, expect, it } from "vitest";

import { dueLabel } from "./format";

/**
 * A deadline in words.
 *
 * A card is read as a question, and the question is when.
 */
describe("the deadline in words", () => {
  /** A day from now, as the wire carries it: a datetime at noon. */
  function inDays(days: number): string {
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(12, 0, 0, 0);
    return date.toISOString();
  }

  it("names today", () => {
    expect(dueLabel(inDays(0))).toEqual({ text: "Due today", overdue: false });
  });

  it("names tomorrow", () => {
    expect(dueLabel(inDays(1))).toEqual({ text: "Due tomorrow", overdue: false });
  });

  it("names the weekday for the days after that", () => {
    const label = dueLabel(inDays(3));
    expect(label?.overdue).toBe(false);
    expect(label?.text).toMatch(/^Due /);
    expect(label?.text).not.toBe("Due today");
    expect(label?.text).not.toBe("Due tomorrow");
  });

  it("gives a date for anything a week away", () => {
    const label = dueLabel(inDays(30));
    expect(label?.overdue).toBe(false);
    expect(label?.text).toMatch(/^Due \d/);
  });

  it("says a past deadline is overdue", () => {
    expect(dueLabel(inDays(-1))).toEqual({ text: "Overdue", overdue: true });
    expect(dueLabel(inDays(-30))).toEqual({ text: "Overdue", overdue: true });
  });

  it("has nothing to say about no deadline", () => {
    expect(dueLabel(null)).toBeNull();
    expect(dueLabel(undefined)).toBeNull();
    expect(dueLabel("")).toBeNull();
    expect(dueLabel("not a date")).toBeNull();
  });
});
