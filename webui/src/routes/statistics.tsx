import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

import { useRefreshStatisticsOnSessionEnd, useStatistics } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { TabStrip } from "@/components/TabStrip";
import { CardSkeleton, PanelSkeleton } from "@/components/LoadingStates";
import { MonthTab } from "@/components/statistics/MonthTab";
import { TodayTab } from "@/components/statistics/TodayTab";
import { WeekTab } from "@/components/statistics/WeekTab";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  DEFAULT_STATISTICS_TAB,
  STATISTICS_TABS,
  monthFromSearchParams,
  periodForTab,
  statisticsTabFromSearchParams,
  weekFromSearchParams,
} from "@/lib/statistics";

/**
 * The statistics page: three period tabs.
 *
 * The tab *is* the period (ADR-058): Today, This week and This month,
 * the same horizontal tab strip at every width as the settings page's
 * mobile strip. The tab, the week and the month are URL state, so a
 * window is shareable and the back button walks the weeks and the
 * months. Only the active panel mounts, so one tab costs one request.
 *
 * The old `?period=` links land on Today (D6): the page writes `?tab=`
 * on the first render, the way the calendar writes `?week=`.
 */
export function Statistics() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = statisticsTabFromSearchParams(searchParams);
  const week = weekFromSearchParams(searchParams);
  const month = monthFromSearchParams(searchParams);

  // The URL always says which tab and which window are on screen: the
  // defaults are written into it on the first render, with a replace,
  // so the history keeps one entry.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (!searchParams.has("tab") && tab !== DEFAULT_STATISTICS_TAB) {
      next.set("tab", tab);
      changed = true;
    }
    if (tab === "week" && !searchParams.has("week")) {
      next.set("week", week);
      changed = true;
    }
    if (tab === "month" && !searchParams.has("month")) {
      next.set("month", month);
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, tab, week, month]);

  const query = useStatistics({
    period: periodForTab(tab),
    week: tab === "week" ? week : null,
    month: tab === "month" ? month : null,
    // The month tab tables the month's sessions, so it asks for the
    // API's cap; the other tabs take the default list.
    recentLimit: tab === "month" ? 200 : undefined,
  });
  // The rollup counts the completed sessions, so it follows a session
  // that ends on the server. The running-session poll is the signal.
  useRefreshStatisticsOnSessionEnd();

  const stats = query.data;

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === DEFAULT_STATISTICS_TAB) params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params);
  }

  function setWeek(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("week", next);
    setSearchParams(params);
  }

  function setMonth(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("month", next);
    setSearchParams(params);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Statistics"
        caption="Where you are, and how the week went."
      />

      <Tabs value={tab} onValueChange={setTab} className="flex-col gap-4">
        <TabStrip tabs={STATISTICS_TABS} value={tab} />

        {/* The answer has not arrived: the page draws its own shape as
            placeholders. A box that says "loading" says nothing about
            the page that is coming (ADR-046). */}
        {!stats ? (
          <StatisticsLoading />
        ) : (
          <>
            <TabsContent value="today">
              <TodayTab stats={stats} />
            </TabsContent>
            <TabsContent value="week">
              <WeekTab stats={stats} week={week} onWeekChange={setWeek} />
            </TabsContent>
            <TabsContent value="month">
              <MonthTab stats={stats} month={month} onMonthChange={setMonth} />
            </TabsContent>
          </>
        )}
      </Tabs>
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

