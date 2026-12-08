import { Link } from "react-router-dom";

import type { EventOut, TaskOut } from "@/api/types";
import { CalendarEvent } from "./CalendarEvent";
import type { WeekDay } from "@/lib/calendar";
import { cn } from "@/lib/utils";

export interface DayCardProps {
  /** The day. */
  day: WeekDay;
  /** The events of the day. */
  events: EventOut[];
  /** The tasks assigned for the day. */
  tasks: TaskOut[];
  /** The day is the one the strip has selected. */
  selected?: boolean;
}

/**
 * One day of the calendar.
 *
 * A day has two things on it, and they are different kinds of thing:
 *
 * - **Today's tasks** are the tasks you assigned to the day. The
 *   assigned date is your intention: you set it in advance, and it is
 *   the point of the day.
 * - **Appointments** are the meetings and the events scheduled for
 *   the day: the things with a time on them.
 *
 * The deadline is not here. A deadline is somebody else's date, and it
 * has no business on a calendar.
 *
 * **The two are cards of their own.** A list of tasks and then a
 * heading under it is one list with a line in it, and the eye slides
 * past the line. A card is a thing you can see the edge of. From `md`
 * up the two sit side by side, so a day is one row.
 */
export function DayCard({ day, events, tasks, selected }: DayCardProps) {
  return (
    <section className="scroll-mt-4 space-y-3" data-day={day.date}>
      <div className="flex items-baseline gap-2">
        <h3 className="text-lead font-semibold text-ink">
          {day.longLabel}, {day.monthDay}
        </h3>
        {day.isToday ? (
          <span className="text-label font-semibold tracking-wide text-brand uppercase">Today</span>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 rounded-[var(--radius)] border border-line bg-panel p-4">
          <p className="text-body font-semibold text-ink">Today's tasks</p>
          {tasks.length === 0 ? (
            <p className="text-body text-ink-muted">Nothing assigned for this day.</p>
          ) : (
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
          )}
        </div>

        <div
          className={cn(
            "space-y-2 rounded-[var(--radius)] border border-line bg-panel p-4",
            selected && "border-brand/40",
          )}
        >
          <p className="text-body font-semibold text-ink">Appointments</p>
          {events.length === 0 ? (
            <p className="text-body text-ink-muted">Nothing scheduled for this day.</p>
          ) : (
            <div className="space-y-2">
              {events.map((event) => (
                <CalendarEvent key={event.uid} event={event} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
