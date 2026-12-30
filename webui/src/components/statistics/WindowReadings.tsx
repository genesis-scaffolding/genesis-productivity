import type { ScorecardWindow } from "@/api/types";
import { Reading } from "@/components/scorecard/Reading";
import { formatMinutes } from "@/lib/format";

/**
 * The four glance-style boxes of a window: per work day, days at
 * floor, family time, tasks done.
 *
 * The week and the month tabs share them; only the delta line differs
 * (vs last week, vs last month). The family line names the floor of
 * the window, which is the month's 120 minutes scaled by length.
 */
export function WindowReadings({
  window,
  deltaLabel,
}: {
  window: ScorecardWindow;
  /** The delta line's comparison: "vs last week" or "vs last month". */
  deltaLabel: string;
}) {
  const delta = Math.round(window.delta_minutes);
  const familyFloor =
    window.kind === "month" ? 120 : Math.round((120 * daysInWindow(window)) / 30);
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Reading
        label="Per work day"
        figure={formatMinutes(window.work_minutes_per_work_day)}
        level={window.work_level}
        line={`${delta >= 0 ? "+" : ""}${delta}m ${deltaLabel}`}
      />
      <Reading
        label="Days at floor"
        figure={`${window.floor_days}/${window.active_days}`}
        level={window.floor_days > 0 ? "partial" : "none"}
        line="Work days meeting the daily floor"
      />
      <Reading
        label="Family time"
        figure={formatMinutes(window.family_minutes)}
        level={window.family_level}
        line={`Floor is ${familyFloor}m ${window.kind === "month" ? "a month" : "in this window"}`}
      />
      <Reading
        label="Tasks done"
        figure={window.tasks_completed}
        level={window.tasks_completed_level}
        line={window.kind === "week" ? "In the selected week" : "In the calendar month"}
      />
    </div>
  );
}

/** The number of calendar days in the window. */
function daysInWindow(window: ScorecardWindow): number {
  const start = Date.parse(`${window.start}T00:00:00Z`);
  const end = Date.parse(`${window.end}T00:00:00Z`);
  return Number.isNaN(start) || Number.isNaN(end) ? 0 : Math.round((end - start) / 86_400_000) + 1;
}