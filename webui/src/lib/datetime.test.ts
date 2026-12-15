import { describe, expect, it } from "vitest";

import {
  isDayInput,
  isLocalInput,
  localDateTimeAt,
  parseDateTimeInput,
  parseDayInput,
  toDayInput,
  toLocalInput,
} from "./datetime";

/**
 * The date inputs of the browser.
 *
 * The helpers are the one place where the browser's formats and the
 * wire's formats meet. The tests build their timestamps from local
 * parts, so they hold in every timezone.
 */

describe("the day input", () => {
  it("reads the calendar day of a timestamp, in the browser's timezone", () => {
    const stamp = new Date(2026, 11, 8, 9, 30).toISOString();

    expect(toDayInput(stamp)).toBe("2026-12-08");
  });

  it("reads a date object as well", () => {
    expect(toDayInput(new Date(2026, 11, 8, 9, 30))).toBe("2026-12-08");
  });

  it("reads no value as the empty string", () => {
    expect(toDayInput(null)).toBe("");
    expect(toDayInput(undefined)).toBe("");
    expect(toDayInput("")).toBe("");
  });

  it("reads a value that is not a date as the empty string", () => {
    expect(toDayInput("not a date")).toBe("");
  });
});

describe("the local date and time input", () => {
  it("reads the local date and time of a timestamp, to the minute", () => {
    const stamp = new Date(2026, 11, 8, 9, 30).toISOString();

    expect(toLocalInput(stamp)).toBe("2026-12-08T09:30");
  });

  it("reads a date object as well", () => {
    expect(toLocalInput(new Date(2026, 11, 8, 9, 30))).toBe("2026-12-08T09:30");
  });

  it("reads no value as the empty string", () => {
    expect(toLocalInput(null)).toBe("");
    expect(toLocalInput(undefined)).toBe("");
    expect(toLocalInput("")).toBe("");
  });

  it("reads a value that is not a date as the empty string", () => {
    expect(toLocalInput("not a date")).toBe("");
  });
});

describe("reading a day", () => {
  it("reads a day", () => {
    expect(parseDayInput("2026-12-08")).toBe("2026-12-08");
  });

  it("reads the empty value as no value", () => {
    // The empty value is the clear: it is not "unchanged".
    expect(parseDayInput("")).toBeNull();
    expect(parseDayInput("   ")).toBeNull();
  });

  it("refuses a value that is not a day", () => {
    expect(() => parseDayInput("08/12/2026")).toThrow(/is not a date/);
    expect(() => parseDayInput("2026-12")).toThrow(/is not a date/);
  });

  it("refuses a day that does not exist", () => {
    expect(() => parseDayInput("2026-02-30")).toThrow(/is not a date/);
    expect(() => parseDayInput("2026-13-45")).toThrow(/is not a date/);
  });
});

describe("reading a local date and time", () => {
  it("reads a local date and time as the UTC instant", () => {
    const expected = new Date(2026, 11, 8, 9, 30).toISOString();

    expect(parseDateTimeInput("2026-12-08T09:30")).toBe(expected);
  });

  it("reads the seconds when the browser gives them", () => {
    const expected = new Date(2026, 11, 8, 9, 30, 15).toISOString();

    expect(parseDateTimeInput("2026-12-08T09:30:15")).toBe(expected);
  });

  it("reads the empty value as no value", () => {
    // The empty value is the clear: it is not "unchanged".
    expect(parseDateTimeInput("")).toBeNull();
    expect(parseDateTimeInput("   ")).toBeNull();
  });

  it("refuses a value that is not a local date and time", () => {
    expect(() => parseDateTimeInput("2026-12-08")).toThrow(/is not a date and a time/);
    expect(() => parseDateTimeInput("not a date")).toThrow(/is not a date and a time/);
  });

  it("refuses a date and time that does not exist", () => {
    expect(() => parseDateTimeInput("2026-13-45T09:30")).toThrow(/is not a date and a time/);
    expect(() => parseDateTimeInput("2026-12-08T25:00")).toThrow(/is not a date and a time/);
  });
});

describe("the value the browser's date inputs accept", () => {
  it("accepts a day and refuses the rest", () => {
    expect(isDayInput("2026-12-18")).toBe(true);
    expect(isDayInput("2026-02-30")).toBe(false);
    expect(isDayInput("2026-12")).toBe(false);
    expect(isDayInput("")).toBe(false);
    expect(isDayInput(null)).toBe(false);
  });

  it("accepts a local date and time and refuses the rest", () => {
    expect(isLocalInput("2026-12-18T09:00")).toBe(true);
    expect(isLocalInput("2026-12-18T25:00")).toBe(false);
    expect(isLocalInput("2026-12-18")).toBe(false);
    expect(isLocalInput(null)).toBe(false);
  });

  it("takes the minutes form only", () => {
    // The URL contract is `YYYY-MM-DDTHH:mm`, and the datetime
    // input's step is a minute. The seconds are the browser's, and
    // the reader of the input takes them.
    expect(isLocalInput("2026-12-18T09:00:30")).toBe(false);
  });
});

describe("the local date and time of a day", () => {
  it("puts a time of the day on a day", () => {
    expect(localDateTimeAt("2026-12-18", "09:00")).toBe("2026-12-18T09:00");
  });

  it("gives no value for a day or a time that is not one", () => {
    expect(localDateTimeAt("2026-02-30", "09:00")).toBe("");
    expect(localDateTimeAt("2026-12-18", "9:00")).toBe("");
    expect(localDateTimeAt("2026-12-18", "99:99")).toBe("");
    expect(localDateTimeAt("2026-12-18", "25:00")).toBe("");
  });
});
