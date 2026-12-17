import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { StatValueSkeleton } from "@/components/LoadingStates";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface StatFigure {
  /** The name of the metric. */
  label: string;
  /** The value of the metric. */
  value: ReactNode;
  /** The one-line explanation under the value. */
  caption?: string;
  /**
   * The progress of the metric, from 0 to 100.
   *
   * A bar is drawn under the value when it is there.
   */
  progress?: number;
  /** The figure links to this route. */
  to?: string;
  /**
   * The value is not known yet.
   *
   * A figure that is loading draws a placeholder in its value slot
   * and keeps its label and its caption. The flag is per figure,
   * because the figures of a strip are often the answers of different
   * queries and one of them can arrive before the others.
   */
  loading?: boolean;
}

/**
 * The columns of a strip, by the number of figures.
 *
 * The classes are written out: Tailwind only knows the names it can
 * see in the source.
 */
const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-2 lg:grid-cols-4",
};

/**
 * One figure of a strip.
 *
 * The number is the headline, the name says what it counts and the
 * caption says the window it counts over. The value is the metric the
 * API's envelope reported, never the number of rows the browser
 * happened to receive: a figure that counts what it can see is a
 * figure that lies when the list is paginated.
 *
 * A figure whose value is not known yet draws a placeholder instead
 * of a number (ADR-046). A zero would be a number the browser
 * invented.
 */
function Figure({ label, value, caption, progress, to, loading = false }: StatFigure) {
  const body = (
    <>
      {loading ? (
        <StatValueSkeleton />
      ) : (
        <p
          data-slot="stat-value"
          className="text-figure leading-none font-semibold text-ink transition-colors group-hover:text-brand"
        >
          {value}
        </p>
      )}
      <p className="mt-2 text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
      {caption ? <p className="mt-0.5 text-label text-ink-muted">{caption}</p> : null}
      {progress === undefined ? null : (
        <Progress value={Math.min(Math.max(progress, 0), 100)} aria-label={label} className="mt-2" />
      )}
    </>
  );

  if (!to) {
    return (
      <div data-slot="stat-figure" className="min-w-0">
        {body}
      </div>
    );
  }

  return (
    <Link
      to={to}
      data-slot="stat-figure"
      className="group min-w-0 rounded-[var(--radius-sm)] focus-visible:outline-2 focus-visible:outline-brand"
    >
      {body}
    </Link>
  );
}

/**
 * A strip of figures.
 *
 * The figures share one panel and one row of the page's own grid, so
 * a phone shows two of them across and a desktop shows four. The
 * numbers are a glance, not a destination.
 */
export function StatStrip({ figures }: { figures: StatFigure[] }) {
  const columns = COLUMNS[Math.min(figures.length, 4)] ?? COLUMNS[4];
  return (
    <div
      className={cn(
        "grid gap-x-6 gap-y-4 rounded-[var(--radius)] border border-line bg-panel px-4 py-4",
        columns,
      )}
    >
      {figures.map((figure) => (
        <Figure key={figure.label} {...figure} />
      ))}
    </div>
  );
}
