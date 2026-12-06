import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";

import { useProjects } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EMPTY_TASK_FILTERS,
  type TaskFilters,
  type TaskStatusFilter,
} from "@/lib/filters";
import { TASK_STATUSES, statusLabel } from "@/lib/status";

export interface TaskFiltersProps {
  /** The user's filters. The caller reads them from the URL. */
  filters: TaskFilters;
  /** The filter change. The caller writes it back to the URL. */
  onFiltersChange: (filters: TaskFilters) => void;
  /** The status filter. */
  status: TaskStatusFilter;
  /** The status filter change. */
  onStatusChange: (status: TaskStatusFilter) => void;
  /** The filters the caller fixed; their controls are hidden. */
  hiddenFilters?: Array<keyof TaskFilters>;
  /** The filters the caller fixed; they are shown as a read-only chip. */
  fixedFilters?: TaskFilters;
}

/**
 * The task filter controls.
 *
 * The filter state is the caller's: it lives in the URL, so a filtered
 * list is shareable and the back button restores it. The controls only
 * report a change.
 */
export function TaskFilters({
  filters,
  onFiltersChange,
  status,
  onStatusChange,
  hiddenFilters = [],
  fixedFilters,
}: TaskFiltersProps) {
  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.items ?? [];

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

  function toggleStatus(value: string) {
    if (status.all) {
      onStatusChange({ statuses: [value], all: false });
      return;
    }
    const statuses = status.statuses.includes(value)
      ? status.statuses.filter((candidate) => candidate !== value)
      : [...status.statuses, value];
    onStatusChange({ statuses, all: false });
  }

  const hasSearch = filters.q !== "";
  const hasWindow = filters.from !== "" || filters.to !== "";

  return (
    <div className="space-y-3">
      {/* The status filter: the pills of the Streamlit table. */}
      {!hiddenFilters.includes("status") ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Status</span>
          <Button
            type="button"
            size="sm"
            variant={status.all ? "default" : "outline"}
            onClick={() => onStatusChange({ statuses: [], all: true })}
          >
            All
          </Button>
          {TASK_STATUSES.map((value) => {
            const active = !status.all && status.statuses.includes(value);
            return (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                onClick={() => toggleStatus(value)}
              >
                {statusLabel(value)}
              </Button>
            );
          })}
        </div>
      ) : null}

      {/* The read-only chip of a filter the caller fixed. */}
      {fixedFilters?.project ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          <span className="text-xs font-semibold tracking-wide uppercase">In project</span>
          <span className="rounded-[var(--radius-sm)] bg-panel-muted px-2 py-0.5 text-ink">
            {projects.find((project) => project.uid === fixedFilters.project)?.name ?? fixedFilters.project}
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        {!hiddenFilters.includes("q") ? (
          <div className="min-w-[14rem] flex-1 space-y-1.5">
            <Label htmlFor="task-search">Search</Label>
            <div className="relative">
              <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
              <Input
                id="task-search"
                ref={searchRef}
                className="pl-8"
                defaultValue={filters.q}
                placeholder="Title or description"
                onChange={(event) => handleSearch(event.target.value)}
              />
            </div>
          </div>
        ) : null}

        {!hiddenFilters.includes("project") ? (
          <div className="space-y-1.5">
            <Label htmlFor="task-project">Project</Label>
            <select
              id="task-project"
              className="h-8 rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-sm"
              value={filters.project}
              onChange={(event) => onFiltersChange({ ...filters, project: event.target.value })}
            >
              <option value="">Every project</option>
              {projects.map((project) => (
                <option key={project.uid} value={project.uid}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {!hiddenFilters.includes("from") ? (
          <div className="space-y-1.5">
            <Label htmlFor="task-from">Deadline from</Label>
            <Input
              id="task-from"
              type="date"
              className="w-40"
              value={filters.from}
              onChange={(event) => onFiltersChange({ ...filters, from: event.target.value })}
            />
          </div>
        ) : null}

        {!hiddenFilters.includes("to") ? (
          <div className="space-y-1.5">
            <Label htmlFor="task-to">Deadline to</Label>
            <Input
              id="task-to"
              type="date"
              className="w-40"
              value={filters.to}
              onChange={(event) => onFiltersChange({ ...filters, to: event.target.value })}
            />
          </div>
        ) : null}

        {hasSearch || hasWindow ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onFiltersChange({ ...EMPTY_TASK_FILTERS, status: filters.status })}
          >
            <X aria-hidden="true" className="size-4" />
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  );
}
