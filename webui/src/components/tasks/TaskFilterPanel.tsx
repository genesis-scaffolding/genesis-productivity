import { useMemo } from "react";

import { useProjects, useTaskTags } from "@/api/queries";
import type { ProjectOut } from "@/api/types";
import { ConditionRow, type ConditionChip } from "@/components/filters/FilterChip";
import { TagsInput } from "@/components/TagsInput";
import {
  TaskDeadlineWindow,
  TaskProjectList,
  TaskSeriesList,
  TaskStatusList,
} from "@/components/tasks/task-filter-controls";
import {
  EMPTY_TASK_FILTERS,
  type TaskFilters,
  type StatusFilter,
} from "@/lib/filters";
import { statusLabel } from "@/lib/status";

export type { ConditionChip };

export interface TaskFilterPanelProps {
  /** The filters. */
  filters: TaskFilters;
  /** The filters change. */
  onFiltersChange: (filters: TaskFilters) => void;
  /** The status filter. */
  status: StatusFilter;
  /** The status filter changes. */
  onStatusChange: (status: StatusFilter) => void;
  /** The filters the caller fixed; their controls are hidden. */
  hiddenFilters?: Array<keyof TaskFilters>;
}

/**
 * The filters of the task list.
 *
 * The panel is one place for every filter: the status list, the tag
 * list, the project list, the recurrence list and the deadline
 * window. The desktop reads it in a popover and the phone in a
 * sheet, and it is the same content in both.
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

  // The vocabulary of the tags (ADR-050). It is the whole user's,
  // so it does not shrink when the list narrows. The panel is
  // mounted when the reader opens it, so the vocabulary is fetched
  // on demand and not on every page load.
  const tagsQuery = useTaskTags();
  const vocabulary = useMemo(
    () => (tagsQuery.data?.items ?? []).map((entry) => entry.tag),
    [tagsQuery.data],
  );

  const showsStatus = !hiddenFilters.includes("status");
  const showsTags = !hiddenFilters.includes("tags");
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

      {showsTags ? (
        <section className="space-y-1.5">
          <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">Tags</h3>
          <TagsInput
            id="task-filter-tags"
            tags={filters.tags}
            onChange={(tags) => onFiltersChange({ ...filters, tags })}
            suggestions={vocabulary}
            // The filter is select-only: a tag nobody wrote filters
            // nothing, so the vocabulary is the contract.
            allowFreeform={false}
            placeholder="Filter by tag…"
            ariaLabel="Filter by tag"
          />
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
  return <ConditionRow chips={chips} />;
}

/**
 * The chips of the active filters.
 *
 * The search is a condition too, and the toolbar carries it: it is
 * not a filter, so it is not counted as one.
 */
export function buildTaskConditions(options: {
  filters: TaskFilters;
  status: StatusFilter;
  projects: ProjectOut[];
  hiddenFilters: Array<keyof TaskFilters>;
  fixedFilters?: TaskFilters;
  onFiltersChange: (filters: TaskFilters) => void;
  onStatusChange: (status: StatusFilter) => void;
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
  if (!hiddenFilters.includes("tags")) {
    for (const tag of filters.tags) {
      filterChips.push({
        id: `tag:${tag}`,
        label: `Tag: ${tag}`,
        remove: () => onFiltersChange({ ...filters, tags: filters.tags.filter((entry) => entry !== tag) }),
      });
    }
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
  onStatusChange: (status: StatusFilter) => void,
) {
  onFiltersChange({ ...EMPTY_TASK_FILTERS, status: filters.status });
  onStatusChange({ statuses: [], all: true });
}
