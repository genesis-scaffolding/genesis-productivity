import { describe, expect, it } from "vitest";

import {
  DEFAULT_STATISTICS_TAB,
  STATISTICS_TABS,
  monthFromSearchParams,
  periodForTab,
  statisticsTabFromValue,
  weekFromSearchParams,
} from "./statistics";

describe("the statistics tab registry", () => {
  it("lists today, week and month in order", () => {
    expect(STATISTICS_TABS.map((tab) => tab.id)).toEqual(["today", "week", "month"]);
    expect(STATISTICS_TABS.map((tab) => tab.label)).toEqual(["Today", "This week", "This month"]);
  });

  it("defaults to today and falls back to it for unknown values", () => {
    expect(DEFAULT_STATISTICS_TAB).toBe("today");
    expect(statisticsTabFromValue(null)).toBe("today");
    expect(statisticsTabFromValue("last-30-days")).toBe("today");
    expect(statisticsTabFromValue("week")).toBe("week");
    expect(statisticsTabFromValue("month")).toBe("month");
  });

  it("maps each tab to its API period", () => {
    expect(periodForTab("today")).toBe("today");
    expect(periodForTab("week")).toBe("this-week");
    expect(periodForTab("month")).toBe("this-month");
  });

  it("reads the week anchor as its Monday", () => {
    // A Sunday names the week that started the Monday before it.
    expect(weekFromSearchParams(new URLSearchParams("week=2026-09-13"))).toBe("2026-09-07");
    expect(weekFromSearchParams(new URLSearchParams("week=2026-09-07"))).toBe("2026-09-07");
  });

  it("falls back to the current week and month for bad anchors", () => {
    expect(weekFromSearchParams(new URLSearchParams("week=nonsense"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(monthFromSearchParams(new URLSearchParams("month=2026-13"))).toMatch(/^\d{4}-\d{2}$/);
    expect(monthFromSearchParams(new URLSearchParams("month=2026-12"))).toBe("2026-12");
  });
});