import type { ReactNode } from "react";

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

/**
 * The placeholder a page shows when it has nothing to list.
 *
 * The shape is the shadcn `Empty` block: the frame, the header with
 * the title and the description, and the content with the action.
 * The component stays the app's: its callers are the app's, and the
 * app decides what an empty state says.
 */
export function EmptyState({ title, description, action, className }: EmptyStateProps) {
  return (
    <Empty className={cn("border border-line", className)}>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
