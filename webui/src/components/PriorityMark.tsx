import { priorityBand, priorityLabel } from "@/lib/priority";
import { cn } from "@/lib/utils";

/**
 * How urgent a thing is, in the one language the app uses for it.
 *
 * A priority is stored as a number between 1 and 9. A number in that
 * range is a ranking, and a ranking means nothing to read: "7" says
 * nothing to a person glancing down a list. "High" does, and the dot
 * carries the colour so the eye can find the urgent ones without
 * reading a word.
 *
 * The number stays available: it is the cell's title, and the inline
 * editor still takes it.
 */
export function PriorityMark({
  priority,
  className,
}: {
  priority: number | null | undefined;
  className?: string;
}) {
  const band = priorityBand(priority);
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}
      title={`Priority ${priority ?? 5} of 9`}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          band === "high" ? "bg-danger" : band === "low" ? "bg-ink-muted" : "bg-brand",
        )}
      />
      {priorityLabel(priority)}
    </span>
  );
}
