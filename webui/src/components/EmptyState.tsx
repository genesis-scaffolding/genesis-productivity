import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

/** The placeholder a page shows when it has nothing to list. */
export function EmptyState({ title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-[var(--radius)] border border-dashed border-line",
        "px-6 py-10 text-center",
        className,
      )}
    >
      <p className="text-body font-medium text-ink">{title}</p>
      {description ? <p className="max-w-md text-body text-ink-muted">{description}</p> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}
