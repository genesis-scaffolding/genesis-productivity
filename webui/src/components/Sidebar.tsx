import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { cn } from "@/lib/utils";
import { NavList } from "./NavList";
import { Button } from "./ui/button";

export interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

/**
 * The desktop rail.
 *
 * It is hidden below lg. The mobile drawer in MobileNav is the same nav.
 */
export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r border-line bg-panel transition-[width] duration-150 lg:flex",
        collapsed ? "w-16" : "w-64",
      )}
    >
      <div className={cn("flex h-14 items-center gap-2 border-b border-line px-3", collapsed && "justify-center px-0")}>
        {!collapsed ? <span className="truncate text-body font-semibold text-ink">Genesis Productivity</span> : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggle}
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          aria-expanded={!collapsed}
          className={cn(!collapsed && "ml-auto")}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" className="size-4" /> : <PanelLeftClose aria-hidden="true" className="size-4" />}
        </Button>
      </div>

      <NavList collapsed={collapsed} />
    </aside>
  );
}
