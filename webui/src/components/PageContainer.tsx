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
 *
 * The top margin is larger below `lg`, where there is no top bar: the
 * focus pill's fade band washes the top of the screen there, and the
 * first thing on the page must not be under it. From `lg` up the top
 * bar holds that strip and the margin is the usual one.
 */
export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-5xl px-4 pt-12 pb-6 sm:px-6 lg:max-w-6xl lg:px-8 lg:py-6 2xl:max-w-7xl",
        className,
      )}
    >
      {children}
    </div>
  );
}
