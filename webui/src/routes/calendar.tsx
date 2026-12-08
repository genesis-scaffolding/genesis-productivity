import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { useEventList, useTaskList } from "@/api/queries";
import { DayPlan } from "@/components/DayPlan";
import { PageHeader } from "@/components/PageHeader";
import { WeekGrid, WeekNavigation } from "@/components/WeekGrid";
import { WeekStrip } from "@/components/WeekStrip";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import {
  currentMondayIso,
  localDayOf,
  mondayIsoOf,
  todayIso,
  weekCaption,
  weekDays,
  weekWindow,
} from "@/lib/calendar";
import type { TaskOut } from "@/api/types";
import type { SortSpec } from "@/lib/query-params";

/**
 * The calendar.
 *
 * The week is the URL's `week` parameter: the Monday of the week, as a
 * calendar day (`YYYY-MM-DD`). The day is the URL's `day` parameter.
 * Both are therefore shareable, and the browser's back button walks
 * them.
 *
 * A day has two things on it: what is **scheduled** (an event with a
 * time) and what is **planned** (a task assigned to that day). The
 * phone shows one day, chosen from the strip of days; the desktop
 * shows the whole week.
 */

/** The page size of the event list. */
const EVENT_LIMIT = 500;

/** The page size of the week's task list. */
const TASK_LIMIT = 200;

/** The sort of the week's planned tasks: the day first. */
const PLANNED_SORT: SortSpec[] = [{ field: "assigned_date", direction: "asc" }];

/**
 * The calendar page.
 */
export function Calendar() {
  const [searchParams, setSearchParams] = useSearchParams();
  const wide = useMediaQuery(MD_UP);

  const rawWeek = searchParams.get("week");
  const rawDay = searchParams.get("day");

  // The URL always says which week is on screen: the default is
  // written into it on the first render, with a replace, so the
  // history keeps one entry.
  useEffect(() => {
    if (rawWeek) return;
    const next = new URLSearchParams(searchParams);
    next.set("week", currentMondayIso());
    setSearchParams(next, { replace: true });
  }, [rawWeek, searchParams, setSearchParams]);

  const week = mondayIsoOf(rawWeek ?? "") ?? currentMondayIso();
  const range = useMemo(() => weekWindow(week), [week]);
  const days = useMemo(() => weekDays(week), [week]);

  // The day on screen: the one the URL says, or today when it is in
  // this week, or the first day of the week.
  const selected = useMemo(() => {
    if (rawDay && days.some((day) => day.date === rawDay)) return rawDay;
    const today = todayIso();
    if (days.some((day) => day.date === today)) return today;
    return days[0]?.date ?? today;
  }, [rawDay, days]);

  const eventsQuery = useEventList({
    limit: EVENT_LIMIT,
    offset: 0,
    sort: [{ field: "start", direction: "asc" }],
    start: range.startUtc,
    end: range.endUtc,
  });

  // The tasks planned for the week: the ones assigned to a day of it.
  const plannedQuery = useTaskList({
    limit: TASK_LIMIT,
    offset: 0,
    sort: PLANNED_SORT,
    assigned_date_start: range.start,
    assigned_date_end: range.end,
  });

  const events = useMemo(() => eventsQuery.data?.items ?? [], [eventsQuery.data]);
  const planned = useMemo(() => {
    const byDay = new Map<string, TaskOut[]>();
    for (const task of plannedQuery.data?.items ?? []) {
      if (!task.assigned_date) continue;
      const list = byDay.get(task.assigned_date) ?? [];
      list.push(task);
      byDay.set(task.assigned_date, list);
    }
    return byDay;
  }, [plannedQuery.data]);

  function setWeek(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("week", next);
    params.delete("day");
    setSearchParams(params);
  }

  function setDay(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("day", next);
    setSearchParams(params);
  }

  const selectedDay = days.find((day) => day.date === selected);
  const caption = weekCaption(week);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        caption="What is scheduled, and what is planned for the week."
      />

      <WeekNavigation week={week} onWeekChange={setWeek} caption={caption} />

      {wide ? (
        eventsQuery.isPending || plannedQuery.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <WeekGrid
            days={days}
            events={events}
            planned={planned}
            selected={selected}
            onSelect={setDay}
          />
        )
      ) : (
        <div className="space-y-4">
          <WeekStrip days={days} selected={selected} onSelect={setDay} />
          {eventsQuery.isPending || plannedQuery.isPending ? (
            <Skeleton className="h-40 w-full" />
          ) : selectedDay ? (
            <DayPlan
              day={selectedDay}
              events={events.filter((event) => localDayOf(event.start) === selectedDay.date)}
              tasks={planned.get(selectedDay.date) ?? []}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
