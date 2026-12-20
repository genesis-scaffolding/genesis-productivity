import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
import { useLayout } from "@/providers/layout-provider";
import { cn } from "@/lib/utils";

/**
 * One selected row, as the bar names it.
 */
export interface BulkBarItem {
  /** The identity of the row. */
  id: string;
  /** The name of the row. */
  label: string;
}

/**
 * What the surface needs to know about the selection.
 */
export interface BulkBarSurfaceContext {
  /** The surface is open. */
  open: boolean;
  /** The surface was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The number of the selected rows. */
  count: number;
  /** The number of the selected rows that are not on the current page. */
  offPage: number;
  /**
   * The session counter.
   *
   * The surface is a new session every time it opens: the step and
   * the drafts of the last session are gone. The counter is the
   * session's name, and the key of the surface.
   */
  session: number;
}

/**
 * The bulk action bar.
 *
 * The bar appears when the selection is not empty. It is fixed to
 * the bottom of the screen, so it is reachable with a thumb.
 *
 * The bar has **two layouts**:
 *
 * - on the phone it is two rows - the count, the list of the
 *   selected rows and the clear button on the first row, and one
 *   full-width "Actions" button on the second. The button opens the
 *   action surface, a bottom sheet, where every action is a
 *   full-width row of 48 pixels. Nothing is hidden behind a
 *   horizontal scroller;
 * - on the desktop it is one row: the count, the list, the inline
 *   fast path - the one-click selects - and an "Actions" button that
 *   opens the same surface as a centred dialog.
 *
 * A bulk action applies to **every selected row**, including the
 * ones that are not on the current page: the bar says how many of
 * them are off the page, and the surface says how many the action
 * reaches.
 *
 * The bar knows nothing about tasks or projects: the list fills it
 * with the rows to name, the fast path and the surface (ADR-050).
 */
export interface BulkBarProps {
  /** The selected row ids. */
  selectedIds: ReadonlySet<string>;
  /** The selected rows, for the list in the popover. */
  items: BulkBarItem[];
  /** The uids of the rows on the current page. */
  visibleIds: ReadonlySet<string>;
  /** The noun of the rows: "task" or "project". */
  noun: string;
  /**
   * The inline fast path.
   *
   * It is shown on the desktop only: on the phone every action is
   * behind the "Actions" button and the sheet.
   */
  fastPath?: ReactNode;
  /**
   * The action surface.
   *
   * The bar owns the surface's open state and the session counter,
   * and the list fills it with its own surface.
   */
  renderSurface: (context: BulkBarSurfaceContext) => ReactNode;
  /** The selection is cleared. */
  onClear: () => void;
}

export function BulkBar({
  selectedIds,
  items,
  visibleIds,
  noun,
  fastPath,
  renderSurface,
  onClear,
}: BulkBarProps) {
  const isDesktop = useMediaQuery(MD_UP);
  const { setBulkSelectionActive, sidebarCollapsed } = useLayout();
  const [surfaceOpen, setSurfaceOpen] = useState(false);
  // The surface is a new session every time it opens: the step and
  // the drafts of the last session are gone. The counter is the
  // session's name, and the key of the surface.
  const [surfaceSession, setSurfaceSession] = useState(0);

  const count = selectedIds.size;
  const offPage = [...selectedIds].filter((uid) => !visibleIds.has(uid)).length;

  /**
   * The surface opens.
   *
   * The session counter goes up, so the surface is mounted afresh:
   * the steps and the drafts of the last session are gone.
   */
  function openSurface() {
    setSurfaceSession((session) => session + 1);
    setSurfaceOpen(true);
  }

  /**
   * The bar takes the bottom of the phone.
   *
   * The navigation bar is a fixed element at the bottom of the phone
   * and so is this one. While the bar is up, the navigation goes
   * away: in a selection the job is the selection, and two bars in
   * the same place is one bar on top of the other.
   */
  useEffect(() => {
    if (count === 0) return;
    setBulkSelectionActive(true);
    return () => setBulkSelectionActive(false);
  }, [count, setBulkSelectionActive]);

  if (count === 0) return null;

  const showList = (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="shrink-0">
          Show
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <ScrollArea className="max-h-64">
          <ul className="space-y-1 pr-2 text-body">
            {items.map((item) => (
              <li key={item.id} className="truncate text-ink">
                {item.label}
                {visibleIds.has(item.id) ? null : (
                  <span className="text-ink-muted"> (not on this page)</span>
                )}
              </li>
            ))}
          </ul>
          {items.length < count ? (
            <p className="pt-2 text-label text-ink-muted">
              {count - items.length} of the selected {noun}s could not be read.
            </p>
          ) : null}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );

  return (
    <>
      {isDesktop ? (
        /* The desktop: one row, with the inline fast path. */
        /* The desktop bar sits over the content column, not over the
           rail: the rail is the navigation and the bar is the work,
           and a bar across both puts its first label in the middle
           of the navigation. */
        <div
          data-bulk-layout="desktop"
          className={cn(
            "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 py-2 backdrop-blur",
            sidebarCollapsed ? "lg:left-16" : "lg:left-60",
          )}
        >
          {/* The bar's row lines up with the content column, so the
              count sits where the content starts. */}
          <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 sm:max-w-6xl sm:px-6 lg:px-8 2xl:max-w-7xl">
            <span className="shrink-0 text-body font-medium text-ink">{count} selected</span>
            {offPage > 0 ? (
              <span className="shrink-0 text-body text-ink-muted">{offPage} not on this page</span>
            ) : null}

            {showList}

            {fastPath}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={openSurface}
            >
              Actions
            </Button>

            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
              <X aria-hidden="true" className="size-4" />
              Clear
            </Button>
          </div>
        </div>
      ) : (
        /* The phone: two rows, and the actions live in the sheet. */
        <div
          data-bulk-layout="phone"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {count} selected
              </span>
              {offPage > 0 ? (
                <span className="min-w-0 truncate text-body text-ink-muted">
                  {offPage} not on this page
                </span>
              ) : null}

              {showList}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={onClear}
              >
                <X aria-hidden="true" className="size-4" />
                Clear
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              onClick={openSurface}
            >
              Actions
            </Button>
          </div>
        </div>
      )}

      {renderSurface({
        open: surfaceOpen,
        onOpenChange: setSurfaceOpen,
        count,
        offPage,
        session: surfaceSession,
      })}
    </>
  );
}
