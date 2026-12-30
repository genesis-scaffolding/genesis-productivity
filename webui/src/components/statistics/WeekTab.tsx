import { useState } from "react";

import type { StatisticsOut } from "@/api/types";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { WeekNavigation } from "@/components/WeekNavigation";
import { Card, CardContent } from "@/components/ui/card";
import { SleepTrendChart } from "@/components/scorecard/SleepTrendChart";
import { WeekWorkChart } from "@/components/scorecard/WeekWorkChart";
import { LevelBadge } from "@/components/scorecard/Reading";
import { BANDS } from "@/lib/scorecard";
import { weekCaption } from "@/lib/calendar";
import { DetailsSection } from "./DetailsSection";
import { WindowReadings } from "./WindowReadings";

/**
 * The This week tab: the week on screen (Monday-start, with the
 * arrows), the week at a glance, the whole week on the bar chart, the
 * details of the week, and the week's sleep trend.
 *
 * The readings count Monday to Friday as the work days (D3), while
 * the chart shows all seven days. The sleep trend is the selected
 * week's seven nights (D1).
 */
export function WeekTab({
  stats,
  week,
  onWeekChange,
}: {
  stats: StatisticsOut;
  week: string;
  onWeekChange: (week: string) => void;
}) {
  const [logging, setLogging] = useState(false);
  const { scorecard, kpis, by_task, by_category, daily, recent, tasks_completed } = stats;
  const window = scorecard.window;

  const alignedCount = by_task.reduce((sum, row) => sum + row.count, 0);
  const alignedSeconds = by_task.reduce((sum, row) => sum + row.total_seconds, 0);
  const unalignedCount = kpis.session_count - alignedCount;
  const unalignedSeconds = kpis.total_minutes * 60 - alignedSeconds;

  return (
    <div className="space-y-6">
      <WeekNavigation week={week} onWeekChange={onWeekChange} caption={weekCaption(week)} />

      <section className="space-y-3" aria-label="Week at a glance">
        <h3 className="text-lead font-semibold text-ink">Week at a glance</h3>
        <WindowReadings window={window} deltaLabel="vs last week" />
      </section>

      <section className="space-y-3" aria-label="This week">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lead font-semibold text-ink">The week</h3>
          <p className="text-body text-ink-muted">
            {window.floor_days}/5 work days at the {Math.round(BANDS.dayWork.floor)}m floor,{" "}
            {window.active_days} active
          </p>
        </div>
        <Card>
          <CardContent className="space-y-4 p-4">
            <WeekWorkChart weekDays={window.days} today={scorecard.as_of} />
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-4">
              <Counter label="Gym days" value={window.gym_days} level={window.gym_days_level} />
              <Counter
                label="Learning days"
                value={window.learning_days}
                level={window.learning_days_level}
              />
              <Counter
                label="Late starts"
                value={window.late_start_days}
                level={window.late_start_days === 0 ? "clean" : "minor"}
              />
              <Counter
                label="Tasks done"
                value={window.tasks_completed}
                level={window.tasks_completed_level}
              />
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3" aria-label="Sleep trend">
        <h3 className="text-lead font-semibold text-ink">Sleep</h3>
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
              Sleep, this week
            </p>
            <SleepTrendChart nights={window.nights} />
          </CardContent>
        </Card>
      </section>

      <DetailsSection
        title="this week"
        kpis={kpis}
        byCategory={by_category}
        daily={daily}
        byTask={by_task}
        recent={recent}
        tasksCompleted={tasks_completed}
        unalignedCount={unalignedCount}
        unalignedSeconds={unalignedSeconds}
        minutesByCategory={window.minutes_by_category}
        onLogPast={() => setLogging(true)}
      />

      {logging ? <LogSessionDialog key="log-past" open onOpenChange={setLogging} /> : null}
    </div>
  );
}

/** One counter of the scan's row: a number, a level, a label. */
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