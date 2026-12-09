import { useEffect, useRef, type RefObject } from "react";

export interface SearchFieldOptions {
  /** The value the field holds now. */
  value: string;
  /**
   * The value changes.
   *
   * It is called after the debounce, so the caller writes one URL
   * and not one per keystroke.
   */
  onCommit: (value: string) => void;
  /** The wait before the value is committed, in milliseconds. */
  delay?: number;
}

export interface SearchFieldState {
  /** The ref of the input. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** The input's change. It is debounced. */
  onChange: (value: string) => void;
}

/**
 * A search field that belongs to the URL.
 *
 * The field is uncontrolled: the text belongs to the reader while
 * they type, and the URL owns the filter. The change is debounced,
 * so a filter is one URL and not one per keystroke.
 *
 * The effect adopts a value the URL was given from outside: the
 * back button, a shared link, a filter that was cleared.
 */
export function useSearchField({ value, onCommit, delay = 300 }: SearchFieldOptions): SearchFieldState {
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (input && input.value !== value) input.value = value;
  }, [value]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function onChange(next: string) {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onCommit(next);
    }, delay);
  }

  return { inputRef, onChange };
}
