import type { ScorecardWindowDay } from "@/api/types";
import { levelLabel, levelTone, type ScorecardLevel } from "@/lib/scorecard";
import { cn } from "@/lib/utils";

/** One row of the heatmap: the day's rule and the level it carries. */
export interface HeatmapRow {
  /** The row's name, as it reads on the left. */
  label: string;
  /** The day's level for this row. */
  level: (day: ScorecardWindowDay) => ScorecardLevel;
}

/** The rows of the month heatmap, from the band and level definitions. */
export const HEATMAP_ROWS: ReadonlyArray<HeatmapRow> = [
  { label: "Work floor", level: (day) => day.work_level },
  { label: "Sleep enough", level: (day) => day.sleep_level },
  { label: "Workout done", level: (day) => day.workout_level },
  { label: "Learning done", level: (day) => day.learning_level },
  { label: "Tasks done", level: (day) => day.tasks_level },
];

/** The fill of a level: green at or above the band, amber below, neutral when none. */
const TONE_FILL: Record<ReturnType<typeof levelTone>, string> = {
  good: "bg-emerald-500/80",
  warn: "bg-amber-500/80",
  neutral: "bg-panel-muted",
};

/**
 * The month heatmap: the days of the month as columns, the achievement
 * levels as rows.
 *
 * The API emits the level of every row for every day; the browser
 * draws the cells. The grid sits in its own horizontal scroller on a
 * phone (a month is up to 31 columns), with the row labels pinned on
 * the left.
 */
export function MonthHeatmap({ days }: { days: ScorecardWindowDay[] }) {
  if (days.length === 0) {
    return <p className="text-body text-ink-muted">No days in this month yet.</p>;
  }
  return (
    <div className="flex gap-2">
      <div className="flex shrink-0 flex-col justify-start gap-1 pt-6">
        {HEATMAP_ROWS.map((row) => (
          <p
            key={row.label}
            className="flex h-5 items-center text-label text-ink-muted"
          >
            {row.label}
          </p>
        ))}
      </div>
      <div className="scrollbar-hidden min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div
          role="img"
          aria-label={`Achievement heatmap for ${days.length} days: ${HEATMAP_ROWS.map(
            (row) =>
              `${row.label}: ${days.filter((day) => levelTone(row.level(day)) === "good").length} of ${days.length} days met`,
          ).join("; ")}`}
          className="grid min-w-max gap-1"
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {/* The day numbers, one per column. */}
          {days.map((day) => (
            <p
              key={`header-${day.day}`}
              className="text-center text-label text-ink-muted tabular-nums"
            >
              {day.day.slice(8)}
            </p>
          ))}
          {HEATMAP_ROWS.map((row) =>
            days.map((day) => {
              const level = row.level(day);
              return (
                <span
                  key={`${row.label}-${day.day}`}
                  title={`${row.label}, ${day.day}: ${levelLabel(level)}`}
                  className={cn("block h-5 rounded-[2px]", TONE_FILL[levelTone(level)])}
                />
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}