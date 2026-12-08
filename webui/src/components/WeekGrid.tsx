import type { EventOut, TaskOut } from "@/api/types";
import { CalendarEvent } from "./CalendarEvent";
import { cn } from "@/lib/utils";
import { addDaysIso, currentMondayIso, localDayOf, type WeekDay } from "@/lib/calendar";

export interface WeekGridProps {
  /** The seven days of the week, from the Monday. */
  days: WeekDay[];
  /** The events of the week. */
  events: EventOut[];
  /** The tasks assigned in the week, by the day they are assigned to. */
  planned: Map<string, TaskOut[]>;
  /** The day the strip has selected. */
  selected?: string;
  /** The day was chosen. */
  onSelect?: (date: string) => void;
}

/** The events of one day, in the order they start. */
function eventsOfDay(events: EventOut[], day: WeekDay): EventOut[] {
  return events
    .filter((event) => localDayOf(event.start) === day.date)
    .sort((left, right) => left.start.localeCompare(right.start));
}

/**
 * The week grid.
 *
 * Seven columns, one per day, each with its heading, its events and
 * the tasks planned for it. The phone does not get this: it gets the
 * strip and the day's plan, which is a different structure and not the
 * same markup in a narrower box.
 */
export function WeekGrid({ days, events, planned, selected, onSelect }: WeekGridProps) {
  return (
    <div className="grid grid-cols-7 gap-2" data-layout="grid">
      {days.map((day) => {
        const dayEvents = eventsOfDay(events, day);
        const dayTasks = planned.get(day.date) ?? [];
        const isSelected = selected === day.date;
        return (
          <section
            key={day.date}
            className={cn("min-w-0 space-y-2 rounded-[var(--radius)] p-1", isSelected && "bg-brand/5")}
            data-day={day.date}
          >
            <button
              type="button"
              onClick={() => onSelect?.(day.date)}
              className={cn(
                "flex w-full items-baseline gap-1.5 rounded-[var(--radius-sm)] px-1 py-0.5 text-left",
                day.isToday ? "text-brand" : "text-ink",
              )}
            >
              <span className="text-body font-semibold">{day.label}</span>
              <span className="text-body text-ink-muted">{day.dayNumber}</span>
            </button>

            {dayEvents.length === 0 && dayTasks.length === 0 ? (
              <p className="px-1 text-label text-ink-muted">—</p>
            ) : null}

            {dayEvents.map((event) => (
              <CalendarEvent key={event.uid} event={event} />
            ))}

            {dayTasks.length > 0 ? (
              <ul className="space-y-0.5 px-1">
                {dayTasks.map((task) => (
                  <li key={task.uid} className="truncate text-label text-ink-muted">
                    {task.title}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The navigation of the week: the week on screen and the two
 * buttons that move it.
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
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onWeekChange(addDaysIso(week, -7))}
          aria-label="The previous week"
          className="flex size-9 items-center justify-center rounded-full border border-line bg-panel text-ink-muted hover:bg-panel-muted"
        >
          <span aria-hidden="true">‹</span>
        </button>
        <p className="text-body font-semibold whitespace-nowrap text-ink">{caption}</p>
        <button
          type="button"
          onClick={() => onWeekChange(addDaysIso(week, 7))}
          aria-label="The next week"
          className="flex size-9 items-center justify-center rounded-full border border-line bg-panel text-ink-muted hover:bg-panel-muted"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <button
        type="button"
        onClick={() => onWeekChange(currentMondayIso())}
        className="min-h-9 rounded-full border border-line bg-panel px-3 text-body whitespace-nowrap text-ink-muted hover:bg-panel-muted"
      >
        This week
      </button>
    </div>
  );
}
