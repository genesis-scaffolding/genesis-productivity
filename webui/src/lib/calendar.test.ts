import { describe, expect, it } from "vitest";

import {
  addDaysIso,
  calendarDayHref,
  currentMondayIso,
  eventTimeLabel,
  fromIsoDate,
  localDayOf,
  mondayIsoOf,
  mondayOf,
  toIsoDate,
  weekDays,
  weekWindow,
} from "./calendar";

/**
 * The calendar's week arithmetic.
 *
 * The tests are timezone independent: every date is built in local
 * time, so the calendar day of a date is the same everywhere.
 */

describe("the calendar day", () => {
  it("renders a date as its calendar day", () => {
    expect(toIsoDate(new Date(2026, 8, 7))).toBe("2026-09-07");
  });

  it("parses a calendar day into the local midnight", () => {
    const date = fromIsoDate("2026-09-07");

    expect(date).not.toBeNull();
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(8);
    expect(date?.getDate()).toBe(7);
    expect(date?.getHours()).toBe(0);
  });

  it("refuses a date that is not a calendar day", () => {
    expect(fromIsoDate("2026-13-01")).toBeNull();
    expect(fromIsoDate("nope")).toBeNull();
    expect(fromIsoDate("2026-02-30")).toBeNull();
  });
});

describe("the week", () => {
  it("starts the week on the Monday", () => {
    // The 10th of September 2026 is a Thursday.
    expect(toIsoDate(mondayOf(new Date(2026, 8, 10)))).toBe("2026-09-07");
  });

  it("starts the week on the Monday of a Sunday", () => {
    // The 13th of September 2026 is a Sunday; its week starts on the 7th.
    expect(toIsoDate(mondayOf(new Date(2026, 8, 13)))).toBe("2026-09-07");
  });

  it("finds the Monday of a calendar day", () => {
    expect(mondayIsoOf("2026-09-10")).toBe("2026-09-07");
    expect(mondayIsoOf("2026-09-07")).toBe("2026-09-07");
    expect(mondayIsoOf("nope")).toBeNull();
  });

  it("has a Monday for the current week", () => {
    expect(currentMondayIso()).toBe(mondayIsoOf(toIsoDate(new Date())));
  });

  it("adds days to a calendar day", () => {
    expect(addDaysIso("2026-09-07", 7)).toBe("2026-09-14");
    expect(addDaysIso("2026-09-07", -7)).toBe("2026-08-31");
    expect(addDaysIso("nope", 7)).toBe("nope");
  });

  it("has seven days, from the Monday to the Sunday", () => {
    const days = weekDays("2026-09-07");

    expect(days).toHaveLength(7);
    expect(days[0]?.date).toBe("2026-09-07");
    expect(days[6]?.date).toBe("2026-09-13");
    expect(days[0]?.dayNumber).toBe(7);
    expect(days[6]?.dayNumber).toBe(13);
  });

  it("marks today's day", () => {
    const days = weekDays(currentMondayIso());
    const today = toIsoDate(new Date());

    expect(days.filter((day) => day.isToday).map((day) => day.date)).toEqual(
      days.some((day) => day.date === today) ? [today] : [],
    );
  });

  it("has a window that ends at the next Monday", () => {
    const window = weekWindow("2026-09-07");

    expect(window.start).toBe("2026-09-07");
    expect(window.end).toBe("2026-09-13");
    expect(new Date(window.startUtc).getTime()).toBe(
      new Date(2026, 8, 7, 0, 0, 0).getTime(),
    );
    expect(new Date(window.endUtc).getTime()).toBe(
      new Date(2026, 8, 14, 0, 0, 0).getTime(),
    );
  });

  it("has a UTC footprint of the week", () => {
    const window = weekWindow("2026-09-07");

    expect(window.startDateUtc).toBe(new Date(2026, 8, 7).toISOString().slice(0, 10));
    expect(window.endDateUtc).toBe(new Date(2026, 8, 13).toISOString().slice(0, 10));
  });
});

describe("the URL of a calendar day", () => {
  it("names the week and the day", () => {
    expect(calendarDayHref("2026-09-07", "2026-09-09")).toBe(
      "/calendar?week=2026-09-07&day=2026-09-09",
    );
  });
});

describe("the event labels", () => {
  it("finds the local day of an instant", () => {
    const noon = new Date(2026, 8, 7, 12, 0, 0).toISOString();

    expect(localDayOf(noon)).toBe("2026-09-07");
  });

  it("labels an event with its time", () => {
    const from = new Date(2026, 8, 7, 9, 0, 0).toISOString();
    const to = new Date(2026, 8, 7, 10, 30, 0).toISOString();

    expect(eventTimeLabel(from, to)).toContain("–");
  });

  it("labels an event of a day or more as all day", () => {
    const from = new Date(2026, 8, 7, 9, 0, 0).toISOString();
    const to = new Date(2026, 8, 9, 9, 0, 0).toISOString();

    expect(eventTimeLabel(from, to)).toBe("all day");
  });
});
