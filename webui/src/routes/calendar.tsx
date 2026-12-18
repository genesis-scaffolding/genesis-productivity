import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { useEventList, useTaskList } from "@/api/queries";
import { DayCard } from "@/components/DayCard";
import { PageHeader } from "@/components/PageHeader";
import { WeekNavigation } from "@/components/WeekNavigation";
import { WeekStrip } from "@/components/WeekStrip";
import { PanelSkeleton } from "@/components/LoadingStates";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import {
  calendarDayHref,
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
 * A day has two things on it, and they are different kinds of thing:
 * the tasks you **assigned** to the day (your intention for it) and
 * the **appointments** scheduled for it (the meetings). The deadline is
 * not here: a deadline is somebody else's date.
 *
 * The phone shows one day, chosen from the strip of days. The desktop
 * shows the week as a stack of day-cards: seven columns at this width
 * leave 160px a column, and a task title does not fit in 160px.
 */

/** The page size of the event list. */
const EVENT_LIMIT = 500;

/** The page size of the week's task list. */
const TASK_LIMIT = 200;

/** The sort of the week's planned tasks: the day first. */
const PLANNED_SORT: SortSpec[] = [{ field: "assigned_date", direction: "asc" }];

/** The statuses a day may show: the open work only. */
const DAY_STATUSES = ["needs-action", "in-progress"];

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
  // A day shows the open work only. A cancelled task is a final
  // state: the work was abandoned, so it is neither the plan of the
  // day nor a record of it.
  const plannedQuery = useTaskList({
    limit: TASK_LIMIT,
    offset: 0,
    sort: PLANNED_SORT,
    status: DAY_STATUSES,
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
    if (wide) {
      // On the desktop every day is on the page, so choosing a day
      // means going to it.
      requestAnimationFrame(() => {
        document.getElementById(`day-${next}`)?.scrollIntoView({ block: "start" });
      });
    }
  }

  const loading = eventsQuery.isPending || plannedQuery.isPending;
  const caption = weekCaption(week);

  // The way back from a task of a day: the calendar, on that day.
  const dayReturnTo = (day: string) => calendarDayHref(week, day);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        caption="The tasks you assigned to a day, and the appointments you booked for it."
      />

      {/* The calendar's own controls, in a card of their own: they are
          controls, and the page is the days. */}
      <div className="space-y-3 rounded-[var(--radius)] border border-line bg-panel p-4">
        <WeekNavigation week={week} onWeekChange={setWeek} caption={caption} />
        <WeekStrip days={days} selected={selected} onSelect={setDay} />
      </div>

      {loading ? (
        <PanelSkeleton className="h-40" />
      ) : wide ? (
        <div className="space-y-3">
          {days.map((day) => (
            <DayCard
              key={day.date}
              day={day}
              selected={day.date === selected}
              returnTo={dayReturnTo(day.date)}
              events={events.filter((event) => localDayOf(event.start) === day.date)}
              tasks={(planned.get(day.date) ?? []).filter((task) => !task.scheduled_start)}
            />
          ))}
        </div>
      ) : (
        days
          .filter((day) => day.date === selected)
          .map((day) => (
            <DayCard
              key={day.date}
              day={day}
              selected
              returnTo={dayReturnTo(day.date)}
              events={events.filter((event) => localDayOf(event.start) === day.date)}
              tasks={(planned.get(day.date) ?? []).filter((task) => !task.scheduled_start)}
            />
          ))
      )}
    </div>
  );
}
