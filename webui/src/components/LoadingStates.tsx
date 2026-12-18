import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The placeholders of the app.
 *
 * A value the browser does not have yet is drawn as a skeleton, never
 * as a zero and never as an empty state. The shapes live here, so
 * every screen draws the same placeholder for the same shape
 * (ADR-046).
 *
 * The vendored `Skeleton` is the only shape language: this file
 * composes it and adds nothing of its own.
 *
 * Every placeholder carries `aria-busy` and a "Loading" label, so a
 * screen reader hears that the region is loading instead of hearing
 * nothing at all.
 */

/**
 * The value block of a figure.
 *
 * The size of the `text-figure` line box, so the number that lands
 * later does not move the figure. The strip's value line is
 * `leading-none`, so its line box is the font size: 24 pixels.
 */
export function StatValueSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton
      data-placeholder="stat-value"
      aria-busy="true"
      aria-label="Loading"
      className={cn("h-6 w-16", className)}
    />
  );
}

/**
 * An inline count: a heading's count, a caption's count.
 *
 * The size of a line of body text, so it sits in the line it
 * replaces.
 */
export function CountSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton
      data-placeholder="count"
      aria-busy="true"
      aria-label="Loading"
      className={cn("h-4 w-10", className)}
    />
  );
}

/**
 * A paragraph of text.
 *
 * One line per line asked for. The lines are the width of the block
 * they stand in, so the text that lands later does not move the
 * block. The class name sizes the lines, so a placeholder can take
 * the shape of the thing it stands in for.
 */
export function TextSkeleton({ lines = 1, className }: { lines?: number; className?: string }) {
  return (
    <div data-placeholder="text" aria-busy="true" aria-label="Loading" className="space-y-2">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={cn("h-4 w-full", className)} />
      ))}
    </div>
  );
}

/**
 * One card: a card of a list's card view, a glance card.
 */
export function CardSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton
      data-placeholder="card"
      aria-busy="true"
      aria-label="Loading"
      className={cn("h-28 w-full", className)}
    />
  );
}

/**
 * A block of a page: a chart, a panel.
 */
export function PanelSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton
      data-placeholder="panel"
      aria-busy="true"
      aria-label="Loading"
      className={cn("h-32 w-full", className)}
    />
  );
}
