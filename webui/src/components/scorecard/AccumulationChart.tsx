import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { ScorecardBucket } from "@/api/types";
import { CATEGORY_HEX, CATEGORY_ORDER } from "@/lib/categoryColors";
import { categoryLabel } from "@/lib/focus";
import { formatMinutes } from "@/lib/format";
import {
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  formatAxisMinutes,
} from "@/lib/scorecard";

/** The categories the accumulation chart never draws: sleep is its own story. */
const EXCLUDED: ReadonlyArray<string> = ["sleep"];

/** One point of the running total, as Recharts reads it. */
export interface AccumulationPoint {
  /** The label of the point: an hour of the day, or a day of the window. */
  label: string;
  /** The running total per category, in minutes. */
  totals: Record<string, number>;
}

/**
 * The running total of the buckets, per category.
 *
 * The buckets carry the minutes of each point; the chart accumulates
 * them, the way the waffle computes its shares. Sleep is excluded:
 * the brief asks for the session types, not the night. A category
 * with no minutes anywhere in the window is not drawn.
 */
export function accumulationSeries(buckets: ScorecardBucket[]): {
  points: AccumulationPoint[];
  categories: Array<string>;
} {
  const running: Record<string, number> = {};
  const points: AccumulationPoint[] = buckets.map((bucket) => {
    const totals: Record<string, number> = {};
    for (const category of CATEGORY_ORDER) {
      if (EXCLUDED.includes(category)) continue;
      running[category] = (running[category] ?? 0) + (bucket.minutes_by_category[category] ?? 0);
      totals[category] = running[category];
    }
    return { label: pointLabel(bucket), totals };
  });
  const categories = CATEGORY_ORDER.filter(
    (category) => !EXCLUDED.includes(category) && points.some((point) => (point.totals[category] ?? 0) > 0),
  );
  return { points, categories };
}

/** The label of a bucket: the hour of the day, or the day itself. */
function pointLabel(bucket: ScorecardBucket): string {
  if (bucket.hour !== null) return `${String(bucket.hour).padStart(2, "0")}:00`;
  const date = new Date(`${bucket.day}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? bucket.day
    : date.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
}

/**
 * The accumulation chart: the running total of the session types,
 * over the window.
 *
 * One line per category that carries minutes, sleep excluded. The
 * same component serves the Today tab (24 hourly buckets) and the
 * month tab (one bucket per day): the page labels the points, the
 * chart draws the totals. The legend lists only what is drawn.
 */
export function AccumulationChart({ buckets }: { buckets: ScorecardBucket[] }) {
  const { points, categories } = accumulationSeries(buckets);
  if (categories.length === 0) {
    return (
      <p className="text-body text-ink-muted">
        Nothing logged yet: the accumulation starts with the first session.
      </p>
    );
  }
  const data = points.map((point) => ({ label: point.label, ...point.totals }));
  const top = Math.max(...points.flatMap((point) => categories.map((c) => point.totals[c] ?? 0)));
  return (
    <div className="space-y-3">
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              tickFormatter={(v: number) => formatAxisMinutes(v)}
              tickLine={false}
              axisLine={false}
              width={40}
              domain={[0, Math.max(60, Math.ceil(top * 1.1 / 60) * 60)]}
              tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
            />
            <Tooltip
              labelFormatter={(label) => String(label)}
              formatter={(value, name) => [`${formatMinutes(Number(value))}`, categoryLabel(String(name))]}
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
            />
            {categories.map((category) => (
              <Line
                key={category}
                type="monotone"
                dataKey={category}
                name={category}
                stroke={CATEGORY_HEX[category] ?? CATEGORY_HEX.other}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
        {categories.map((category) => (
          <li key={category} className="flex items-center gap-1.5 text-label text-ink-muted">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: CATEGORY_HEX[category] ?? CATEGORY_HEX.other }}
            />
            {categoryLabel(category)}
          </li>
        ))}
      </ul>
    </div>
  );
}