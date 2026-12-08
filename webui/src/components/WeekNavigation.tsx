import { ChevronLeft, ChevronRight } from "lucide-react";

import { addDaysIso, currentMondayIso } from "@/lib/calendar";

/**
 * The navigation of the week: the week on screen and the two
 * buttons that move it.
 *
 * The week is the URL's `week` parameter, so the three buttons are
 * three links' worth of state and the browser's back button works.
 *
 * The arrows are bare icons. A button with a border around an arrow
 * says "press this"; an arrow says "the week goes this way".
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
          className="flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-panel-muted hover:text-ink"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
        <p className="text-body font-semibold whitespace-nowrap text-ink">{caption}</p>
        <button
          type="button"
          onClick={() => onWeekChange(addDaysIso(week, 7))}
          aria-label="The next week"
          className="flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-panel-muted hover:text-ink"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => onWeekChange(currentMondayIso())}
        className="min-h-8 rounded-full px-2 text-body text-ink-muted transition hover:bg-panel-muted hover:text-ink"
      >
        This week
      </button>
    </div>
  );
}
