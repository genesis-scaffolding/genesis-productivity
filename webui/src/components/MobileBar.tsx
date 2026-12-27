import { MoreVertical } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";

import { cn } from "@/lib/utils";
import { PRIMARY_NAV } from "@/nav";
import { useLayout } from "@/providers/layout-provider";
import { MobileQuickAdd } from "./MobileQuickAdd";
import { Button } from "./ui/button";

/**
 * The phone's bottom bar.
 *
 * A floating pill with the pages a person opens every day, and the
 * round capture button beside it.
 *
 * **The bar never covers the content.** The content column has a
 * bottom inset on the phone, so the last row of a list is reachable
 * by scrolling.
 *
 * **It is a phone thing.** The desktop has the rail, and the bar is
 * hidden from `lg` up.
 *
 * The capture button opens the quick add tray, a column of pills
 * above it: add a task, work, and the five quick sessions
 * (`MobileQuickAdd`, ADR-052). The button is hidden on the task form
 * itself.
 *
 * It is the phone's surface and it stays one: below `lg` every add
 * task affordance navigates to the page. The desktop opens the side
 * panel over the page it was pressed on (ADR-042), and the phone
 * keeps the page, where the form has the room it needs.
 */
export function MobileBar() {
  const { setMobileNavOpen, bulkSelectionActive } = useLayout();
  const location = useLocation();

  // On the form itself the capture button is the thing you are
  // already doing.
  const onTheForm = location.pathname === "/tasks/new" || location.pathname.endsWith("/edit");

  // A selection takes the bottom of the phone.
  //
  // The bar and the bulk bar are both fixed to the bottom of the
  // phone, and they were both there: the bulk bar's own row was
  // behind the navigation pill. While a selection is up the
  // navigation goes away - in a selection the job is the selection,
  // the capture button is not wanted, and "Clear" is one tap away.
  if (bulkSelectionActive) return null;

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
      {/* The nav pill: centred on the frame on its own.
          The capture button used to sit beside it in the same row,
          and its weight pulled the pair's centre off the frame's
          centre. The pill is centred by itself now; the button is
          pinned to the right edge on its own. */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden"
        aria-label="Main navigation"
      >
        <nav className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-line bg-panel p-1 shadow-[var(--bar-shadow)]">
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
            <MoreVertical aria-hidden="true" className="size-4" />
          </Button>
        </nav>
      </div>

      {/* The capture button: pinned to the right edge of the frame,
          clear of the centred nav pill. The tray rises above it
          along the same edge (ADR-052). */}
      {onTheForm ? null : (
        <div className="pointer-events-auto fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-3 z-40 lg:hidden">
          <MobileQuickAdd />
        </div>
      )}
    </>
  );
}
