import { describe, expect, it } from "vitest";

import { assignedLabel, dueLabel, formatDayLabel } from "./format";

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
    // The date reads the way the table's dates read: "Due Dec 20",
    // or "Due Jan 7, 2027" when the day is in another year.
    expect(label?.text).toMatch(/^Due [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/);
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

  it("reads a plain day as a local day", () => {
    // A project's deadline is a day, not an instant. Parsed as UTC,
    // it would be the previous day for every timezone west of
    // Greenwich.
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
      today.getDate(),
    ).padStart(2, "0")}`;

    expect(dueLabel(day)).toEqual({ text: "Due today", overdue: false });
  });
});

/**
 * The day a value falls on.
 *
 * The table says dates one way, so a reader learns it once.
 */
describe("the day a value falls on", () => {
  /** A plain day, as the wire carries it. */
  function day(offset: number): string {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  it("leaves the year out when the day is in this year", () => {
    expect(formatDayLabel(day(0))).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it("says the year when the day is in another year", () => {
    expect(formatDayLabel(day(400))).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
  });

  it("reads a plain day as the day it is, in the local calendar", () => {
    // A plain day parsed as UTC is the previous day for every
    // timezone west of Greenwich. The table says the day the human
    // means.
    expect(formatDayLabel("2026-12-08")).toBe(
      new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(
        new Date(2026, 11, 8),
      ),
    );
  });

  it("has nothing to say about no date", () => {
    expect(formatDayLabel(null)).toBe("—");
    expect(formatDayLabel(undefined)).toBe("—");
  });
});

/**
 * The assigned date in words.
 *
 * The assigned date is the intention: the day the human picked in
 * advance. It is said the way an intention is said.
 */
describe("the assigned day in words", () => {
  function day(offset: number): string {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  it("names today and tomorrow", () => {
    expect(assignedLabel(day(0))).toBe("today");
    expect(assignedLabel(day(1))).toBe("tomorrow");
  });

  it("names the weekday for the days after that", () => {
    const label = assignedLabel(day(3));
    expect(label).toMatch(/^[A-Z][a-z]{2}$/);
  });

  it("gives a date for the days further away", () => {
    expect(assignedLabel(day(30))).toMatch(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/);
  });

  it("has nothing to say about no assigned date", () => {
    expect(assignedLabel(null)).toBeNull();
    expect(assignedLabel(undefined)).toBeNull();
  });
});
