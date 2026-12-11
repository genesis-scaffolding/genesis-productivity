import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import type { TimeLogCategory } from "@/lib/focus";
import { categoryLabel } from "@/lib/focus";
import { CATEGORY_HEX, CATEGORY_ORDER } from "@/lib/categoryColors";
import { formatMinutes } from "@/lib/format";
import {
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
} from "@/lib/scorecard";

/**
 * The life-balance composition: the ten categories over the trailing
 * 30 days, as a donut.
 *
 * The chart is the view of the API's `minutes_by_category` (minutes,
 * over the trailing 30): the browser draws the categories it is given
 * and the share each one takes. Categories with no minutes are not
 * drawn; the legend lists only what is there.
 */
export function CompositionChart({
  minutesByCategory,
}: {
  minutesByCategory: Record<string, number>;
}) {
  const data = CATEGORY_ORDER.filter((cat) => (minutesByCategory[cat] ?? 0) > 0).map((cat) => ({
    category: cat as TimeLogCategory,
    minutes: minutesByCategory[cat] ?? 0,
  }));
  const total = data.reduce((sum, row) => sum + row.minutes, 0);
  if (total <= 0) return null;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="minutes"
              nameKey="category"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={2}
              stroke="var(--panel)"
              strokeWidth={1}
              isAnimationActive={false}
            >
              {data.map((row) => (
                <Cell key={row.category} fill={CATEGORY_HEX[row.category] ?? CATEGORY_HEX.other} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value, name) => [
                `${formatMinutes(Number(value))} (${Math.round(((Number(value) / total) * 100))}%)`,
                categoryLabel(String(name)),
              ]}
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
              wrapperStyle={{ zIndex: 10 }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-figure leading-none font-semibold text-ink tabular-nums">
            {formatMinutes(total)}
          </span>
          <span className="text-label text-ink-muted">30 days</span>
        </div>
      </div>
      <ul className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 self-center">
        {data.map((row) => (
          <li key={row.category} className="flex items-center gap-1.5 text-label text-ink-muted">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: CATEGORY_HEX[row.category] ?? CATEGORY_HEX.other }}
            />
            <span className="truncate">{categoryLabel(row.category)}</span>
            <span className="ml-auto tabular-nums">{formatMinutes(row.minutes)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
