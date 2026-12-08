import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface PillProps {
  children: ReactNode;
  /** The size of the words. The card's facts are labels; a page's
      identity line is body copy. */
  size?: "label" | "body";
  /** The tone: a fact, or the one thing that is the point. */
  tone?: "muted" | "brand" | "danger";
  className?: string;
}

/**
 * A fact, as a chip.
 *
 * The chip is the app's summary vocabulary: a card's facts and a
 * page's identity line are the same thing at two sizes. A label and
 * a value side by side ("STATUS Needs action") is a form, and a form
 * is what the summary replaced.
 */
export function Pill({ children, size = "label", tone = "muted", className }: PillProps) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full px-2 py-0.5",
        size === "label" ? "text-label" : "text-body",
        tone === "brand" && "bg-brand/10 text-brand",
        tone === "danger" && "bg-danger/10 text-danger",
        tone === "muted" && "bg-panel-muted text-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}
