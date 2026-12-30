import { useEffect, useRef } from "react";

import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/**
 * The tab strip of a page.
 *
 * The settings page (ADR-047) and the statistics page (ADR-058) share
 * this markup. On a phone the strip is a horizontal row that scrolls
 * sideways, so the active tab is centred when the page opens; the
 * strip is measured, not assumed, because the labels are wider once
 * the font has loaded. The settings page keeps its vertical rail on
 * desktop (`vertical`), the statistics page stays a horizontal row at
 * every width (`horizontal`).
 */
export function TabStrip<T extends string>({
  tabs,
  value,
  orientation = "horizontal",
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  /** The desktop orientation: a vertical rail, or a horizontal row. */
  orientation?: "horizontal" | "vertical";
}) {
  const vertical = orientation === "vertical";
  const stripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const list = strip.querySelector<HTMLElement>('[data-slot="tabs-list"]');

    function centerActive() {
      const active = strip?.querySelector<HTMLElement>('[data-state="active"]');
      if (!active || !strip) return;
      const stripBox = strip.getBoundingClientRect();
      const activeBox = active.getBoundingClientRect();
      const delta = activeBox.left - stripBox.left - (stripBox.width - activeBox.width) / 2;
      if (Math.abs(delta) < 1) return;
      strip.scrollBy({ left: delta });
    }

    centerActive();
    // jsdom has no ResizeObserver, and a browser without one does not
    // need the strip to follow the window.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(centerActive);
    observer.observe(strip);
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [value]);

  return (
    <div
      ref={stripRef}
      // The strip scrolls sideways on a phone. The mobile rule
      // forces overflow-y to hidden so the strip can never scroll
      // or chop vertically (CSS computes overflow-y: auto to
      // auto when overflow-x is auto, so it must be stated), and
      // hides its scrollbar; horizontal scrolling is kept. The
      // vertical rail is a sticky column instead.
      className={
        vertical
          ? "sticky top-0 z-10 shrink-0"
          : "scrollbar-hidden overflow-x-auto overflow-y-hidden"
      }
    >
      <TabsList className={vertical ? "flex-col items-stretch gap-1" : "w-max gap-1"}>
        {tabs.map((entry) => (
          <TabsTrigger
            key={entry.id}
            value={entry.id}
            className={cn(
              "h-auto flex-none px-3 py-2 text-body text-ink-muted",
              vertical ? "w-full justify-start" : "shrink-0",
            )}
          >
            {entry.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}