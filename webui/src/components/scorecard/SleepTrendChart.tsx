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

import type { ScorecardSleepNight } from "@/api/types";
import { formatMinutes } from "@/lib/format";
import {
  BANDS,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  formatAxisMinutes,
} from "@/lib/scorecard";

/**
 * The sleep trend: the trailing seven nights, oldest first.
 *
 * Each bar is colored by the sleep band (good is green, short and long
 * are amber, an unlogged night is muted), and the 7h and 8h edges are
 * reference lines, so a night's position against the band is the
 * reading. The chart is the view of the API's `sleep_nights`.
 */
export function SleepTrendChart({ nights }: { nights: ScorecardSleepNight[] }) {
  const data = nights.map((n) => ({ ...n, level: sleepBand(n.minutes) }));
  // The top of the axis: a multiple of two hours, at least to the good
  // band, so the quarter ticks read as whole hours.
  const rawTop = Math.max(BANDS.sleep.target * 1.1, ...nights.map((n) => n.minutes));
  const top = Math.max(480, Math.ceil(rawTop / 120) * 120);
  const ticks: Array<number> = [];
  for (let v = 0; v <= top; v += 120) ticks.push(v);
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 3" />
          <XAxis
            dataKey="night"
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
            ticks={ticks}
            tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ fill: "var(--panel-muted)", opacity: 0.5 }}
            labelFormatter={(_, payload) => dayLabel(payload?.[0]?.payload?.night ?? "")}
            formatter={(value) => [
              `${formatMinutes(Number(value))} sleep`,
              "",
            ]}
            contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
            itemStyle={CHART_TOOLTIP_ITEM_STYLE}
            labelStyle={CHART_TOOLTIP_LABEL_STYLE}
          />
          <ReferenceLine
            y={BANDS.sleep.floor}
            stroke="var(--ink-muted)"
            strokeDasharray="4 4"
          />
          <ReferenceLine
            y={BANDS.sleep.target}
            stroke="var(--ink-muted)"
            strokeDasharray="4 4"
            label={{
              value: "8h",
              position: "insideTopRight",
              fill: "var(--ink-muted)",
              fontSize: 10,
            }}
          />
          <Bar dataKey="minutes" radius={[3, 3, 0, 0]}>
            {data.map((n) => (
              <Cell key={n.night} fill={bandFill(n.level)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** The band of a night, in minutes. */
function sleepBand(minutes: number): "none" | "short" | "good" | "long" {
  if (minutes <= 0) return "none";
  if (minutes < BANDS.sleep.floor) return "short";
  if (minutes <= BANDS.sleep.target) return "good";
  return "long";
}

/** The fill of a band: good is green, the rest amber, unlogged muted. */
function bandFill(level: "none" | "short" | "good" | "long"): string {
  switch (level) {
    case "good":
      return "#10b981";
    case "short":
    case "long":
      return "#f59e0b";
    case "none":
      return "var(--ink-muted)";
  }
}

/** The label of a night: the short weekday. */
function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { weekday: "short" });
}
