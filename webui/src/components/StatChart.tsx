import { useMemo } from "react";

import type { DailyPoint, TimeLogCategory } from "@/api/types";
import { categoryLabel } from "@/lib/focus";

/**
 * The daily activity chart.
 *
 * A stacked bar chart of the minutes per day, one stack per
 * category. It is plain SVG: there is no chart library, and no
 * canvas. The browser draws the rectangles, and the numbers come from
 * the API's rollup.
 *
 * The chart is a view of the API's `daily` section: the browser does
 * not count the rows it received, it draws the days the API reported.
 */

export interface StatChartProps {
  /** The daily points of the rollup. */
  daily: DailyPoint[];
}

/** The width of the drawing surface. The SVG scales with the page. */
const VIEW_WIDTH = 720;

/** The height of the drawing surface. */
const VIEW_HEIGHT = 320;

/** The room above the plot for the total labels. */
const TOP_MARGIN = 24;

/** The room below the plot for the day labels. */
const BOTTOM_MARGIN = 28;

/** The room on the left for the hour axis. */
const LEFT_MARGIN = 44;

/** The room on the right. */
const RIGHT_MARGIN = 8;

/** The categories, in the order they are stacked. */
const STACK_ORDER: ReadonlyArray<TimeLogCategory> = [
  "work",
  "learning",
  "workout",
  "family",
  "personal",
  "housework",
  "break",
  "sleep",
  "play",
  "other",
];

/** The fill of every category. The tailwind class, so dark mode works. */
const CATEGORY_FILL: Record<string, string> = {
  work: "fill-brand",
  learning: "fill-violet-500",
  workout: "fill-emerald-500",
  family: "fill-rose-500",
  personal: "fill-amber-500",
  housework: "fill-orange-600",
  break: "fill-teal-400",
  sleep: "fill-indigo-400",
  play: "fill-sky-500",
  other: "fill-ink-muted",
};

/** The background of every category's legend swatch. */
const CATEGORY_SWATCH: Record<string, string> = {
  work: "bg-brand",
  learning: "bg-violet-500",
  workout: "bg-emerald-500",
  family: "bg-rose-500",
  personal: "bg-amber-500",
  housework: "bg-orange-600",
  break: "bg-teal-400",
  sleep: "bg-indigo-400",
  play: "bg-sky-500",
  other: "bg-ink-muted",
};

/** The label of a day: the weekday and the day of the month. */
function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
}

/** The label of a number of hours. */
function hoursLabel(minutes: number): string {
  const hours = minutes / 60;
  if (hours === 0) return "0";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  return `${Math.round(hours * 10) / 10}h`;
}

/**
 * The daily activity chart.
 */
export function StatChart({ daily }: StatChartProps) {
  const plotWidth = VIEW_WIDTH - LEFT_MARGIN - RIGHT_MARGIN;
  const plotHeight = VIEW_HEIGHT - TOP_MARGIN - BOTTOM_MARGIN;

  const { maxMinutes, barWidth, points } = useMemo(() => {
    const max = daily.reduce((highest, point) => Math.max(highest, point.minutes), 0);
    const width = daily.length > 0 ? plotWidth / daily.length : plotWidth;
    const bar = Math.max(4, Math.min(width * 0.62, 48));
    return {
      maxMinutes: max,
      barWidth: bar,
      points: daily.map((point, index) => ({
        point,
        x: LEFT_MARGIN + index * width + (width - bar) / 2,
      })),
    };
  }, [daily, plotWidth]);

  const scale = maxMinutes > 0 ? plotHeight / maxMinutes : 0;
  const hourSteps = 4;
  const hours = maxMinutes / 60;

  return (
    <div className="space-y-3">
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Minutes of focus per day, ${daily.length} days`}
      >
        {/* The hour grid and its labels. */}
        {Array.from({ length: hourSteps + 1 }, (_, step) => {
          const value = (hours * step) / hourSteps;
          const y = TOP_MARGIN + plotHeight - (plotHeight * step) / hourSteps;
          return (
            <g key={step}>
              <line
                x1={LEFT_MARGIN}
                x2={VIEW_WIDTH - RIGHT_MARGIN}
                y1={y}
                y2={y}
                className="stroke-line"
                strokeWidth={1}
              />
              <text x={LEFT_MARGIN - 8} y={y + 4} textAnchor="end" className="fill-ink-muted text-[10px]">
                {Math.round(value * 10) / 10}h
              </text>
            </g>
          );
        })}

        {/* The bars, one stack per day. */}
        {points.map(({ point, x }) => {
          let cursor = TOP_MARGIN + plotHeight;
          const total = point.minutes;
          return (
            <g key={point.day}>
              {STACK_ORDER.map((category) => {
                const minutes = point.minutes_by_category?.[category] ?? 0;
                if (minutes <= 0) return null;
                const height = minutes * scale;
                cursor -= height;
                return (
                  <rect
                    key={category}
                    x={x}
                    y={cursor}
                    width={barWidth}
                    height={Math.max(height, 0.5)}
                    className={CATEGORY_FILL[category] ?? CATEGORY_FILL.other}
                  />
                );
              })}
              <text
                x={x + barWidth / 2}
                y={cursor - 6}
                textAnchor="middle"
                className="fill-ink-muted text-[10px]"
              >
                {hoursLabel(total)}
              </text>
              <text
                x={x + barWidth / 2}
                y={VIEW_HEIGHT - 8}
                textAnchor="middle"
                className="fill-ink-muted text-[10px]"
              >
                {dayLabel(point.day)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {STACK_ORDER.map((category) => (
          <span key={category} className="flex items-center gap-1.5 text-label text-ink-muted">
            <span
              aria-hidden="true"
              className={`size-2.5 rounded-sm ${CATEGORY_SWATCH[category] ?? CATEGORY_SWATCH.other}`}
            />
            {categoryLabel(category)}
          </span>
        ))}
      </div>
    </div>
  );
}
