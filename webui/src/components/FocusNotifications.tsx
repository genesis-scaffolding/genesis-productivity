import { useRunningSession } from "@/api/queries";
import { useFocusNotifications } from "@/hooks/use-focus-notifications";

/**
 * The browser notifications of the focus sessions (ADR-054).
 *
 * A component that renders nothing, mounted in the shell: the hook
 * behind it observes the running-session poll and the local tick,
 * and fires the two notifications (the end of a session, the
 * 30-minute milestone) from wherever the shell is. The shell runs on
 * every route, so the triggers fire on every route.
 *
 * The poll is joined, not duplicated: `useRunningSession` is the
 * same query the clock pill and the focus page read, so there is one
 * request stream.
 */
export function FocusNotifications() {
  const running = useRunningSession();
  useFocusNotifications(running.data?.sessions ?? []);
  return null;
}
