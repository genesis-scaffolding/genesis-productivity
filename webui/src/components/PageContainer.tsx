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
 * The top margin is a little larger below `lg`, where there is no top
 * bar: the focus pill's fade band washes the top of the screen there,
 * and the page's title wants a little air. From `lg` up the top bar
 * holds that strip and the margin is the usual one.
 */
export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-5xl px-5 pt-7 pb-6 sm:px-7 lg:max-w-6xl lg:px-9 lg:pt-7 lg:pb-6 2xl:max-w-7xl",
        className,
      )}
    >
      {children}
    </div>
  );
}
