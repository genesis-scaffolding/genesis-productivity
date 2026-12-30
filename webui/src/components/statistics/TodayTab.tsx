import { useState } from "react";

import type { StatisticsOut } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { LogSessionDialog } from "@/components/LogSessionDialog";
import { RecentSessionsTable } from "@/components/RecentSessionsTable";
import { AccumulationChart } from "@/components/scorecard/AccumulationChart";
import { CompositionChart } from "@/components/scorecard/CompositionChart";
import { Glance } from "@/components/scorecard/Glance";
import { RhythmToday } from "@/components/scorecard/RhythmToday";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * The Today tab: the glance, the day's accumulation, the rhythm and
 * the life balance of today, and today's recent sessions.
 *
 * The sleep trend does not live here (D1): it is a reading of the
 * week and the month pages. The life balance waffle covers today
 * only and excludes sleep (D2), which would otherwise be a third of
 * the day and two thirds of everything else.
 */
export function TodayTab({ stats }: { stats: StatisticsOut }) {
  const [logging, setLogging] = useState(false);
  const { scorecard, recent } = stats;
  const window = scorecard.window;
  const hasComposition = Object.entries(window.minutes_by_category).some(
    ([category, minutes]) => category !== "sleep" && minutes > 0,
  );

  return (
    <div className="space-y-6">
      <Glance day={scorecard.day} week={scorecard.current_week} rolling={scorecard.rolling} />

      <section className="space-y-3" aria-label="Today, by hour">
        <h3 className="text-lead font-semibold text-ink">Today, by hour</h3>
        <Card>
          <CardContent className="space-y-3 p-4">
            <AccumulationChart buckets={window.buckets} />
            <p className="text-label text-ink-muted">
              The running total of each session type through the day, sleep excluded.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3" aria-label="Sustainability today">
        <h3 className="text-lead font-semibold text-ink">Sustainability</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <RhythmToday day={scorecard.day} />
          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">
                Life balance, today
              </p>
              {hasComposition ? (
                <CompositionChart
                  minutesByCategory={window.minutes_by_category}
                  windowHours={24}
                  exclude={["sleep"]}
                />
              ) : (
                <p className="text-body text-ink-muted">Nothing logged today yet.</p>
              )}
              <p className="text-label text-ink-muted">
                The logged time of today, sleep excluded: a day's waffle with sleep in it is a
                third sleep and two thirds of everything else.
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="space-y-3" aria-label="Recent sessions today">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lead font-semibold text-ink">Recent sessions</h3>
          <Button type="button" variant="outline" size="sm" onClick={() => setLogging(true)}>
            Log past session
          </Button>
        </div>
        {recent.length === 0 ? (
          <EmptyState title="No completed sessions today yet." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <RecentSessionsTable sessions={recent} />
            </CardContent>
          </Card>
        )}
      </section>

      {logging ? <LogSessionDialog key="log-past" open onOpenChange={setLogging} /> : null}
    </div>
  );
}