import { NavLink } from "react-router-dom";

import { useGameStatus } from "@/api/queries";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, type NavItem } from "@/nav";
import { useLayout } from "@/providers/layout-provider";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";

/**
 * The phone's "More" sheet.
 *
 * The bottom bar holds the pages a person opens every day. This holds
 * the rest, so the bar can stay four items wide and the phone's
 * navigation stays one tap.
 *
 * It is a bottom sheet, not a drawer from the side: a sheet comes up
 * from the thumb, and it is the shape the phone's other surfaces
 * (the bulk actions, the filters) already use.
 */
export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen } = useLayout();
  const gameStatus = useGameStatus();

  function isVisible(item: NavItem): boolean {
    if (item.hidden) return false;
    if (item.requiresGame && gameStatus.data && !gameStatus.data.enabled) return false;
    return true;
  }

  const groups = NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => !item.primary)
      .filter(isVisible)
      .sort((left, right) => left.order - right.order),
  })).filter((group) => group.items.length > 0);

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="bottom" className="gap-0 rounded-t-2xl p-0">
        <SheetHeader className="border-b border-line px-4 py-3">
          <SheetTitle className="text-lead font-semibold text-ink">More</SheetTitle>
        </SheetHeader>
        <div className="max-h-[70dvh] overflow-y-auto overscroll-contain px-2 py-3">
          {groups.map((group) => (
            <div key={group.label} className="mb-3 last:mb-0">
              <p className="px-2 pb-1 text-micro font-semibold tracking-wider text-ink-muted uppercase">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => setMobileNavOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "flex min-h-11 items-center gap-3 rounded-[var(--radius)] px-2 text-body transition",
                          isActive ? "bg-brand/10 text-brand" : "text-ink",
                        )
                      }
                    >
                      <item.icon aria-hidden="true" className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
