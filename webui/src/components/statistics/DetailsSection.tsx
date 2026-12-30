import { EmptyState } from "@/components/EmptyState";
import { RecentSessionsTable } from "@/components/RecentSessionsTable";
import { StatChart } from "@/components/StatChart";
import { StatStrip } from "@/components/StatStrip";
import { CompositionChart } from "@/components/scorecard/CompositionChart";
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
import type { ByCategory, ByTask, DailyPoint, RecentSession, StatisticsKpis } from "@/api/types";
import { formatDuration } from "@/lib/format";
import { categoryLabel } from "@/lib/focus";

/**
 * The details of a window: the rollup the page used to be.
 *
 * The KPI strip, the by-category table, the daily chart, the life
 * balance waffle of the window, the by-task table and the recent
 * sessions. The window's composition comes from the scorecard's
 * window block, so the waffle covers exactly the days the rollup
 * does.
 */
export function DetailsSection({
  title,
  kpis,
  byCategory,
  daily,
  byTask,
  recent,
  tasksCompleted,
  unalignedCount,
  unalignedSeconds,
  minutesByCategory,
  onLogPast,
}: {
  title: string;
  kpis: StatisticsKpis;
  byCategory: ByCategory[];
  daily: DailyPoint[];
  byTask: ByTask[];
  recent: RecentSession[];
  tasksCompleted: number;
  unalignedCount: number;
  unalignedSeconds: number;
  /** The window's composition, in minutes. */
  minutesByCategory: Record<string, number>;
  onLogPast: () => void;
}) {
  const hasSessions = kpis.session_count > 0;
  const hasComposition = Object.values(minutesByCategory).some((minutes) => minutes > 0);
  return (
    <section className="space-y-3 border-t border-line pt-5" aria-label="Details">
      <h3 className="text-lead font-semibold text-ink">Details, {title}</h3>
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

      <Card>
        <CardContent className="space-y-3 p-4">
          <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Life balance, this week
          </p>
          {hasComposition ? (
            <CompositionChart minutesByCategory={minutesByCategory} windowHours={168} />
          ) : (
            <p className="text-body text-ink-muted">Nothing logged in this week yet.</p>
          )}
        </CardContent>
      </Card>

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
              <RecentSessionsTable sessions={recent} />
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