import type { ReactNode } from "react";
import { Check, X } from "lucide-react";

import type { ProjectOut } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { statusSelectionLabel, type TaskFilters, type TaskStatusFilter } from "@/lib/filters";
import { TASK_STATUSES, statusLabel } from "@/lib/status";

/**
 * The pieces of the task filter header.
 *
 * They are here and not in `TaskFilters.tsx` because the phone's
 * sheet and the desktop's header show the same controls: the status
 * list, the project list and the deadline window. The two layouts
 * differ in where the controls live, not in what they are.
 */

/** The width a filter control may take. A control never widens the content. */
const CONTROL_WIDTH_CLASS = "max-w-[12rem]";

/**
 * The chip of an active filter.
 *
 * The chip says what is applied and removes it when it is tapped. A
 * chip without a removal is a filter the caller fixed: it is read
 * only, because the caller owns it.
 */
export function FilterChip({
  label,
  onRemove,
}: {
  /** What the chip says. */
  label: string;
  /** The chip is tapped. Absent means the chip is read only. */
  onRemove?: () => void;
}) {
  return (
    <span
      data-filter-chip=""
      className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-panel-muted py-1 pr-1 pl-2.5 text-label text-ink"
    >
      <span className="min-w-0 truncate">{label}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove the filter ${label}`}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-panel hover:text-ink"
          onClick={onRemove}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </span>
  );
}

/**
 * The badge a control's trigger carries.
 *
 * It says what the control holds, so an active filter is visible
 * without reading the list. It truncates: a long project name never
 * widens the trigger.
 */
function TriggerBadge({ children }: { children: ReactNode }) {
  return (
    <span className="min-w-0 truncate rounded-full bg-panel-muted px-2 py-0.5 text-label text-ink">
      {children}
    </span>
  );
}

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
 * The project list: the projects, and the "every project" row.
 */
export function TaskProjectList({
  project,
  projects,
  onChange,
}: {
  /** The selected project uid. */
  project: string;
  /** Every project. */
  projects: ProjectOut[];
  /** The selection changes. */
  onChange: (project: string) => void;
}) {
  return (
    <ul className="max-h-48 space-y-0.5 overflow-y-auto" data-filter-project-list="">
      <li>
        <button
          type="button"
          aria-pressed={project === ""}
          className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
          onClick={() => onChange("")}
        >
          <span className="min-w-0 flex-1 truncate">Every project</span>
          {project === "" ? <Check aria-hidden="true" className="size-4 shrink-0 text-brand" /> : null}
        </button>
      </li>
      {projects.map((entry) => (
        <li key={entry.uid}>
          <button
            type="button"
            aria-pressed={project === entry.uid}
            className="flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-body text-ink hover:bg-panel-muted"
            onClick={() => onChange(entry.uid)}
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
 * The status control.
 *
 * In the `menu` mode it is a button that opens a popover and says
 * what it holds; in the `list` mode it is the list itself, for the
 * phone's sheet, where a popover inside a sheet would fight the
 * sheet's focus trap.
 */
export function TaskStatusControl({
  status,
  onChange,
  mode,
}: {
  /** The selection. */
  status: TaskStatusFilter;
  /** The selection changes. */
  onChange: (next: TaskStatusFilter) => void;
  /** Where the control is shown. */
  mode: "menu" | "list";
}) {
  if (mode === "list") {
    return (
      <section className="space-y-1.5">
        <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Status</h3>
        <TaskStatusList status={status} onChange={onChange} />
      </section>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-filter-control="status"
          className={`h-8 ${CONTROL_WIDTH_CLASS} justify-between gap-2`}
        >
          <span className="shrink-0 text-ink-muted">Status</span>
          <TriggerBadge>{statusSelectionLabel(status)}</TriggerBadge>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64" align="start">
        <TaskStatusList status={status} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The project control.
 *
 * The control is width-bounded: it can never widen the content, so a
 * long project name never makes the page scroll sideways.
 */
export function TaskProjectControl({
  project,
  projects,
  onChange,
  mode,
}: {
  /** The selected project uid. */
  project: string;
  /** Every project. */
  projects: ProjectOut[];
  /** The selection changes. */
  onChange: (project: string) => void;
  /** Where the control is shown. */
  mode: "menu" | "list";
}) {
  const name =
    projects.find((entry) => entry.uid === project)?.name ?? (project === "" ? "Every project" : project);

  if (mode === "list") {
    return (
      <section className="space-y-1.5">
        <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Project</h3>
        <TaskProjectList project={project} projects={projects} onChange={onChange} />
      </section>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-filter-control="project"
          className={`h-8 ${CONTROL_WIDTH_CLASS} justify-between gap-2`}
        >
          <span className="shrink-0 text-ink-muted">Project</span>
          <TriggerBadge>{name}</TriggerBadge>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64" align="start">
        <TaskProjectList project={project} projects={projects} onChange={onChange} />
      </PopoverContent>
    </Popover>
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
