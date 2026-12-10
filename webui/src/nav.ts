import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ContactRound,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  NotebookPen,
  Repeat,
  Settings,
  Sparkles,
  Swords,
  Timer,
  User,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Lower sorts first. A SPA has no filename ordering, so it is explicit. */
  order: number;
  /**
   * The item is never shown.
   *
   * The setup wizard is registered but hidden: it is reached through
   * the guard.
   */
  hidden?: boolean;
  /**
   * The item is shown only while the game layer is on.
   *
   * The Character page belongs to the life-gamification layer, and
   * the layer is a deliberate user choice.
   */
  requiresGame?: boolean;
  /**
   * The item is in the phone's bottom bar.
   *
   * The bottom bar has room for four. Everything else is under
   * "More". The bar is the phone's front door: the pages a person
   * opens every day are one tap away, and the rest are two.
   */
  primary?: boolean;
}

export interface NavGroup {
  label: string;
  items: Array<NavItem>;
}

/**
 * The navigation registry. Add a page here when it is added to the
 * router.
 *
 * The registry is data, so a hidden item is a flag. The rest of the
 * groups land with the pages they point at.
 */
export const NAV_GROUPS: Array<NavGroup> = [
  {
    label: "Productivity",
    items: [
      { label: "Today", to: "/", icon: LayoutDashboard, order: 10, primary: true },
      { label: "Focus", to: "/focus", icon: Timer, order: 20, primary: true },
      { label: "Projects", to: "/projects", icon: FolderKanban, order: 30 },
      { label: "Tasks", to: "/tasks", icon: ListTodo, order: 40 },
      { label: "Calendar", to: "/calendar", icon: CalendarDays, order: 50 },
      { label: "Series", to: "/series", icon: Repeat, order: 55 },
      { label: "Journal", to: "/journal", icon: NotebookPen, order: 60, primary: true },
      { label: "Contacts", to: "/contacts", icon: ContactRound, order: 70 },
      { label: "Statistics", to: "/statistics", icon: BarChart3, order: 80 },
    ],
  },
  {
    label: "User",
    items: [
      { label: "Character", to: "/character", icon: Swords, order: 10, requiresGame: true },
      { label: "Profile", to: "/profile", icon: User, order: 20 },
      { label: "Life Story", to: "/life-story", icon: BookOpen, order: 30 },
    ],
  },
  {
    label: "Account",
    items: [
      { label: "Settings", to: "/settings", icon: Settings, order: 10 },
      { label: "Setup", to: "/setup", icon: Sparkles, order: 20, hidden: true },
    ],
  },
];

/**
 * The phone's bottom bar.
 *
 * The primary items, in the order they appear in the bar.
 */
export const PRIMARY_NAV: Array<NavItem> = NAV_GROUPS.flatMap((group) => group.items)
  .filter((item) => item.primary)
  .sort((left, right) => left.order - right.order);
