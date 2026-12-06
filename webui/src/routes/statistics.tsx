import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useStatistics } from "@/api/queries";
import type { StatisticsPeriod } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { PageHeader } from "@/components/PageHeader";
import { RecentSessionsTable } from "@/components/RecentSessionsTable";
import { StatCard } from "@/components/StatCard";
import { StatChart } from "@/components/StatChart";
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
import { formatDuration } from "@/lib/format";
import { categoryLabel } from "@/lib/focus";

/**
 * The statistics page.
 *
 * The rollup of the completed focus sessions: the KPI row, the
 * category table, the daily chart, the by-task table and the recent
 * sessions.
 *
 * The period selector lives in the URL, so a window is shareable and
 * the back button works. The period filters every section of the
 * rollup: there is no period-independent section.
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
  const [logging, setLogging] = useState(false);

  const stats = query.data;
  const kpis = stats?.kpis;
  const hasSessions = (kpis?.session_count ?? 0) > 0;

  // The sessions that are not aligned to a task: the total minus the
  // aligned ones. The gym, the reading and the other activities that
  // belong to no task.
  const alignedCount = (stats?.by_task ?? []).reduce((sum, row) => sum + row.count, 0);
  const alignedSeconds = (stats?.by_task ?? []).reduce((sum, row) => sum + row.total_seconds, 0);
  const unalignedCount = (kpis?.session_count ?? 0) - alignedCount;
  const unalignedSeconds = (kpis?.total_minutes ?? 0) * 60 - alignedSeconds;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Statistics"
        caption="Productivity metrics from completed focus sessions."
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total time"
          value={`${Math.round(kpis?.total_minutes ?? 0)} min`}
          caption={`Across ${kpis?.session_count ?? 0} sessions`}
        />
        <StatCard
          label="Sessions completed"
          value={kpis?.session_count ?? 0}
          caption="In the selected period"
        />
        <StatCard
          label="Avg session"
          value={`${Math.round(kpis?.avg_minutes ?? 0)} min`}
          caption="Per session"
        />
        <StatCard
          label="Tasks completed"
          value={stats?.tasks_completed ?? 0}
          caption="In the selected period"
        />
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">By category</h3>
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
                  {(stats?.by_category ?? []).map((row) => (
                    <TableRow key={row.category}>
                      <TableCell>{categoryLabel(row.category)}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className="text-right">{formatDuration(row.total_seconds)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">Daily activity</h3>
        <p className="text-sm text-ink-muted">Hours per day, in local time, stacked by category.</p>
        {!stats || stats.daily.length === 0 ? (
          <EmptyState title="No completed sessions in this period yet." />
        ) : (
          <Card>
            <CardContent>
              <StatChart daily={stats.daily} />
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">By task</h3>
        <p className="text-sm text-ink-muted">Aligned sessions grouped by task.</p>
        {!stats || stats.by_task.length === 0 ? (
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
                  {stats.by_task.map((row) => (
                    <TableRow key={row.title}>
                      <TableCell className="max-w-64 truncate">{row.title}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className="text-right">{formatDuration(row.total_seconds)}</TableCell>
                      <TableCell className="text-right">{formatDuration(row.avg_seconds)}</TableCell>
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
          <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">Recent sessions</h3>
          <Button type="button" variant="outline" size="sm" onClick={() => setLogging(true)}>
            Log past session
          </Button>
        </div>
        {!stats || stats.recent.length === 0 ? (
          <EmptyState title="No completed sessions in this period." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <RecentSessionsTable sessions={stats.recent} />
            </CardContent>
          </Card>
        )}
        {unalignedCount > 0 ? (
          <p className="text-sm text-ink-muted">
            Unaligned: {unalignedCount} sessions, {formatDuration(unalignedSeconds)} (the gym, the reading, and
            the other activities that are not tied to a task).
          </p>
        ) : null}
      </section>

      {logging ? <LogSessionDialog key="log-past" open onOpenChange={setLogging} /> : null}
    </div>
  );
}
