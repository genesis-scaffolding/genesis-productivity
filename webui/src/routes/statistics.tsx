import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useRefreshStatisticsOnSessionEnd, useStatistics } from "@/api/queries";
import type { StatisticsPeriod } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { CardSkeleton, PanelSkeleton } from "@/components/LoadingStates";
import { PageHeader } from "@/components/PageHeader";
import { RecentSessionsTable } from "@/components/RecentSessionsTable";
import { StatStrip } from "@/components/StatStrip";
import { StatChart } from "@/components/StatChart";
import { CompositionChart } from "@/components/scorecard/CompositionChart";
import { Glance } from "@/components/scorecard/Glance";
import { BandMeter, LevelBadge, Reading } from "@/components/scorecard/Reading";
import { SleepTrendChart } from "@/components/scorecard/SleepTrendChart";
import { WeekWorkChart } from "@/components/scorecard/WeekWorkChart";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDuration, formatMinutes } from "@/lib/format";
import { categoryLabel } from "@/lib/focus";
import { BANDS } from "@/lib/scorecard";

/**
 * The statistics page.
 *
 * A scorecard: the glance (today, streak, this week, last night) is
 * always the same, because the design's readings ignore the selected
 * period. The period selector still drives the details section at the
 * bottom: the KPI strip, the by-category table, the daily chart, the
 * by-task table and the recent sessions.
 *
 * The period lives in the URL, so a window is shareable and the back
 * button works.
 */

/** The periods, in the order the selector shows them. */
const PERIODS: Array<{ value: StatisticsPeriod; label: string }> = [
  { value: "today", label: "Today" },
  { value: "this-week", label: "This week" },
  { value: "this-month", label: "This month" },
  { value: "last-30-days", label: "Last 30 days" },
  { value: "all-time", label: "All time" },
];

/** The period the page starts with. */
const DEFAULT_PERIOD: StatisticsPeriod = "this-week";

/** The period of a query string. An unknown value is the default. */
function periodFromSearchParams(params: URLSearchParams): StatisticsPeriod {
  const raw = params.get("period");
  const found = PERIODS.find((period) => period.value === raw);
  return found?.value ?? DEFAULT_PERIOD;
}

/**
 * The statistics page.
 */
export function Statistics() {
  const [searchParams, setSearchParams] = useSearchParams();
  const period = periodFromSearchParams(searchParams);
  const query = useStatistics(period);
  // The rollup counts the completed sessions, so it follows a session
  // that ends on the server. The running-session poll is the signal.
  useRefreshStatisticsOnSessionEnd();
  const [logging, setLogging] = useState(false);

  const stats = query.data;
  const scorecard = stats?.scorecard;

  const header = (
    <PageHeader
      title="Statistics"
      caption="Where you are, and how the week went."
      actions={
        <Select
          value={period}
          onValueChange={(value) => {
            const next = new URLSearchParams(searchParams);
            next.set("period", value);
            setSearchParams(next);
          }}
        >
          <SelectTrigger className="w-40" aria-label="Period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );

  // The answer has not arrived: the page draws its own shape as
  // placeholders. A box that says "loading" says nothing about the
  // page that is coming (ADR-046).
  if (!stats || !scorecard) {
    return (
      <div className="space-y-6">
        {header}
        <StatisticsLoading />
      </div>
    );
  }

  const kpis = stats.kpis;
  const hasSessions = kpis.session_count > 0;

  // The sessions that are not aligned to a task: the total minus the
  // aligned ones. The gym, the reading and the other activities that
  // belong to no task.
  const alignedCount = stats.by_task.reduce((sum, row) => sum + row.count, 0);
  const alignedSeconds = stats.by_task.reduce((sum, row) => sum + row.total_seconds, 0);
  const unalignedCount = kpis.session_count - alignedCount;
  const unalignedSeconds = kpis.total_minutes * 60 - alignedSeconds;

  return (
    <div className="space-y-6">
      {header}

      {/* The glance: always the same, period-independent. */}
      <Glance day={scorecard.day} week={scorecard.week} rolling={scorecard.rolling} />

      {/* The scan: how the work week went. */}
      <section className="space-y-3" aria-label="This week">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lead font-semibold text-ink">This week</h3>
          <p className="text-body text-ink-muted">
            {scorecard.week.floor_days}/5 work days at the {Math.round(BANDS.dayWork.floor)}m floor
            , {scorecard.week.active_days} active
          </p>
        </div>
        <Card>
          <CardContent className="space-y-4 p-4">
            <WeekWorkChart
              weekDays={scorecard.week_days}
              today={scorecard.as_of}
            />
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-4">
              <Counter
                label="Gym days"
                value={scorecard.week.gym_days}
                level={scorecard.week.gym_days_level}
              />
              <Counter
                label="Learning days"
                value={scorecard.week.learning_days}
                level={scorecard.week.learning_days_level}
              />
              <Counter
                label="Late starts"
                value={scorecard.week.late_start_days}
                level={scorecard.week.late_start_days === 0 ? "clean" : "minor"}
              />
              <Counter
                label="Tasks done"
                value={scorecard.week.tasks_completed}
                level={scorecard.week.tasks_completed >= 3 ? "good" : "none"}
              />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* The study: is it sustainable. */}
      <section className="space-y-3" aria-label="Sustainability">
        <h3 className="text-lead font-semibold text-ink">Sustainability</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
                Sleep, last 7 nights
              </p>
              <SleepTrendChart nights={scorecard.sleep_nights} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4 p-4">
              <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
                Rhythm, today
              </p>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-body">
                  <span className="text-ink-muted">Breaks</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-ink">
                      {Math.round(scorecard.day.break_ratio * 100)}% of work
                    </span>
                    <LevelBadge level={scorecard.day.break_ratio_level} />
                  </span>
                </div>
                <BandMeter
                  value={scorecard.day.break_ratio}
                  max={BANDS.breakRatio.top}
                  ticks={[BANDS.breakRatio.low, BANDS.breakRatio.high]}
                />
                <p className="text-label text-ink-muted">
                  The good band is 15% to 25% of work time.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-body">
                  <span className="text-ink-muted">Work in the 08-16 window</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-ink">
                      {Math.round(scorecard.day.window_utilisation * 100)}%
                    </span>
                    <LevelBadge level={scorecard.day.window_utilisation_level} />
                  </span>
                </div>
                <BandMeter
                  value={scorecard.day.window_utilisation}
                  max={1}
                  ticks={[BANDS.window.floor, BANDS.window.target]}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-body">
                  <span className="text-ink-muted">Work outside the window</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-ink">
                      {formatMinutes(scorecard.day.off_window_minutes)}
                    </span>
                    <LevelBadge level={scorecard.day.off_window_level} />
                  </span>
                </div>
                <p className="text-label text-ink-muted">
                  The minutes you want to keep small: the work that spills past 16:00.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
              Life balance, last 30 days
            </p>
            {(scorecard.life_balance.work_minutes > 0 ||
              scorecard.life_balance.non_work_minutes > 0) ? (
              <CompositionChart minutesByCategory={scorecard.minutes_by_category} />
            ) : (
              <p className="text-body text-ink-muted">
                Nothing logged in the last 30 days yet.
              </p>
            )}
            <p className="text-label text-ink-muted">
              {workShareLine(scorecard.life_balance)}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* The inspect: the month, the effectiveness, the details. */}
      <section className="space-y-3" aria-label="This month">
        <h3 className="text-lead font-semibold text-ink">This month</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Reading
            label="Per work day"
            figure={formatMinutes(scorecard.month.work_minutes_per_work_day)}
            level={scorecard.month.work_level}
            line={`${Math.round(scorecard.month.month_over_month_delta) >= 0 ? "+" : ""}${Math.round(scorecard.month.month_over_month_delta)}m vs last month`}
          />
          <Reading
            label="Days at floor"
            figure={`${scorecard.month.floor_days}/${scorecard.month.active_days}`}
            level={scorecard.month.floor_days > 0 ? "partial" : "none"}
            line="Work days meeting the daily floor"
          />
          <Reading
            label="Family time"
            figure={formatMinutes(scorecard.month.family_minutes)}
            level={scorecard.month.family_level}
            line="Floor is 120m a month"
          />
          <Reading
            label="Tasks done"
            figure={scorecard.month.tasks_completed}
            level={scorecard.month.tasks_completed >= 3 ? "good" : "none"}
            line="In the calendar month"
          />
        </div>
      </section>

      <section className="space-y-3" aria-label="Effectiveness">
        <h3 className="text-lead font-semibold text-ink">Effectiveness, last 30 days</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Reading
            label="Cycle time, median"
            figure={formatMinutes(scorecard.cycle_time.median_minutes)}
            level={scorecard.cycle_time.level}
            line="From creation to completion"
          />
          <Reading
            label="Cycle time, p85"
            figure={formatMinutes(scorecard.cycle_time.p85_minutes)}
            level={scorecard.cycle_time.level}
            line="The slow side of the last 30 days"
          />
          <Reading
            label="Tasks completed"
            figure={scorecard.cycle_time.completed}
            level={scorecard.cycle_time.completed >= 3 ? "good" : "none"}
            line="In the last 30 days"
          />
        </div>
      </section>

      <DetailsSection
        period={period}
        hasSessions={hasSessions}
        kpis={kpis}
        byCategory={stats.by_category}
        daily={stats.daily}
        byTask={stats.by_task}
        recent={stats.recent}
        tasksCompleted={stats.tasks_completed}
        unalignedCount={unalignedCount}
        unalignedSeconds={unalignedSeconds}
        onLogPast={() => setLogging(true)}
      />

      {logging ? <LogSessionDialog key="log-past" open onOpenChange={setLogging} /> : null}
    </div>
  );
}

/**
 * The statistics page's own shape, as placeholders.
 *
 * The page is a glance of four readings and a chart. While the
 * answer is on its way the page draws that shape as placeholders, so
 * the reader sees a page that is coming and not a box that says
 * "loading" (ADR-046).
 */
function StatisticsLoading() {
  return (
    <div className="space-y-6">
      <section aria-label="Glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <CardSkeleton key={`glance-${index}`} />
        ))}
      </section>
      <PanelSkeleton />
    </div>
  );
}

/** The work share of the logged time, in words. */
function workShareLine(balance: { work_minutes: number; non_work_minutes: number }): string {
  const total = balance.work_minutes + balance.non_work_minutes;
  if (total <= 0) return "Nothing logged in the last 30 days yet.";
  const workShare = Math.round((balance.work_minutes / total) * 100);
  return `Work is ${workShare}% of the ${formatMinutes(total)} logged, ${formatMinutes(
    balance.non_work_minutes,
  )} of it not work.`;
}

/**
 * One counter of the scan's row: a number, a level, a label.
 */
function Counter({
  label,
  value,
  level,
}: {
  label: string;
  value: number;
  level: Parameters<typeof LevelBadge>[0]["level"];
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-title leading-none font-semibold text-ink tabular-nums">{value}</span>
        <LevelBadge level={level} />
      </div>
      <p className="text-label text-ink-muted">{label}</p>
    </div>
  );
}

/**
 * The details of the selected period: the rollup the page used to be.
 *
 * The KPI strip, the by-category table, the daily chart, the by-task
 * table and the recent sessions, unchanged. The period selector drives
 * only this section.
 */
function DetailsSection({
  period,
  hasSessions,
  kpis,
  byCategory,
  daily,
  byTask,
  recent,
  tasksCompleted,
  unalignedCount,
  unalignedSeconds,
  onLogPast,
}: {
  period: StatisticsPeriod;
  hasSessions: boolean;
  kpis: { total_minutes: number; session_count: number; avg_minutes: number };
  byCategory: Array<{ category: string; total_seconds: number; count: number }>;
  daily: Array<{ day: string; minutes: number; minutes_by_category: Record<string, number> }>;
  byTask: Array<{ title: string; count: number; total_seconds: number; avg_seconds: number }>;
  recent: Array<{
    uid: string;
    start: string;
    label: string;
    task_title: string;
    mode: "countdown" | "countup";
    duration_seconds: number;
    category: string;
  }>;
  tasksCompleted: number;
  unalignedCount: number;
  unalignedSeconds: number;
  onLogPast: () => void;
}) {
  const periodLabel = PERIODS.find((p) => p.value === period)?.label ?? period;
  return (
    <section className="space-y-3 border-t border-line pt-5" aria-label="Details">
      <h3 className="text-lead font-semibold text-ink">Details, {periodLabel.toLowerCase()}</h3>
      <StatStrip
        figures={[
          {
            label: "Total time",
            value: `${Math.round(kpis.total_minutes)} min`,
            caption: `Across ${kpis.session_count} sessions`,
          },
          {
            label: "Sessions completed",
            value: kpis.session_count,
            caption: "In the selected period",
          },
          {
            label: "Avg session",
            value: `${Math.round(kpis.avg_minutes)} min`,
            caption: "Per session",
          },
          {
            label: "Tasks completed",
            value: tasksCompleted,
            caption: "In the selected period",
          },
        ]}
      />

      <section className="space-y-3">
        <h4 className="text-body font-semibold text-ink">By category</h4>
        {!hasSessions ? (
          <EmptyState title="No completed sessions in this period yet." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Sessions</TableHead>
                    <TableHead className="text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byCategory.map((row) => (
                    <TableRow key={row.category}>
                      <TableCell>{categoryLabel(row.category)}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className="text-right">
                        {formatDuration(row.total_seconds)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h4 className="text-body font-semibold text-ink">Daily activity</h4>
        <p className="text-body text-ink-muted">
          Hours per day, in local time, stacked by category.
        </p>
        {daily.length === 0 ? (
          <EmptyState title="No completed sessions in this period yet." />
        ) : (
          <Card>
            <CardContent>
              <StatChart daily={daily} />
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h4 className="text-body font-semibold text-ink">By task</h4>
        <p className="text-body text-ink-muted">Aligned sessions grouped by task.</p>
        {byTask.length === 0 ? (
          <EmptyState title="No aligned sessions in this period." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Task</TableHead>
                    <TableHead className="text-right">Sessions</TableHead>
                    <TableHead className="text-right">Total time</TableHead>
                    <TableHead className="text-right">Average</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byTask.map((row) => (
                    <TableRow key={row.title}>
                      <TableCell className="max-w-64 truncate">{row.title}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className="text-right">
                        {formatDuration(row.total_seconds)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatDuration(row.avg_seconds)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-body font-semibold text-ink">Recent sessions</h4>
          <Button type="button" variant="outline" size="sm" onClick={onLogPast}>
            Log past session
          </Button>
        </div>
        {recent.length === 0 ? (
          <EmptyState title="No completed sessions in this period." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <RecentSessionsTable
                sessions={recent as Parameters<typeof RecentSessionsTable>[0]["sessions"]}
              />
            </CardContent>
          </Card>
        )}
        {unalignedCount > 0 ? (
          <p className="text-body text-ink-muted">
            Unaligned: {unalignedCount} sessions, {formatDuration(unalignedSeconds)} (the gym, the
            reading, and the other activities that are not tied to a task).
          </p>
        ) : null}
      </section>
    </section>
  );
}
