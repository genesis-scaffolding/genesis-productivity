import { useProjects } from "@/api/queries";
import type { ProjectOut } from "@/api/types";
import { FilterChip } from "@/components/filters/FilterChip";
import {
  TaskDeadlineWindow,
  TaskProjectList,
  TaskSeriesList,
  TaskStatusList,
} from "@/components/tasks/task-filter-controls";
import {
  EMPTY_TASK_FILTERS,
  type TaskFilters,
  type TaskStatusFilter,
} from "@/lib/filters";
import { statusLabel } from "@/lib/status";

/**
 * One chip of an active condition.
 */
export interface ConditionChip {
  /** The chip's identity. */
  id: string;
  /** What the chip says. */
  label: string;
  /** The chip is tapped. Absent means the chip is read only. */
  remove?: () => void;
}

export interface TaskFilterPanelProps {
  /** The filters. */
  filters: TaskFilters;
  /** The filters change. */
  onFiltersChange: (filters: TaskFilters) => void;
  /** The status filter. */
  status: TaskStatusFilter;
  /** The status filter changes. */
  onStatusChange: (status: TaskStatusFilter) => void;
  /** The filters the caller fixed; their controls are hidden. */
  hiddenFilters?: Array<keyof TaskFilters>;
}

/**
 * The filters of the task list.
 *
 * The panel is one place for every filter: the status list, the
 * project list, the recurrence list and the deadline window. The
 * desktop reads it in a popover and the phone in a sheet, and it is
 * the same content in both.
 */
export function TaskFilterPanel({
  filters,
  onFiltersChange,
  status,
  onStatusChange,
  hiddenFilters = [],
}: TaskFilterPanelProps) {
  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.items ?? [];

  const showsStatus = !hiddenFilters.includes("status");
  const showsProject = !hiddenFilters.includes("project");
  const showsSeries = !hiddenFilters.includes("hasSeries");
  const showsWindow = !hiddenFilters.includes("from") || !hiddenFilters.includes("to");

  return (
    <div className="space-y-4">
      {showsStatus ? (
        <section className="space-y-1.5">
          <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Status</h3>
          <TaskStatusList status={status} onChange={onStatusChange} />
        </section>
      ) : null}

      {showsProject ? (
        <section className="space-y-1.5">
          <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Project</h3>
          <TaskProjectList
            project={filters.project}
            hasProject={filters.hasProject}
            projects={projects}
            showPresence={!hiddenFilters.includes("hasProject")}
            onChange={(next) =>
              onFiltersChange({
                ...filters,
                project: next.project,
                hasProject: next.hasProject,
              })
            }
          />
        </section>
      ) : null}

      {showsSeries ? (
        <section className="space-y-1.5">
          <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Recurrence
          </h3>
          <TaskSeriesList
            hasSeries={filters.hasSeries}
            onChange={(hasSeries) => onFiltersChange({ ...filters, hasSeries })}
          />
        </section>
      ) : null}

      {showsWindow ? (
        <section className="space-y-1.5">
          <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">
            Deadline
          </h3>
          <TaskDeadlineWindow filters={filters} onChange={onFiltersChange} hidden={hiddenFilters} />
        </section>
      ) : null}
    </div>
  );
}

export interface TaskConditionsProps {
  /** The chips of the active conditions. */
  chips: Array<ConditionChip>;
}

/**
 * The conditions of the task list.
 *
 * They are the reader's evidence that the list is filtered: the
 * search, the statuses, the project and the deadline window, each one
 * removable.
 */
export function TaskConditions({ chips }: TaskConditionsProps) {
  return (
    <div className="flex items-center gap-2" data-conditions-row="">
      {chips.map((chip) => (
        <FilterChip key={chip.id} label={chip.label} onRemove={chip.remove} />
      ))}
    </div>
  );
}

/**
 * The chips of the active filters.
 *
 * The search is a condition too, and the toolbar carries it: it is
 * not a filter, so it is not counted as one.
 */
export function buildTaskConditions(options: {
  filters: TaskFilters;
  status: TaskStatusFilter;
  projects: ProjectOut[];
  hiddenFilters: Array<keyof TaskFilters>;
  fixedFilters?: TaskFilters;
  onFiltersChange: (filters: TaskFilters) => void;
  onStatusChange: (status: TaskStatusFilter) => void;
}): { chips: ConditionChip[]; filterCount: number } {
  const {
    filters,
    status,
    projects,
    hiddenFilters,
    fixedFilters,
    onFiltersChange,
    onStatusChange,
  } = options;

  const filterChips: ConditionChip[] = [];
  if (!hiddenFilters.includes("status") && !status.all) {
    for (const value of status.statuses) {
      filterChips.push({
        id: `status:${value}`,
        label: statusLabel(value),
        remove: () => {
          const selected = status.all ? [] : status.statuses;
          const next = selected.filter((candidate) => candidate !== value);
          onStatusChange(next.length === 0 ? { statuses: [], all: true } : { statuses: next, all: false });
        },
      });
    }
  }
  if (!hiddenFilters.includes("project") && filters.project !== "") {
    const name =
      projects.find((entry) => entry.uid === filters.project)?.name ?? filters.project;
    filterChips.push({
      id: "project",
      label: `Project: ${name}`,
      remove: () => onFiltersChange({ ...filters, project: "" }),
    });
  }
  if (!hiddenFilters.includes("hasProject") && filters.hasProject !== "any") {
    filterChips.push({
      id: "hasProject",
      label: filters.hasProject === "no" ? "No project" : "With project",
      remove: () => onFiltersChange({ ...filters, hasProject: "any" }),
    });
  }
  if (!hiddenFilters.includes("hasSeries") && filters.hasSeries !== "any") {
    filterChips.push({
      id: "hasSeries",
      label: filters.hasSeries === "yes" ? "In a series" : "Not in a series",
      remove: () => onFiltersChange({ ...filters, hasSeries: "any" }),
    });
  }
  if (!hiddenFilters.includes("from") && filters.from !== "") {
    filterChips.push({
      id: "from",
      label: `From: ${filters.from}`,
      remove: () => onFiltersChange({ ...filters, from: "" }),
    });
  }
  if (!hiddenFilters.includes("to") && filters.to !== "") {
    filterChips.push({
      id: "to",
      label: `To: ${filters.to}`,
      remove: () => onFiltersChange({ ...filters, to: "" }),
    });
  }

  // The filter the caller fixed: it is read only, the caller owns it.
  // It is not shown when the project filter is hidden: on a project's
  // own page the chip says the name of the page, and the page says it
  // better.
  if (fixedFilters?.project && !hiddenFilters.includes("project")) {
    const name =
      projects.find((entry) => entry.uid === fixedFilters.project)?.name ?? fixedFilters.project;
    filterChips.push({ id: "fixed:project", label: `In project: ${name}` });
  }

  return { chips: filterChips, filterCount: filterChips.length };
}

/**
 * Every filter goes: the list shows everything again.
 */
export function clearTaskFilters(
  filters: TaskFilters,
  onFiltersChange: (filters: TaskFilters) => void,
  onStatusChange: (status: TaskStatusFilter) => void,
) {
  onFiltersChange({ ...EMPTY_TASK_FILTERS, status: filters.status });
  onStatusChange({ statuses: [], all: true });
}
