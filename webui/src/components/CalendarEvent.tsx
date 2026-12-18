import { Link } from "react-router-dom";

import type { EventOut } from "@/api/types";
import { eventTimeLabel } from "@/lib/calendar";
import { taskDetailHref } from "@/lib/navigation";

/**
 * One event on a calendar.
 *
 * An event that belongs to a task links to the task: the calendar
 * says when, and the task says what.
 */
export function CalendarEvent({ event, returnTo }: { event: EventOut; returnTo: string }) {
  const time = eventTimeLabel(event.start, event.end);
  return (
    <div className="rounded-[var(--radius)] border border-line bg-panel p-2">
      <p className="truncate text-body font-medium text-ink">
        {event.task_id ? (
          <Link
            to={taskDetailHref(event.task_id, returnTo)}
            className="hover:underline"
            title="Open the task"
          >
            {event.summary}
          </Link>
        ) : (
          event.summary
        )}
      </p>
      {time ? <p className="text-label text-ink-muted">{time}</p> : null}
      {event.location ? <p className="truncate text-label text-ink-muted">{event.location}</p> : null}
    </div>
  );
}
