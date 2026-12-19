import { Check } from "lucide-react";

import type { ProjectOut } from "@/api/types";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TaskFilters, TaskPresence, TaskStatusFilter } from "@/lib/filters";
import { TASK_STATUSES, statusLabel } from "@/lib/status";

/**
 * The pieces of the task filter panel.
 *
 * They are here and not in the panel itself because the panel is one
 * of several places that show them: the panel in the popover, the
 * panel in the sheet, and the list of statuses on their own.
 */

/**
 * The status list: the statuses, each with a checkbox.
 *
 * Nothing selected means every status: the list says so and the URL
 * says so too, so the filter never falls back to the page's default
 * behind the user's back.
 */
export function TaskStatusList({
  status,
  onChange,
}: {
  /** The selection. */
  status: TaskStatusFilter;
  /** The selection changes. */
  onChange: (next: TaskStatusFilter) => void;
}) {
  function toggle(value: string) {
    const selected = status.all ? [] : status.statuses;
    const next = selected.includes(value)
      ? selected.filter((candidate) => candidate !== value)
      : [...selected, value];
    onChange(next.length === 0 ? { statuses: [], all: true } : { statuses: next, all: false });
  }

  return (
    <ul className="space-y-0.5" data-filter-status-list="">
      {TASK_STATUSES.map((value) => (
        <li key={value}>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2 hover:bg-panel-muted">
            <Checkbox
              checked={!status.all && status.statuses.includes(value)}
              onCheckedChange={() => toggle(value)}
              aria-label={statusLabel(value)}
            />
            <span className="min-w-0 truncate text-body text-ink">{statusLabel(value)}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/**
 * The project list: the projects, and the rows that answer whether a
 * task is linked to one at all.
 *
 * The selection is one of four kinds: every project, some project,
 * no project at all, or one named project. The first three answer
 * the same question ("is the task linked to a project?"), and the
 * names answer the other one ("which project?").
 */
export function TaskProjectList({
  project,
  hasProject,
  projects,
  showPresence = true,
  onChange,
}: {
  /** The selected project uid. */
  project: string;
  /** Whether the task is linked to a project. */
  hasProject: TaskPresence;
  /** Every project. */
  projects: ProjectOut[];
  /**
   * The rows that ask whether the task is linked to a project.
   *
   * A page that fixes the project does not offer them: the project
   * is not the reader's choice there.
   */
  showPresence?: boolean;
  /** The selection changes. */
  onChange: (next: { project: string; hasProject: TaskPresence }) => void;
}) {
  return (
    <ul className="max-h-48 space-y-0.5 overflow-y-auto" data-filter-project-list="">
      <li>
        <button
          type="button"
          aria-pressed={project === "" && hasProject === "any"}
          className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
          onClick={() => onChange({ project: "", hasProject: "any" })}
        >
          <span className="min-w-0 flex-1 truncate">Every project</span>
          {project === "" && hasProject === "any" ? (
            <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />
          ) : null}
        </button>
      </li>
      {showPresence ? (
        <>
          <li>
            <button
              type="button"
              aria-pressed={project === "" && hasProject === "yes"}
              className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
              onClick={() => onChange({ project: "", hasProject: "yes" })}
            >
              <span className="min-w-0 flex-1 truncate">With project</span>
              {project === "" && hasProject === "yes" ? (
                <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />
              ) : null}
            </button>
          </li>
          <li>
            <button
              type="button"
              aria-pressed={project === "" && hasProject === "no"}
              className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
              onClick={() => onChange({ project: "", hasProject: "no" })}
            >
              <span className="min-w-0 flex-1 truncate">No project</span>
              {project === "" && hasProject === "no" ? (
                <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />
              ) : null}
            </button>
          </li>
        </>
      ) : null}
      {projects.map((entry) => (
        <li key={entry.uid}>
          <button
            type="button"
            aria-pressed={project === entry.uid}
            className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
            onClick={() => onChange({ project: entry.uid, hasProject: "any" })}
          >
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            {project === entry.uid ? <Check aria-hidden="true" className="size-4 shrink-0 text-brand" /> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The recurrence list: every task, the occurrences of a series, or
 * the ordinary tasks that belong to no series.
 */
export function TaskSeriesList({
  hasSeries,
  onChange,
}: {
  /** The selection. */
  hasSeries: TaskPresence;
  /** The selection changes. */
  onChange: (next: TaskPresence) => void;
}) {
  const rows: Array<{ value: TaskPresence; label: string }> = [
    { value: "any", label: "Any" },
    { value: "yes", label: "In a series" },
    { value: "no", label: "Not in a series" },
  ];

  return (
    <ul className="space-y-0.5" data-filter-series-list="">
      {rows.map((row) => (
        <li key={row.value}>
          <button
            type="button"
            aria-pressed={hasSeries === row.value}
            className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
            onClick={() => onChange(row.value)}
          >
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            {hasSeries === row.value ? (
              <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The deadline window: the first day and the last day.
 */
export function TaskDeadlineWindow({
  filters,
  onChange,
  hidden = [],
}: {
  /** The filters. */
  filters: TaskFilters;
  /** The filters change. */
  onChange: (filters: TaskFilters) => void;
  /** The fields the caller fixed; their inputs are hidden. */
  hidden?: Array<keyof TaskFilters>;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {hidden.includes("from") ? null : (
        <div className="space-y-1.5">
          <Label htmlFor="task-from">Deadline from</Label>
          <Input
            id="task-from"
            type="date"
            className="w-full"
            value={filters.from}
            onChange={(event) => onChange({ ...filters, from: event.target.value })}
          />
        </div>
      )}
      {hidden.includes("to") ? null : (
        <div className="space-y-1.5">
          <Label htmlFor="task-to">Deadline to</Label>
          <Input
            id="task-to"
            type="date"
            className="w-full"
            value={filters.to}
            onChange={(event) => onChange({ ...filters, to: event.target.value })}
          />
        </div>
      )}
    </div>
  );
}
