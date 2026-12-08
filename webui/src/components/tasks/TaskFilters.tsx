import { useEffect, useRef, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";

import { useProjects } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
import {
  EMPTY_TASK_FILTERS,
  type TaskFilters as TaskFilterSet,
  type TaskStatusFilter,
} from "@/lib/filters";
import { statusLabel } from "@/lib/status";
import { TaskFilterSheet } from "./TaskFilterSheet";
import {
  FilterChip,
  TaskDeadlineWindow,
  TaskProjectControl,
  TaskStatusControl,
} from "./task-filter-controls";

export interface TaskFiltersProps {
  /** The user's filters. The caller reads them from the URL. */
  filters: TaskFilterSet;
  /** The filter change. The caller writes it back to the URL. */
  onFiltersChange: (filters: TaskFilterSet) => void;
  /** The status filter. */
  status: TaskStatusFilter;
  /** The status filter change. */
  onStatusChange: (status: TaskStatusFilter) => void;
  /** The filters the caller fixed; their controls are hidden. */
  hiddenFilters?: Array<keyof TaskFilterSet>;
  /** The filters the caller fixed; they are shown as a read-only chip. */
  fixedFilters?: TaskFilterSet;
}

/**
 * The task filter controls.
 *
 * The filter state is the caller's: it lives in the URL, so a filtered
 * list is shareable and the back button restores it. The controls only
 * report a change.
 *
 * The header is **two layouts**, not one layout that is squeezed:
 *
 * - on the phone it is one row - the search field and a "Filters (N)"
 *   button - and the active filters are chips under the row. The
 *   button opens a bottom sheet with the status list, the project
 *   list and the deadline window. The status line never wraps and
 *   the content never scrolls sideways;
 * - on the desktop it is an organised block: the search field grows
 *   to fill the row, the status and the project are controls that
 *   say what they hold, and a "Filters" button opens a popover with
 *   the deadline window.
 *
 * The sort is not here: the table owns it (ADR-037, decision D5).
 */
export function TaskFilters({
  filters,
  onFiltersChange,
  status,
  onStatusChange,
  hiddenFilters = [],
  fixedFilters,
}: TaskFiltersProps) {
  const isDesktop = useMediaQuery(MD_UP);
  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.items ?? [];
  const [sheetOpen, setSheetOpen] = useState(false);

  // The search box is uncontrolled: the text belongs to the user while
  // they type, and the URL owns the filter. The debounce writes the
  // URL, and the effect adopts a value the URL was given from
  // outside (the back button, a shared link).
  const searchRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const input = searchRef.current;
    if (input && input.value !== filters.q) input.value = filters.q;
  }, [filters.q]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function handleSearch(value: string) {
    const next = { ...filters, q: value };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onFiltersChange(next);
    }, 300);
  }

  /** One filter changes; the rest of the set stays as it is. */
  function setFilter(patch: Partial<TaskFilterSet>) {
    onFiltersChange({ ...filters, ...patch });
  }

  /**
   * A status is removed from the selection.
   *
   * The last one goes means every status: the URL says `status=all`,
   * so the list does not fall back to the page's default behind the
   * user's back.
   */
  function removeStatus(value: string) {
    const selected = status.all ? [] : status.statuses;
    const next = selected.filter((candidate) => candidate !== value);
    onStatusChange(next.length === 0 ? { statuses: [], all: true } : { statuses: next, all: false });
  }

  /** Every filter goes: the list shows everything again. */
  function clearAll() {
    onFiltersChange({ ...EMPTY_TASK_FILTERS, status: filters.status });
    onStatusChange({ statuses: [], all: true });
  }

  /**
   * The active filters, as chips.
   *
   * Every chip is removable and its removal takes its parameter out
   * of the URL: the chip is the filter's own handle.
   */
  const chips: Array<{ id: string; label: string; remove?: () => void }> = [];
  if (!hiddenFilters.includes("q") && filters.q !== "") {
    chips.push({ id: "q", label: `Search: ${filters.q}`, remove: () => setFilter({ q: "" }) });
  }
  if (!hiddenFilters.includes("status") && !status.all) {
    for (const value of status.statuses) {
      chips.push({
        id: `status:${value}`,
        label: statusLabel(value),
        remove: () => removeStatus(value),
      });
    }
  }
  if (!hiddenFilters.includes("project") && filters.project !== "") {
    const name =
      projects.find((entry) => entry.uid === filters.project)?.name ?? filters.project;
    chips.push({ id: "project", label: `Project: ${name}`, remove: () => setFilter({ project: "" }) });
  }
  if (!hiddenFilters.includes("from") && filters.from !== "") {
    chips.push({ id: "from", label: `From: ${filters.from}`, remove: () => setFilter({ from: "" }) });
  }
  if (!hiddenFilters.includes("to") && filters.to !== "") {
    chips.push({ id: "to", label: `To: ${filters.to}`, remove: () => setFilter({ to: "" }) });
  }

  const count = chips.length;
  const label = count > 0 ? `Filters (${count})` : "Filters";

  /**
   * Is there anything for this panel to show?
   *
   * The dashboard hides every filter: the section's window is the
   * filter. The panel was still drawn, so the dashboard showed an
   * empty bordered box that looked broken. A panel with nothing in
   * it is not a panel.
   */
  const showsSearch = !hiddenFilters.includes("q");
  const showsStatus = !hiddenFilters.includes("status");
  const showsProject = !hiddenFilters.includes("project");
  const showsWindow = !hiddenFilters.includes("from") || !hiddenFilters.includes("to");
  const hasAnything =
    showsSearch || showsStatus || showsProject || showsWindow || count > 0 || Boolean(fixedFilters?.project);

  /** The chips of the active filters. */
  const chipRow = (
    <div className="flex flex-wrap items-center gap-2" data-filter-chips="">
      {chips.map((chip) => (
        <FilterChip key={chip.id} label={chip.label} onRemove={chip.remove} />
      ))}
      {/* The filter the caller fixed: it is read only, the caller owns
          it. It is not shown when the project filter is hidden: on a
          project's own page the chip says the name of the page, and
          the page says it better. */}
      {fixedFilters?.project && !hiddenFilters.includes("project") ? (
        <div className="flex items-center gap-1.5 text-body text-ink-muted">
          <span className="text-label font-semibold tracking-wide uppercase">In project</span>
          <span className="rounded-[var(--radius-sm)] bg-panel-muted px-2 py-0.5 text-ink">
            {projects.find((entry) => entry.uid === fixedFilters.project)?.name ?? fixedFilters.project}
          </span>
        </div>
      ) : null}
    </div>
  );

  /** The search field. */
  const search = showsSearch ? (
    <div className={isDesktop ? "min-w-[12rem] flex-1 space-y-1.5" : "min-w-0 flex-1"}>
      <Label htmlFor="task-search" className={isDesktop ? undefined : "sr-only"}>
        Search
      </Label>
      <div className="relative">
        <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
        <Input
          id="task-search"
          ref={searchRef}
          className={`pl-8 ${isDesktop ? "" : "h-11"}`}
          defaultValue={filters.q}
          placeholder="Title or description"
          onChange={(event) => handleSearch(event.target.value)}
        />
      </div>
    </div>
  ) : null;

  /**
   * The phone: one row and a sheet.
   *
   * The sheet is the phone's filter surface: the status list, the
   * project list and the deadline window, with a "Clear all" and a
   * "Done". It is closed by default, so the phone sees one search
   * field and a short row of chips.
   */
  if (!isDesktop) {
    if (!hasAnything) return null;
    return (
      <div
        data-filter-layout="phone"
        className="space-y-3 rounded-[var(--radius)] border border-line bg-panel p-3"
      >
        <div className="flex items-center gap-2">
          {search}
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0"
            onClick={() => setSheetOpen(true)}
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {label}
          </Button>
        </div>
        {chipRow}
        <TaskFilterSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          status={status}
          onStatusChange={onStatusChange}
          filters={filters}
          onFiltersChange={onFiltersChange}
          projects={projects}
          hiddenFilters={hiddenFilters}
          onClearAll={clearAll}
        />
      </div>
    );
  }

  /**
   * The desktop: an organised block.
   *
   * The first row holds the search field, which grows to fill it, and
   * the two controls that say what they hold. The second row holds the
   * "Filters" button - whose popover has the deadline window - and the
   * chips of the active filters.
   */
  const hasWindow = showsWindow;

  const filtersButton = hasWindow ? (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-8 shrink-0"
          data-filter-control="window"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <div className="space-y-3">
          <TaskDeadlineWindow filters={filters} onChange={onFiltersChange} hidden={hiddenFilters} />
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={clearAll}>
            Clear all the filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  ) : null;

  if (!hasAnything) return null;

  return (
    <div
      data-filter-layout="desktop"
      className="space-y-3 rounded-[var(--radius)] border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        {search}
        {showsStatus ? (
          <TaskStatusControl status={status} onChange={onStatusChange} mode="menu" />
        ) : null}
        {showsProject ? (
          <TaskProjectControl
            project={filters.project}
            projects={projects}
            onChange={(project) => setFilter({ project })}
            mode="menu"
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {filtersButton}
        {chipRow}
      </div>
    </div>
  );
}
