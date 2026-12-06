import { useEffect, useState } from "react";

/**
 * Return a value that only changes after `delayMs` of quiet.
 *
 * The search box uses it: the filter state is the URL, so every
 * keystroke would be a navigation. The value that is returned is the
 * one to send to the API.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
