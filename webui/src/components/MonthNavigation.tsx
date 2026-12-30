import { ChevronLeft, ChevronRight } from "lucide-react";

import { addMonthsIso, currentMonthIso } from "@/lib/calendar";

/**
 * The navigation of the month: the month on screen and the two
 * buttons that move it. The twin of `WeekNavigation`.
 *
 * The month is the URL's `month` parameter, so the three buttons are
 * three links' worth of state and the browser's back button works.
 */
export interface MonthNavigationProps {
  /** The month on screen, `YYYY-MM`. */
  month: string;
  /** The month change. */
  onMonthChange: (month: string) => void;
  /** The label of the month on screen. */
  caption: string;
}

/** The navigation of the month. */
export function MonthNavigation({ month, onMonthChange, caption }: MonthNavigationProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onMonthChange(addMonthsIso(month, -1))}
          aria-label="The previous month"
          className="flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-panel-muted hover:text-ink"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
        <p className="text-body font-semibold whitespace-nowrap text-ink">{caption}</p>
        <button
          type="button"
          onClick={() => onMonthChange(addMonthsIso(month, 1))}
          aria-label="The next month"
          className="flex size-8 items-center justify-center rounded-full text-ink-muted transition hover:bg-panel-muted hover:text-ink"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => onMonthChange(currentMonthIso())}
        className="min-h-8 rounded-full px-2 text-body text-ink-muted transition hover:bg-panel-muted hover:text-ink"
      >
        This month
      </button>
    </div>
  );
}