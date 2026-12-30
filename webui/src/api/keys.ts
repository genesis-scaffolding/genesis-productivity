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
  game: {
    all: ["game"] as const,
    status: ["game", "status"] as const,
    character: ["game", "character"] as const,
    curve: ["game", "curve"] as const,
  },
  profile: {
    all: ["profile"] as const,
    content: (target: string) => ["profile", "content", target] as const,
    history: (target: string) => ["profile", "history", target] as const,
  },
  backup: {
    all: ["backup"] as const,
  },
  tasks: {
    all: ["tasks"] as const,
    // The prefix of every list entry: the invalidation a write
    // makes when it may have moved a row between pages. It does
    // not touch the details or the tag vocabulary.
    listPrefix: ["tasks", "list"] as const,
    list: (query: unknown) => ["tasks", "list", query] as const,
    detail: (uid: string) => ["tasks", "detail", uid] as const,
    // The tags in play (ADR-051). Their own key: the vocabulary is
    // not a page of tasks, and it does not change with the filter of
    // the task list.
    tags: ["tasks", "tags"] as const,
  },
  projects: {
    all: ["projects"] as const,
    // The prefix of every list entry, like the tasks'.
    listPrefix: ["projects", "list"] as const,
    list: (query: unknown) => ["projects", "list", query] as const,
    detail: (uid: string) => ["projects", "detail", uid] as const,
    summary: (uid: string) => ["projects", "summary", uid] as const,
  },
  // The activity logs live under their own root: a write on a task
  // does not change its log, so the log is not invalidated by every
  // patch of the task. The writes that do change it name it.
  activity: {
    all: ["activity"] as const,
    task: (uid: string) => ["activity", "tasks", uid] as const,
    project: (uid: string) => ["activity", "projects", uid] as const,
  },
  journals: {
    all: ["journals"] as const,
    listPrefix: ["journals", "list"] as const,
    list: (query: unknown) => ["journals", "list", query] as const,
    detail: (uid: string) => ["journals", "detail", uid] as const,
    periodPrefix: ["journals", "period"] as const,
    period: (type: string, date: string) => ["journals", "period", type, date] as const,
  },
  series: {
    all: ["recurrences"] as const,
    listPrefix: ["recurrences", "list"] as const,
    list: (query: unknown) => ["recurrences", "list", query] as const,
    detail: (uid: string) => ["recurrences", "detail", uid] as const,
  },
  timeLog: {
    all: ["time-log"] as const,
    listPrefix: ["time-log", "list"] as const,
    list: (query: unknown) => ["time-log", "list", query] as const,
    detail: (uid: string) => ["time-log", "detail", uid] as const,
    active: ["time-log", "active"] as const,
  },
  statistics: {
    all: ["statistics"] as const,
    // The period, the anchors and the recent-session limit, so a
    // week and a month are separate cache entries and a refetch of
    // one never serves another. The limit is part of the key: the
    // month tab's full list must not serve the default list.
    window: (
      period: string,
      week: string | null,
      month: string | null,
      recentLimit: number | null = null,
    ) => ["statistics", period, week, month, recentLimit] as const,
  },
  events: {
    all: ["events"] as const,
    // The full query string of the window: limit, offset, sort,
    // q, start and end. A start-only key would serve one window's
    // answer for another.
    week: (params: string) => ["events", "week", params] as const,
  },
  contacts: {
    all: ["contacts"] as const,
    listPrefix: ["contacts", "list"] as const,
    list: (query: unknown) => ["contacts", "list", query] as const,
    detail: (uid: string) => ["contacts", "detail", uid] as const,
  },
} as const;
