import { QueryClient, type Query } from "@tanstack/react-query";
import { persistQueryClient } from "@tanstack/react-query-persist-client";

import { queryPersister } from "./lib/persistence";

/**
 * The one query client of the SPA.
 *
 * Module-level, so the router's guard loader can seed the cache it
 * shares with the pages: the loader's session and config answers
 * are the same resources `useSession` and `useUserConfig` read, and
 * the pages must not fetch them a second time.
 *
 * The read cache is persisted (ADR-060 D2): only the task list and
 * the running session are dehydrated, into the `query-cache`
 * IndexedDB store, with a 7 day whole-store max age and the build
 * id as the buster. Every other query family stays memory-only.
 * `main.tsx` awaits the restore before the first render; the
 * sign-out path clears the persisted storage next to
 * `queryClient.clear()`.
 */

declare const __BUILD_ID__: string;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** The persisted store's whole-store max age: 7 days. */
export const PERSIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/** The build id, the persister's buster. */
export const BUILD_ID: string = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";

/**
 * Whether a query belongs to one of the two persisted families.
 *
 * The task list (every `["tasks", "list", ...]` entry) and the
 * running session (`["time-log", "active"]`) only. The session,
 * the configuration and every other family are not persisted.
 */
export function isPersistedQuery(query: Query): boolean {
  const key = query.queryKey;
  if (key[0] === "tasks" && key[1] === "list") return true;
  return key[0] === "time-log" && key[1] === "active";
}

/**
 * Start persisting the client. Returns the unsubscribe function
 * and the restore promise: the app awaits the promise before the
 * first render, so a cold offline start renders the restored
 * task list.
 */
export function startPersistence(): [() => void, Promise<void>] {
  return persistQueryClient({
    queryClient,
    persister: queryPersister,
    maxAge: PERSIST_MAX_AGE,
    buster: BUILD_ID,
    dehydrateOptions: {
      shouldDehydrateQuery: (query) => isPersistedQuery(query),
    },
  });
}