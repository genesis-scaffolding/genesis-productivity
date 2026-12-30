import type { StatisticsOut } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { MonthNavigation } from "@/components/MonthNavigation";
import { RecentSessionsTable } from "@/components/RecentSessionsTable";
import { AccumulationChart } from "@/components/scorecard/AccumulationChart";
import { MonthHeatmap } from "@/components/scorecard/MonthHeatmap";
import { Reading } from "@/components/scorecard/Reading";
import { Card, CardContent } from "@/components/ui/card";
import { formatMinutes } from "@/lib/format";
import { monthCaption } from "@/lib/calendar";
import { WindowReadings } from "./WindowReadings";

/** The sessions the month tab shows per page. */
const MONTH_SESSION_PAGE_SIZE = 10;

/**
 * The This month tab: the month on screen (calendar month, with the
 * arrows), the month at a glance, the accumulation line chart over
 * the month's days, the achievement heatmap, the effectiveness of the
 * month, and the month's sessions.
 *
 * No bar charts: a month of bars is too many. Sleep has no chart
 * here: the sleep trend is the Week tab's, and the month's sessions
 * are the sessions the tab shows instead (PR feedback, t-4ye26q).
 * The sessions table is paged: a month of sessions is a long table,
 * and the page asks the API for the whole month (recent_limit=200).
 */
export function MonthTab({
  stats,
  month,
  onMonthChange,
}: {
  stats: StatisticsOut;
  month: string;
  onMonthChange: (month: string) => void;
}) {
  const { scorecard, recent } = stats;
  const window = scorecard.window;
  const cycle = window.cycle_time;

  return (
    <div className="space-y-6">
      <MonthNavigation month={month} onMonthChange={onMonthChange} caption={monthCaption(month)} />

      <section className="space-y-3" aria-label="Month at a glance">
        <h3 className="text-lead font-semibold text-ink">Month at a glance</h3>
        <WindowReadings window={window} deltaLabel="vs last month" />
      </section>

      <section className="space-y-3" aria-label="The month, by day">
        <h3 className="text-lead font-semibold text-ink">The month, by day</h3>
        <Card>
          <CardContent className="space-y-3 p-4">
            <AccumulationChart buckets={window.buckets} />
            <p className="text-label text-ink-muted">
              The running total of each session type through the month, sleep excluded.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3" aria-label="Achievement heatmap">
        <h3 className="text-lead font-semibold text-ink">Achievements</h3>
        <Card>
          <CardContent className="space-y-3 p-4">
            <MonthHeatmap days={window.days} />
            <p className="text-label text-ink-muted">
              Each row is a day's achievement: the work floor, enough sleep, a workout, learning,
              tasks done.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3" aria-label="Effectiveness">
        <h3 className="text-lead font-semibold text-ink">Effectiveness, this month</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Reading
            label="Cycle time, median"
            figure={formatMinutes(cycle.median_minutes)}
            level={cycle.level}
            line="From creation to completion"
          />
          <Reading
            label="Cycle time, p85"
            figure={formatMinutes(cycle.p85_minutes)}
            level={cycle.level}
            line="The slow side of the month"
          />
          <Reading
            label="Tasks completed"
            figure={cycle.completed}
            level={cycle.completed >= 3 ? "good" : "none"}
            line="In the calendar month"
          />
        </div>
      </section>

      <section className="space-y-3" aria-label="Sessions, this month">
        <h3 className="text-lead font-semibold text-ink">Sessions, this month</h3>
        {recent.length === 0 ? (
          <EmptyState title="No completed sessions in this month." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <RecentSessionsTable sessions={recent} pageSize={MONTH_SESSION_PAGE_SIZE} />
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}