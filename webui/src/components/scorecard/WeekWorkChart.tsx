import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";


import { formatMinutes } from "@/lib/format";
import {
  axisTicksFor,
  BANDS,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  formatAxisMinutes,
} from "@/lib/scorecard";

/**
 * The week chart: one bar per day of the window, Monday to Sunday.
 *
 * The floor and the target are drawn as reference lines, so the bars
 * are read against the design's bands, not against each other. Today's
 * bar is solid, the earlier days are lighter. The chart is the view of
 * the window's days: the browser draws the days it is given, it does
 * not count. The weekend is on the chart (D3) but not in the readings.
 */
export function WeekWorkChart({
  weekDays,
  today,
}: {
  weekDays: ReadonlyArray<{ day: string; work_minutes: number }>;
  today: string;
}) {
  const data = weekDays.map((d) => ({ ...d, isToday: d.day === today }));
  // The top of the axis: the higher of the good band and the tallest bar,
  // rounded up to a whole hour so the quarter ticks read as hours too.
  const rawTop = Math.max(BANDS.dayWork.target, ...weekDays.map((d) => d.work_minutes)) * 1.15;
  const top = Math.max(60, Math.ceil(rawTop / 60) * 60);
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3" />
          <XAxis
            dataKey="day"
            tickFormatter={dayLabel}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
            interval={0}
          />
          <YAxis
            tickFormatter={(v: number) => formatAxisMinutes(v)}
            tickLine={false}
            axisLine={false}
            width={40}
            domain={[0, top]}
            ticks={axisTicksFor(top)}
            tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ fill: "var(--panel-muted)", opacity: 0.5 }}
            labelFormatter={(_, payload) =>
              dayLabel(payload?.[0]?.payload?.day ?? "")
            }
            formatter={(value) => [`${formatMinutes(Number(value))} work`, ""]}
            contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
            itemStyle={CHART_TOOLTIP_ITEM_STYLE}
            labelStyle={CHART_TOOLTIP_LABEL_STYLE}
          />
          <ReferenceLine
            y={BANDS.dayWork.floor}
            stroke="var(--ink-muted)"
            strokeDasharray="4 4"
            label={{
              value: "floor",
              position: "insideTopRight",
              fill: "var(--ink-muted)",
              fontSize: 10,
            }}
          />
          <ReferenceLine
            y={BANDS.dayWork.target}
            stroke="var(--ink-muted)"
            strokeDasharray="4 4"
            label={{
              value: "good",
              position: "insideTopRight",
              fill: "var(--ink-muted)",
              fontSize: 10,
            }}
          />
          <Bar dataKey="work_minutes" radius={[3, 3, 0, 0]}>
            {data.map((d) => (
              <Cell
                key={d.day}
                fill="var(--brand)"
                fillOpacity={d.isToday ? 1 : 0.45}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The label of a day: the short weekday. */
function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { weekday: "short" });
}
