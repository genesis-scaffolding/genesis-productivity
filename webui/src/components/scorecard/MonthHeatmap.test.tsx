import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ScorecardWindowDay } from "@/api/types";

import { MonthHeatmap } from "./MonthHeatmap";

function day(overrides: Partial<ScorecardWindowDay> = {}): ScorecardWindowDay {
  return {
    day: "2026-12-01",
    work_minutes: 120,
    work_level: "floor",
    sleep_minutes: 460,
    sleep_level: "good",
    workout_minutes: 30,
    workout_level: "met",
    learning_minutes: 0,
    learning_level: "none",
    family_minutes: 0,
    tasks_completed: 1,
    tasks_level: "floor",
    ...overrides,
  };
}

describe("the month heatmap", () => {
  it("draws five rows and one column per day", () => {
    const { container } = render(
      <MonthHeatmap days={[day(), day({ day: "2026-12-02", work_level: "missed" })]} />,
    );
    expect(screen.getByText("Work floor")).toBeInTheDocument();
    expect(screen.getByText("Sleep enough")).toBeInTheDocument();
    expect(screen.getByText("Workout done")).toBeInTheDocument();
    expect(screen.getByText("Learning done")).toBeInTheDocument();
    expect(screen.getByText("Tasks done")).toBeInTheDocument();
    // 2 header numbers + 5 rows * 2 days of cells.
    const grid = container.querySelector('[role="img"]');
    expect(grid?.children.length).toBe(2 + 10);
  });

  it("colours cells by the level's tone and titles them with the level", () => {
    const { container } = render(<MonthHeatmap days={[day()]} />);
    const workCell = container.querySelector('[title="Work floor, 2026-12-01: At floor"]');
    expect(workCell).not.toBeNull();
    expect(workCell?.className).toContain("bg-amber-500/80");
    const sleepCell = container.querySelector('[title="Sleep enough, 2026-12-01: Good"]');
    expect(sleepCell?.className).toContain("bg-emerald-500/80");
    const learningCell = container.querySelector('[title="Learning done, 2026-12-01: None"]');
    expect(learningCell?.className).toContain("bg-panel-muted");
  });

  it("summarises the rows in the image label", () => {
    render(<MonthHeatmap days={[day(), day({ day: "2026-12-02", workout_level: "none" })]} />);
    expect(screen.getByRole("img")).toHaveAccessibleName(/Workout done: 1 of 2 days met/);
  });

  it("renders the empty state for no days", () => {
    render(<MonthHeatmap days={[]} />);
    expect(screen.getByText("No days in this month yet.")).toBeInTheDocument();
  });
});