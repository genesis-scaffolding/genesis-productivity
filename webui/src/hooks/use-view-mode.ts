import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
import type { ViewChoice, ViewMode } from "@/lib/view-mode";

export type { ViewMode };

export interface ViewModeOptions {
  /** The choice the reader made. `auto` lets the room decide. */
  choice: ViewChoice;
  /**
   * The width the table needs to be drawn as a table in auto mode.
   *
   * This is the card threshold, not the scroll floor: a table that
   * does not fit its container scrolls inside its frame, and the
   * threshold only decides when the cards take over. Absent, the
   * table falls back to `minWidth`.
   */
  cardMinWidth?: number;
  /** The width the table needs to be drawn as a table. */
  minWidth: number;
}

export interface ViewModeState {
  /** The way the list is drawn. */
  mode: ViewMode;
  /** The ref of the element that holds the list. It is the one measured. */
  containerRef: RefObject<HTMLDivElement | null>;
}

/**
 * The way a list is drawn.
 *
 * Two things decide it: the choice the reader made, and the room the
 * list has.
 *
 * **The room is measured, not guessed.** The list is drawn as a table
 * when the container is at least as wide as the card threshold
 * (`cardMinWidth`, defaulting to the table's own minimum width), and
 * as cards when it is not. A table that does not fit its container
 * scrolls inside its frame: the threshold is not the scroll floor.
 * A list with three columns therefore becomes a table on a much
 * narrower screen than a list with nine, and a sidebar that
 * collapses gives the list the room it was waiting for.
 *
 * The width is read before the browser paints, so the first frame is
 * already the right one. The reader of the width only writes a new
 * answer when the answer changes, so a dragged window edge does not
 * re-render the list on every pixel.
 */
export function useViewMode({ choice, cardMinWidth, minWidth }: ViewModeOptions): ViewModeState {
  const threshold = cardMinWidth ?? minWidth;
  const containerRef = useRef<HTMLDivElement>(null);
  // The list is a table until the room says otherwise. The width is
  // read before the browser paints, so the first frame is already the
  // right one.
  const [fits, setFits] = useState(true);

  // The phone has no table.
  //
  // A table on a phone is a table that scrolls sideways, and a finger
  // has to hunt for the column it wants. The phone's list is the
  // cards, whatever the URL says.
  const phone = !useMediaQuery(MD_UP);

  const measure = useCallback(() => {
    const element = containerRef.current;
    if (!element) return;
    const width = element.getBoundingClientRect().width;
    // A container that is not laid out has no width to measure: it is
    // hidden, or the browser has not drawn it yet. The last answer
    // stands.
    if (width === 0) return;
    setFits(width >= threshold);
  }, [threshold]);

  useLayoutEffect(() => {
    measure();
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  const autoMode: ViewMode = fits ? "table" : "cards";
  const mode: ViewMode =
    phone && choice === "table" ? "cards" : choice === "auto" ? autoMode : choice;

  return { mode, containerRef };
}
