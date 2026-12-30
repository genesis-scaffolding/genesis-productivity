import { Link } from "react-router-dom";

import type { EventOut } from "@/api/types";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { eventTimeLabel } from "@/lib/calendar";
import { taskDetailHref } from "@/lib/navigation";

/**
 * One event on a calendar.
 *
 * An event that belongs to a task links to the task: the calendar
 * says when, and the task says what.
 *
 * The box is the shadcn `Item`: a bordered frame with a title and
 * the lines under it.
 */
export function CalendarEvent({ event, returnTo }: { event: EventOut; returnTo: string }) {
  const time = eventTimeLabel(event.start, event.end);
  return (
    <Item variant="outline" className="bg-panel">
      <ItemContent className="min-w-0">
        <ItemTitle>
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
        </ItemTitle>
        {time ? <ItemDescription>{time}</ItemDescription> : null}
        {event.location ? <ItemDescription>{event.location}</ItemDescription> : null}
      </ItemContent>
    </Item>
  );
}
