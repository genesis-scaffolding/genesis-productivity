import { describe, expect, it } from "vitest";
import { addMonthsIso, currentMonthIso, monthCaption, monthStartIso } from "./calendar";

describe("the month arithmetic", () => {
  it("parses a month to its first day", () => {
    expect(monthStartIso("2026-12")).toBe("2026-12-01");
    expect(monthStartIso("2026-13")).toBeNull();
    expect(monthStartIso("December")).toBeNull();
  });
  it("adds and subtracts months across years", () => {
    expect(addMonthsIso("2026-12", 1)).toBe("2027-01");
    expect(addMonthsIso("2026-01", -1)).toBe("2025-12");
    expect(addMonthsIso("2026-02", -1)).toBe("2026-01");
  });
  it("captions a month in the locale", () => {
    expect(monthCaption("2026-12")).toMatch(/December/);
    expect(monthCaption("nonsense")).toBe("");
  });
  it("names the current month", () => {
    expect(currentMonthIso()).toMatch(/^\d{4}-\d{2}$/);
  });
});
