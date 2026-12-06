/**
 * The query key registry.
 *
 * Every hook uses one key factory, so an invalidation is a key
 * prefix and not a string literal.
 */

export const queryKeys = {
  health: ["health"] as const,
  session: {
    all: ["session"] as const,
    current: ["session", "current"] as const,
  },
  config: {
    all: ["user-config"] as const,
  },
  tasks: {
    all: ["tasks"] as const,
    list: (query: unknown) => ["tasks", "list", query] as const,
    detail: (uid: string) => ["tasks", "detail", uid] as const,
  },
  projects: {
    all: ["projects"] as const,
    list: (query: unknown) => ["projects", "list", query] as const,
    detail: (uid: string) => ["projects", "detail", uid] as const,
    summary: (uid: string) => ["projects", "summary", uid] as const,
  },
  journals: {
    all: ["journals"] as const,
    list: (query: unknown) => ["journals", "list", query] as const,
    detail: (uid: string) => ["journals", "detail", uid] as const,
    period: (type: string, date: string) => ["journals", "period", type, date] as const,
  },
  series: {
    all: ["recurrences"] as const,
    list: (query: unknown) => ["recurrences", "list", query] as const,
    detail: (uid: string) => ["recurrences", "detail", uid] as const,
  },
} as const;
