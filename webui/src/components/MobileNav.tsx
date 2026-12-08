import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";

import { useGameStatus, useSession } from "@/api/queries";
import { useLogout } from "@/api/mutations";
import { FocusClock } from "./FocusClock";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, type NavItem } from "@/nav";
import { useLayout } from "@/providers/layout-provider";
import { useTheme, type Theme } from "@/providers/theme-provider";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const THEMES: Array<{ value: Theme; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/**
 * The phone's menu.
 *
 * The bottom bar holds the pages a person opens every day. This holds
 * **every** page, the ones in the bar included: a menu that shows
 * half the navigation is a menu that has to be checked twice.
 *
 * It is a sheet from the bottom, not a drawer from the side: a sheet
 * comes up from the thumb, and it is the shape the phone's other
 * surfaces (the bulk actions, the filters) already use.
 *
 * There is no close button. The sheet is dismissed by tapping outside
 * it, which is what a finger expects, and a button in the corner of a
 * sheet is a thing to look at rather than a thing to press.
 *
 * The account lives here, because the phone has no top bar.
 */
export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen } = useLayout();
  const gameStatus = useGameStatus();
  const { theme, setTheme } = useTheme();
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();

  function isVisible(item: NavItem): boolean {
    if (item.hidden) return false;
    if (item.requiresGame && gameStatus.data && !gameStatus.data.enabled) return false;
    return true;
  }

  const groups = NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter(isVisible).sort((left, right) => left.order - right.order),
  })).filter((group) => group.items.length > 0);

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="bottom" className="gap-0 rounded-t-2xl p-0" showCloseButton={false}>
        <SheetHeader className="border-b border-line px-4 py-3">
          <SheetTitle className="text-lead font-semibold text-ink">Menu</SheetTitle>
        </SheetHeader>
        <div className="max-h-[60dvh] overflow-y-auto overscroll-contain px-2 py-3">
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

        {/* The account. The phone has no top bar, so this is where
            the theme and the way out are. */}
        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-body text-ink">{session.data?.username ?? "Account"}</p>
            <FocusClock onlyWhenRunning />
          </div>
          <div className="flex items-center gap-1">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={theme}
              onValueChange={(value) => {
                if (value) setTheme(value as Theme);
              }}
            >
              {THEMES.map(({ value, label: themeLabel, Icon }) => (
                <ToggleGroupItem key={value} value={value} aria-label={`${themeLabel} theme`}>
                  <Icon aria-hidden="true" className="size-4" />
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={() => {
                logout.mutate(undefined, {
                  onSuccess: () => navigate("/login", { replace: true }),
                });
              }}
            >
              <LogOut aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
