import { MoreHorizontal, Plus } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";

import { cn } from "@/lib/utils";
import { PRIMARY_NAV } from "@/nav";
import { useLayout } from "@/providers/layout-provider";
import { Button } from "./ui/button";

/**
 * The phone's bottom bar.
 *
 * It floats above the content: a pill with the pages a person opens
 * every day, and the round capture button beside it. The bar is the
 * reason the phone's navigation is one tap instead of two.
 *
 * **The bar never covers the content.** The content column has a
 * bottom inset on the phone, so the last row of a list is reachable
 * by scrolling and is not hidden behind the pill.
 *
 * **It is a phone thing.** The desktop has the rail, and the bar is
 * hidden from `lg` up.
 *
 * The capture button opens the task form. It is a link to
 * `/tasks?new=1` rather than a callback: the form belongs to the
 * tasks page, and a URL is the only thing that can cross the pages
 * without a provider.
 */
export function MobileBar() {
  const { setMobileNavOpen } = useLayout();
  const navigate = useNavigate();

  return (
    <>
      {/* The fade under the bar.
          A shadow alone does not separate a floating bar from a page
          that scrolls under it: the content arrives at the bar's edge
          at full contrast. The fade lets the content go quiet as it
          goes under. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-28 bg-gradient-to-t from-canvas via-canvas/70 to-transparent lg:hidden"
      />
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden"
        aria-label="Main navigation"
      >
      <div className="pointer-events-auto flex items-center gap-2">
        <nav className="flex items-center gap-0.5 rounded-full border border-line bg-panel p-1 shadow-[var(--bar-shadow)]">
          {PRIMARY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              aria-label={item.label}
              className={({ isActive }) =>
                cn(
                  "flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-full px-2 text-micro transition",
                  isActive ? "bg-brand/10 text-brand" : "text-ink-muted",
                )
              }
            >
              <item.icon aria-hidden="true" className="size-4" />
              <span className="leading-none">{item.label}</span>
            </NavLink>
          ))}
          <Button
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11 rounded-full text-ink-muted"
            aria-label="Menu"
            onClick={() => setMobileNavOpen(true)}
          >
            <MoreHorizontal aria-hidden="true" className="size-4" />
          </Button>
        </nav>

        <Button
          size="icon"
          className="size-14 min-h-14 min-w-14 rounded-full shadow-[var(--bar-shadow)]"
          aria-label="Add a task"
          onClick={() => navigate("/tasks?new=1")}
        >
          <Plus aria-hidden="true" className="size-6" />
        </Button>
      </div>
      </div>
    </>
  );
}
