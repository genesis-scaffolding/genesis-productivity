import { Link } from "react-router-dom";

import type { EventOut, TaskOut } from "@/api/types";
import { AddTaskButton } from "@/components/tasks/AddTaskButton";
import { CalendarEvent } from "./CalendarEvent";
import { DEFAULT_APPOINTMENT_TIME, type WeekDay } from "@/lib/calendar";
import { localDateTimeAt } from "@/lib/datetime";
import { taskDetailHref } from "@/lib/navigation";
import { cn } from "@/lib/utils";

export interface DayCardProps {
  /** The day. */
  day: WeekDay;
  /** The events of the day. */
  events: EventOut[];
  /** The tasks assigned for the day. */
  tasks: TaskOut[];
  /**
   * Where the way back from a task of this day goes: the calendar,
   * on this day.
   */
  returnTo: string;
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
 * The deadline is somebody else's date, and it has no business on a
 * calendar.
 *
 * **The two are cards of their own.** A list of tasks and then a
 * heading under it is one list with a line in it, and the eye slides
 * past the line. A card is a thing you can see the edge of. From `md`
 * up the two sit side by side, so a day is one row.
 *
 * **Each box carries its own add button.** The button of the tasks
 * box opens the add task form with the day already assigned, and the
 * button of the appointments box opens it with the day already
 * scheduled at the default hour. The prefill is a default and not a
 * lock: the reader changes it in the form.
 *
 * The two buttons are on the screen at every width, including the
 * phone: they carry the day they were pressed on, and that is the
 * whole point of them.
 *
 * The two boxes carry their own name (`data-box`), the way the panel
 * does: a probe that checks the calendar has to say which box it
 * means.
 */
export function DayCard({ day, events, tasks, selected, returnTo }: DayCardProps) {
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
        <div className="space-y-2 rounded-[var(--radius)] border border-line bg-panel p-4" data-box="tasks">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body font-semibold text-ink">Today's tasks</p>
            <AddTaskButton
              label="Add task"
              variant="outline"
              size="sm"
              alwaysVisible
              defaultAssignedDate={day.date}
            />
          </div>
          {tasks.length === 0 ? (
            <p className="text-body text-ink-muted">Nothing assigned for this day.</p>
          ) : (
            <ul className="space-y-1">
              {tasks.map((task) => (
                <li key={task.uid}>
                  <Link
                    to={taskDetailHref(task.uid, returnTo)}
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
          data-box="appointments"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body font-semibold text-ink">Appointments</p>
            <AddTaskButton
              label="Add appointment"
              variant="outline"
              size="sm"
              alwaysVisible
              defaultScheduledStart={localDateTimeAt(day.date, DEFAULT_APPOINTMENT_TIME)}
            />
          </div>
          {events.length === 0 ? (
            <p className="text-body text-ink-muted">Nothing scheduled for this day.</p>
          ) : (
            <div className="space-y-2">
              {events.map((event) => (
                <CalendarEvent key={event.uid} event={event} returnTo={returnTo} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
