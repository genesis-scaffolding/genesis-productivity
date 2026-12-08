import { cn } from "@/lib/utils";
import type { WeekDay } from "@/lib/calendar";

export interface WeekStripProps {
  /** The seven days of the week, from the Monday. */
  days: WeekDay[];
  /** The day on screen, `YYYY-MM-DD`. */
  selected: string;
  /** The day was chosen. */
  onSelect: (date: string) => void;
}

/**
 * The week as a strip of days.
 *
 * A calendar you have to read is a table. A strip of days is a
 * calendar you can touch: the seven days of the week are there, the
 * one on screen is filled, and today is marked.
 */
export function WeekStrip({ days, selected, onSelect }: WeekStripProps) {
  return (
    <div className="flex items-stretch gap-1.5">
      {days.map((day) => {
        const isSelected = day.date === selected;
        return (
          <button
            key={day.date}
            type="button"
            onClick={() => onSelect(day.date)}
            aria-pressed={isSelected}
            aria-label={`${day.longLabel} ${day.monthDay}`}
            className={cn(
              "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-xl)] border transition",
              isSelected
                ? "border-brand bg-brand text-brand-ink"
                : day.isToday
                  ? "border-brand/40 bg-panel text-brand"
                  : "border-line bg-panel text-ink-muted hover:bg-panel-muted",
            )}
          >
            <span className="text-label leading-none">{day.label.slice(0, 1)}</span>
            <span className="text-body font-semibold leading-none">{day.dayNumber}</span>
          </button>
        );
      })}
    </div>
  );
}
