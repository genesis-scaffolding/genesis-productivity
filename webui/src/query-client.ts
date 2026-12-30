import { QueryClient } from "@tanstack/react-query";

/**
 * The one query client of the SPA.
 *
 * Module-level, so the router's guard loader can seed the cache it
 * shares with the pages: the loader's session and config answers
 * are the same resources `useSession` and `useUserConfig` read, and
 * the pages must not fetch them a second time.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});