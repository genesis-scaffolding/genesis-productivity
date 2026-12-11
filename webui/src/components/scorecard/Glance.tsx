import type { ScorecardDay, ScorecardRolling, ScorecardWeek } from "@/api/types";
import { formatMinutes } from "@/lib/format";
import { BANDS, gapLine } from "@/lib/scorecard";
import { BandMeter, Reading } from "./Reading";

/**
 * The glance: the four readings above the fold.
 *
 * Today (the design's headline measure), the streak (the activation
 * metric), this week (the effort over the work week), and last night
 * (the recovery constraint). Each reading carries its level and its gap
 * to the next band, which is the instruction without generated advice.
 */
export function Glance({
  day,
  week,
  rolling,
}: {
  day: ScorecardDay;
  week: ScorecardWeek;
  rolling: ScorecardRolling;
}) {
  return (
    <section aria-label="Glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Reading
        label="Today"
        figure={formatMinutes(day.work_minutes)}
        level={day.work_level}
        line={gapLine(day.work_minutes, BANDS.dayWork.floor, BANDS.dayWork.target)}
        meter={<TodayWorkMeter minutes={day.work_minutes} />}
      />
      <Reading
        label="Streak"
        figure={`${rolling.streak} day${rolling.streak === 1 ? "" : "s"}`}
        level={rolling.streak > 0 ? "full" : "none"}
        line={
          rolling.streak > 0
            ? "Work days at the 100m floor"
            : "Log a work session of 100m to start one"
        }
      />
      <Reading
        label="This week"
        figure={formatMinutes(week.work_minutes)}
        level={week.work_level}
        line={weekDeltaLine(week.week_over_week_delta)}
        meter={<WeekWorkMeter minutes={week.work_minutes} />}
      />
      <Reading
        label="Last night"
        figure={formatMinutes(day.sleep_minutes)}
        level={day.sleep_level}
        line={
          day.sleep_minutes > 0
            ? "Good sleep is 7h to 8h"
            : "No sleep logged since yesterday"
        }
      />
    </section>
  );
}

/** The week-over-week line, in per-work-day minutes. */
function weekDeltaLine(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return "Per work day, level with last week";
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded}m per work day vs last week`;
}

/** The meter of today's work, with the floor and target ticks. */
function TodayWorkMeter({ minutes }: { minutes: number }) {
  const { floor, target } = BANDS.dayWork;
  const max = Math.max(target, minutes);
  return <BandMeterWrap value={minutes} max={max} ticks={[floor, target]} />;
}

/** The meter of the week's work, with the floor and target ticks. */
function WeekWorkMeter({ minutes }: { minutes: number }) {
  const { floor, target } = BANDS.weekWork;
  const max = Math.max(target, minutes);
  return <BandMeterWrap value={minutes} max={max} ticks={[floor, target]} />;
}

/** The meter of a reading, pinned to the bottom of the card. */
function BandMeterWrap(props: { value: number; max: number; ticks: Array<number> }) {
  return (
    <div className="mt-auto">
      <BandMeter {...props} />
    </div>
  );
}
