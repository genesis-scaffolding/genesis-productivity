import { Link } from "react-router-dom";

import type { EventOut } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import { addDaysIso, currentMondayIso, eventTimeLabel, localDayOf, type WeekDay } from "@/lib/calendar";
import { cn } from "@/lib/utils";

/**
 * The week grid.
 *
 * From `md` up the week is seven columns, one per day, each with its
 * heading and its events. Below `md` the same week is a one-column
 * agenda: the days follow each other, each with its heading and its
 * events. The two are different structures, so the layout is chosen
 * by the viewport (`useMediaQuery`) and not by a class alone.
 */

export interface WeekGridProps {
  /** The seven days of the week, from the Monday. */
  days: WeekDay[];
  /** The events of the week. */
  events: EventOut[];
}

/** The events of one day, in the order they start. */
function eventsOfDay(events: EventOut[], day: WeekDay): EventOut[] {
  return events
    .filter((event) => localDayOf(event.start) === day.date)
    .sort((left, right) => left.start.localeCompare(right.start));
}

/** The card of one event. */
function EventCard({ event }: { event: EventOut }) {
  const time = eventTimeLabel(event.start, event.end);
  return (
    <div className="rounded-[var(--radius)] border border-line bg-panel p-2">
      <p className="truncate text-body font-medium text-ink">
        {event.task_id ? (
          <Link
            to={`/tasks/${encodeURIComponent(event.task_id)}`}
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

/** The heading of one day. */
function DayHeading({ day }: { day: WeekDay }) {
  return (
    <div className={cn("flex items-baseline gap-1.5", day.isToday && "text-brand")}>
      <span className="text-body font-semibold">{day.label}</span>
      <span className="text-body text-ink-muted">{day.dayNumber}</span>
      {day.isToday ? <span className="text-label font-semibold uppercase">Today</span> : null}
    </div>
  );
}

/**
 * The week grid.
 */
export function WeekGrid({ days, events }: WeekGridProps) {
  const wide = useMediaQuery(MD_UP);

  if (wide) {
    return (
      <div className="grid grid-cols-7 gap-2" data-layout="grid">
        {days.map((day) => {
          const dayEvents = eventsOfDay(events, day);
          return (
            <section key={day.date} className="min-w-0 space-y-2" data-day={day.date}>
              <DayHeading day={day} />
              {dayEvents.length === 0 ? (
                <p className="text-label text-ink-muted">—</p>
              ) : (
                dayEvents.map((event) => <EventCard key={event.uid} event={event} />)
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-4" data-layout="agenda">
      {days.map((day) => {
        const dayEvents = eventsOfDay(events, day);
        return (
          <section key={day.date} className="min-w-0 space-y-2" data-day={day.date}>
            <div className="flex items-baseline gap-2 border-b border-line pb-1">
              <DayHeading day={day} />
              <span className="text-label text-ink-muted">{day.monthDay}</span>
            </div>
            {dayEvents.length === 0 ? (
              <p className="text-label text-ink-muted">Nothing scheduled.</p>
            ) : (
              dayEvents.map((event) => <EventCard key={event.uid} event={event} />)
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The navigation of the week: Today, Previous and Next.
 *
 * The week is the URL's `week` parameter, so the three buttons are
 * three links' worth of state and the browser's back button works.
 */
export interface WeekNavigationProps {
  /** The Monday of the week on screen. */
  week: string;
  /** The week change. */
  onWeekChange: (week: string) => void;
  /** The label of the week on screen. */
  caption: string;
}

/** The navigation of the week. */
export function WeekNavigation({ week, onWeekChange, caption }: WeekNavigationProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-body text-ink-muted">{caption}</p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onWeekChange(currentMondayIso())}>
          Today
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onWeekChange(addDaysIso(week, -7))}
        >
          Previous week
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onWeekChange(addDaysIso(week, 7))}
        >
          Next week
        </Button>
      </div>
    </div>
  );
}
