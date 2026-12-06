import { NavLink } from "react-router-dom";

import { useGameStatus } from "@/api/queries";
import { cn } from "@/lib/utils";
import { NAV_GROUPS, type NavItem } from "../nav";

export interface NavListProps {
  /** The rail shows icons only. */
  collapsed?: boolean;
  /** Called after a link is chosen. The drawer closes. */
  onNavigate?: () => void;
}

/**
 * The navigation list.
 *
 * One markup, two places: the desktop rail and the mobile drawer. There is
 * no viewport JavaScript and no second copy of the nav.
 *
 * The registry decides what is shown: an item that is hidden never
 * appears, and the Character entry follows the game layer, which the
 * API reports.
 */
export function NavList({ collapsed = false, onNavigate }: NavListProps) {
  const gameStatus = useGameStatus();

  function isVisible(item: NavItem): boolean {
    if (item.hidden) return false;
    if (item.requiresGame && gameStatus.data && !gameStatus.data.enabled) return false;
    return true;
  }

  return (
    <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
      {NAV_GROUPS.map((group) => {
        const items = [...group.items].sort((left, right) => left.order - right.order).filter(isVisible);
        if (items.length === 0) return null;
        return (
          <div key={group.label} className="mb-4">
            {collapsed ? null : (
              <p className="px-2 pb-1 text-[0.6875rem] font-semibold tracking-wider text-ink-muted uppercase">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === "/"}
                    title={collapsed ? item.label : undefined}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 rounded-[var(--radius)] px-2 py-2 text-sm transition",
                        "coarse:min-h-11",
                        collapsed && "justify-center px-0",
                        isActive ? "bg-brand/10 text-brand" : "text-ink-muted hover:bg-panel-muted hover:text-ink",
                      )
                    }
                  >
                    <item.icon aria-hidden="true" className="size-4 shrink-0" />
                    {collapsed ? null : <span className="truncate">{item.label}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
