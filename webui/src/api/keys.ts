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
} as const;
