import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface PageContainerProps {
  children: ReactNode;
  className?: string;
}

/**
 * The content column.
 *
 * It owns the gutters and the capped width, so no page re-implements them.
 * The content never grows past 1280px, so a wide screen shows the same page
 * with margins instead of a stretched page.
 */
export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:max-w-6xl lg:px-8 2xl:max-w-7xl",
        className,
      )}
    >
      {children}
    </div>
  );
}
