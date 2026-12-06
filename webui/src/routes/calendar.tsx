import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useEventList, useTaskList } from "@/api/queries";
import type { TaskOut } from "@/api/types";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { WeekGrid, WeekNavigation } from "@/components/WeekGrid";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { currentMondayIso, mondayIsoOf, weekDays, weekWindow } from "@/lib/calendar";
import { formatDateTime } from "@/lib/format";
import { statusLabel, statusTone } from "@/lib/status";

/**
 * The calendar.
 *
 * The week is the URL's `week` parameter: the Monday of the week, as a
 * calendar day (`YYYY-MM-DD`). The week is therefore shareable, and
 * the browser's back button walks the weeks.
 *
 * The week grid shows the events of the week, and the expander below
 * it shows the tasks that are scheduled in the week. Both come from
 * the API: the events from the event list, the tasks from the task
 * list with the week's window.
 */

/** The page size of the event list. */
const EVENT_LIMIT = 500;

/** The page size of the week's task list. */
const TASK_LIMIT = 200;

/**
 * The calendar page.
 */
export function Calendar() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [expanded, setExpanded] = useState(true);

  const rawWeek = searchParams.get("week");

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

  const eventsQuery = useEventList({
    limit: EVENT_LIMIT,
    offset: 0,
    sort: [{ field: "start", direction: "asc" }],
    start: range.startUtc,
    end: range.endUtc,
  });

  // The tasks of the week: the ones with a scheduled start inside the
  // week's window. The window is the UTC footprint of the week, so
  // the API's day-granular filter matches the week the user sees.
  const tasksQuery = useTaskList({
    limit: TASK_LIMIT,
    offset: 0,
    sort: [{ field: "scheduled_start", direction: "asc" }],
    scheduled_start_start: `${range.startDateUtc}T00:00:00Z`,
    scheduled_start_end: `${range.endDateUtc}T00:00:00Z`,
  });

  const events = useMemo(() => eventsQuery.data?.items ?? [], [eventsQuery.data]);
  const tasks = useMemo(() => tasksQuery.data?.items ?? [], [tasksQuery.data]);

  function setWeek(next: string) {
    const params = new URLSearchParams(searchParams);
    params.set("week", next);
    setSearchParams(params);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        caption="The week at a glance, and the tasks that are scheduled in it."
      />

      <WeekNavigation
        week={week}
        onWeekChange={setWeek}
        caption={`Week of ${range.start} to ${range.end}`}
      />

      {eventsQuery.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-3">
          {events.length === 0 ? (
            <p className="text-sm text-ink-muted">No events in this week.</p>
          ) : null}
          <WeekGrid days={days} events={events} />
        </div>
      )}

      <section className="space-y-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Hide" : "Show"} this week in detail
        </Button>

        {expanded ? (
          <div className="space-y-2">
            {tasksQuery.isPending ? (
              <Skeleton className="h-24 w-full" />
            ) : tasks.length === 0 ? (
              <p className="text-sm text-ink-muted">No tasks are scheduled in this week.</p>
            ) : (
              <ul className="divide-y divide-line rounded-[var(--radius)] border border-line">
                {tasks.map((task) => (
                  <WeekTask key={task.uid} task={task} />
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}

/** One task of the week's detail list. */
function WeekTask({ task }: { task: TaskOut }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <Link to={`/tasks/${encodeURIComponent(task.uid)}`} className="min-w-0 truncate hover:underline">
        {task.title}
      </Link>
      <div className="flex items-center gap-2">
        <span className="text-xs text-ink-muted">
          {task.scheduled_start ? formatDateTime(task.scheduled_start) : "—"}
        </span>
        <StatusBadge tone={statusTone(task.status)}>{statusLabel(task.status)}</StatusBadge>
      </div>
    </li>
  );
}
