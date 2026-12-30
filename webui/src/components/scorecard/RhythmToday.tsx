import type { ScorecardDay } from "@/api/types";
import { Card, CardContent } from "@/components/ui/card";
import { formatMinutes } from "@/lib/format";
import { BANDS } from "@/lib/scorecard";
import { BandMeter, LevelBadge } from "./Reading";

/**
 * Rhythm, today: the break ratio, the work in the 08-16 window, and
 * the work outside it. The view of the API's `day` readings; the
 * levels come from the backend, the meter only positions the ticks.
 */
export function RhythmToday({ day }: { day: ScorecardDay }) {
  return (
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
                {Math.round(day.break_ratio * 100)}% of work
              </span>
              <LevelBadge level={day.break_ratio_level} />
            </span>
          </div>
          <BandMeter
            value={day.break_ratio}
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
                {Math.round(day.window_utilisation * 100)}%
              </span>
              <LevelBadge level={day.window_utilisation_level} />
            </span>
          </div>
          <BandMeter
            value={day.window_utilisation}
            max={1}
            ticks={[BANDS.window.floor, BANDS.window.target]}
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-body">
            <span className="text-ink-muted">Work outside the window</span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums text-ink">{formatMinutes(day.off_window_minutes)}</span>
              <LevelBadge level={day.off_window_level} />
            </span>
          </div>
          <p className="text-label text-ink-muted">
            The minutes you want to keep small: the work that spills past 16:00.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}