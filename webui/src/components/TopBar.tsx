import { useHealth } from "@/api/queries";
import { LG_UP, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { FocusClock, StartFocusButton } from "./FocusClock";
import { StatusBadge } from "./StatusBadge";
import { AddTaskButton } from "./tasks/AddTaskButton";

/**
 * The top bar of the desktop.
 *
 * The bar is quiet on purpose: the name of the app is the sidebar's
 * job, the theme and the account are the settings page's, and the
 * page's own title is right below. What the bar keeps is what is
 * live: the API's health, the running session (the wide pill in the
 * middle, the thing a glance finds), and the two things a hand
 * reaches for: the start button and the new task button.
 *
 * The phone has no top bar; the bottom bar and the page's own title
 * carry the rest.
 */
export function TopBar() {
  // The header is `lg:flex` only: below `lg` it is CSS-hidden and
  // the badge never renders, so the health poll is gated on the
  // viewport that shows it.
  const isDesktop = useMediaQuery(LG_UP);
  const health = useHealth(isDesktop);

  const tone = health.isError ? "danger" : health.isPending ? "neutral" : "success";
  const label = health.isError ? "API unreachable" : health.isPending ? "Checking API" : health.data?.status ?? "unknown";

  return (
    <header className="hidden h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-4 sm:gap-3 lg:flex">
      {/* The API's health is the operator's business. It is on the
          desktop, where there is room for it, and not on the phone. */}
      <StatusBadge tone={tone} className="hidden gap-1.5 sm:inline-flex">
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full",
            health.isError ? "bg-danger" : health.isPending ? "bg-ink-muted" : "bg-success",
          )}
        />
        {label}
      </StatusBadge>

      {/* The running session, in the middle of the bar: the wide
          pill when one is running, and nothing at all when there is
          not (the start button on the right is the other state). */}
      <div className="flex flex-1 items-center justify-center">
        <FocusClock onlyWhenRunning wide />
      </div>

      <div className="flex items-center gap-1">
        <StartFocusButton />
        <AddTaskButton />
      </div>
    </header>
  );
}
