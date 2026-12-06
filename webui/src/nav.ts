import {
  BarChart3,
  CalendarDays,
  ContactRound,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  NotebookPen,
  Timer,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Lower sorts first. A SPA has no filename ordering, so it is explicit. */
  order: number;
}

export interface NavGroup {
  label: string;
  items: Array<NavItem>;
}

/**
 * The navigation registry. Add a page here when it is added to the
 * router.
 *
 * The registry is data, so a hidden item is a flag, not a second code
 * path. The rest of the groups land with the pages they point at.
 */
export const NAV_GROUPS: Array<NavGroup> = [
  {
    label: "Productivity",
    items: [
      { label: "Dashboard", to: "/", icon: LayoutDashboard, order: 10 },
      { label: "Focus", to: "/focus", icon: Timer, order: 20 },
      { label: "Projects", to: "/projects", icon: FolderKanban, order: 30 },
      { label: "Tasks", to: "/tasks", icon: ListTodo, order: 40 },
      { label: "Calendar", to: "/calendar", icon: CalendarDays, order: 50 },
      { label: "Journal", to: "/journal", icon: NotebookPen, order: 60 },
      { label: "Contacts", to: "/contacts", icon: ContactRound, order: 70 },
      { label: "Statistics", to: "/statistics", icon: BarChart3, order: 80 },
    ],
  },
];
