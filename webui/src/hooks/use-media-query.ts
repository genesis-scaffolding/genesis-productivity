import { useCallback, useSyncExternalStore } from "react";

/**
 * True when the media query matches the viewport.
 *
 * The hook is the one place the SPA reads the viewport. The calendar
 * grid uses it: from `md` up the week is seven columns, below `md` it
 * is a one-column agenda, and the two are different structures, not
 * the same markup with different classes.
 *
 * The value is read through `useSyncExternalStore`, so the first
 * render already has the right answer and there is no flash of the
 * wrong layout. A browser without `matchMedia` (or a test
 * environment) answers `false`: the phone layout is the base layout.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
      }
      const list = window.matchMedia(query);
      list.addEventListener("change", onStoreChange);
      return () => list.removeEventListener("change", onStoreChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  }, [query]);

  const getServerSnapshot = useCallback(() => false, []);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** The breakpoint of the calendar grid: `md` and up is the week grid. */
export const MD_UP = "(min-width: 48rem)";

/**
 * The breakpoint of the desktop: `lg` and up.
 *
 * `lg` is where the app stops being a phone: the navigation rail
 * replaces the drawer and the phone's capture button is gone. The
 * add task panel opens from here (ADR-042).
 */
export const LG_UP = "(min-width: 64rem)";
