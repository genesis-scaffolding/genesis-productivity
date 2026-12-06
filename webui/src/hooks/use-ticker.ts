import { useEffect, useState } from "react";

/**
 * A local clock.
 *
 * It returns the current time as a timestamp and moves it forward
 * every `intervalMs` milliseconds. The value is the browser's, so it
 * is only as good as the browser's clock: it is used to tick the
 * seconds of a session, never to decide what is running.
 *
 * The server is the source of truth of the running session. This
 * hook is the clock that counts the seconds of the session the server
 * reported, so the two surfaces (the SPA and the CLI) never have to
 * keep a timer in step.
 *
 * @param intervalMs How often the timestamp moves. The clock's own
 *   accuracy is one second, so the focus clock asks for 1_000.
 * @returns The current timestamp in milliseconds.
 */
export function useTicker(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (intervalMs <= 0) return undefined;

    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}
