import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ScorecardBucket } from "@/api/types";

import { AccumulationChart, accumulationSeries } from "./AccumulationChart";

const BUCKETS: ScorecardBucket[] = [
  { day: "2026-12-30", hour: 9, minutes_by_category: { work: 30, sleep: 480 } },
  { day: "2026-12-30", hour: 10, minutes_by_category: { work: 60, learning: 15 } },
  { day: "2026-12-30", hour: 11, minutes_by_category: { work: 0, learning: 45 } },
];

describe("the accumulation series", () => {
  it("accumulates the buckets per category and drops sleep", () => {
    const { points, categories } = accumulationSeries(BUCKETS);
    expect(categories).toEqual(["work", "learning"]);
    expect(points.map((point) => point.label)).toEqual(["09:00", "10:00", "11:00"]);
    expect(points[2]?.totals.work).toBe(90);
    expect(points[2]?.totals.learning).toBe(60);
    expect(points[0]?.totals.sleep).toBeUndefined();
  });

  it("labels day buckets by weekday and day", () => {
    const { points } = accumulationSeries([
      { day: "2026-12-30", hour: null, minutes_by_category: { work: 100 } },
    ]);
    expect(points[0]?.label).toMatch(/30/);
  });

  it("renders the empty state when nothing is logged", () => {
    render(<AccumulationChart buckets={[{ day: "2026-12-30", hour: 9, minutes_by_category: { work: 0 } }]} />);
    expect(screen.getByText(/Nothing logged yet/)).toBeInTheDocument();
  });

  it("renders one legend entry per drawn category", () => {
    render(<AccumulationChart buckets={BUCKETS} />);
    expect(screen.getByText("Work")).toBeInTheDocument();
    expect(screen.getByText("Learning")).toBeInTheDocument();
    expect(screen.queryByText("Sleep")).not.toBeInTheDocument();
  });
});