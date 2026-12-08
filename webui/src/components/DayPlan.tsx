import { Link } from "react-router-dom";

import type { EventOut, TaskOut } from "@/api/types";
import { CalendarEvent } from "./CalendarEvent";
import type { WeekDay } from "@/lib/calendar";

export interface DayPlanProps {
  /** The day on screen. */
  day: WeekDay;
  /** The events of the day. */
  events: EventOut[];
  /** The tasks assigned for the day. */
  tasks: TaskOut[];
}

/**
 * The plan of one day.
 *
 * Two things happen on a day: what is **scheduled** (an event with a
 * time) and what is **planned** (a task assigned to the day). They are
 * different kinds of thing and they are shown apart.
 */
export function DayPlan({ day, events, tasks }: DayPlanProps) {
  const empty = events.length === 0 && tasks.length === 0;

  return (
    <section className="space-y-4" data-day={day.date}>
      <div className="flex items-baseline gap-2 border-b border-line pb-2">
        <h3 className="text-lead font-semibold text-ink">{day.longLabel}</h3>
        <span className="text-body text-ink-muted">{day.monthDay}</span>
        {day.isToday ? (
          <span className="text-label font-semibold tracking-wide text-brand uppercase">Today</span>
        ) : null}
      </div>

      {empty ? (
        <p className="text-body text-ink-muted">Nothing on this day.</p>
      ) : null}

      {events.length > 0 ? (
        <div className="space-y-2">
          <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">Scheduled</p>
          {events.map((event) => (
            <CalendarEvent key={event.uid} event={event} />
          ))}
        </div>
      ) : null}

      {tasks.length > 0 ? (
        <div className="space-y-2">
          <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">Planned</p>
          <ul className="space-y-1">
            {tasks.map((task) => (
              <li key={task.uid}>
                <Link
                  to={`/tasks/${encodeURIComponent(task.uid)}`}
                  className="text-body text-ink hover:text-brand"
                >
                  {task.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
