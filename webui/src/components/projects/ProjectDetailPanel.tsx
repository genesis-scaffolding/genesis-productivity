import type { ReactNode } from "react";

import type { ProjectSummaryOut } from "@/api/types";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EntityDetail } from "@/components/detail/EntityDetail";
import type { DetailProperty } from "@/components/detail/DetailProperties";
import type { DetailSection } from "@/components/detail/DetailSection";
import { Markdown } from "@/components/Markdown";
import { StatusBadge } from "@/components/StatusBadge";
import { AddTaskButton } from "@/components/tasks/AddTaskButton";
import { dueLabel, formatDayLabel } from "@/lib/format";
import { projectPills, splitProjectName } from "@/lib/project";
import { statusLabel, statusTone } from "@/lib/status";

export interface ProjectDetailPanelProps {
  /** The project and its counts. */
  project: ProjectSummaryOut;
  /** Where the way back goes: the list the reader came from. */
  backTo: string;
  /**
   * The task table of the project.
   *
   * The route owns the table's URL state (its filters, its sort and
   * its page), so it builds the table and hands it over.
   */
  tasks: ReactNode;
}

/**
 * The body of the project detail.
 *
 * The panel owns the project's own meaning: its facts and the task
 * table it carries. The route owns the URL, including the state of
 * the table.
 */
export function ProjectDetailPanel({ project, backTo, tasks }: ProjectDetailPanelProps) {
  const progressPercent = Math.round(project.progress * 100);
  const { label: name } = splitProjectName(project.name);
  const pills = projectPills(project);
  const due = dueLabel(project.deadline);

  const properties: DetailProperty[] = [
    {
      id: "status",
      label: "Status",
      value: <StatusBadge tone={statusTone(project.status)}>{statusLabel(project.status)}</StatusBadge>,
    },
    {
      id: "tags",
      label: "Tags",
      value:
        pills.length === 0 ? null : (
          <span className="flex flex-wrap gap-1">
            {pills.map((pill) => (
              <span
                key={pill}
                className="rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-label text-ink-muted"
              >
                {pill}
              </span>
            ))}
          </span>
        ),
    },
    {
      id: "start",
      label: "Start",
      value: project.start_date ? formatDayLabel(project.start_date) : null,
    },
    {
      id: "deadline",
      label: "Deadline",
      value: project.deadline ? (
        <span className={due?.overdue ? "text-danger" : undefined}>
          {formatDayLabel(project.deadline)}
        </span>
      ) : null,
    },
    { id: "progress", label: "Progress", value: `${progressPercent}%` },
    { id: "total", label: "Total tasks", value: String(project.total_tasks) },
    { id: "open", label: "Open tasks", value: String(project.open_tasks) },
    { id: "completed", label: "Completed", value: String(project.completed_tasks) },
    { id: "canceled", label: "Canceled", value: String(project.canceled_tasks) },
  ];

  const sections: DetailSection[] = [
    {
      id: "tasks",
      title: "Tasks",
      // The add task button sits with the task table, the way a
      // section carries its own action. The page's header does not
      // carry a second one: the page has one add task affordance of
      // its own, and it is the one that knows the project.
      //
      // It stays on the phone. It carries the project, and that is
      // the whole point of it: the capture button in the bottom bar
      // does not know the project.
      action: (
        <AddTaskButton
          defaultProjectId={project.uid}
          variant="outline"
          size="sm"
          alwaysVisible
        />
      ),
      content: tasks,
    },
    {
      id: "activity",
      title: "Activity",
      // The activity log (ADR-048): the project's own record of
      // progress, newest first, with an append box.
      content: <ActivityTimeline projectId={project.uid} />,
    },
  ];

  return (
    <EntityDetail
      title={
        <span className="flex flex-wrap items-baseline gap-2">
          {pills.map((pill) => (
            <span
              key={pill}
              className="rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-label align-middle text-ink-muted"
            >
              {pill}
            </span>
          ))}
          {name}
        </span>
      }
      backTo={backTo}
      breadcrumbs={
        <Breadcrumbs
          items={[
            { label: "Productivity" },
            { label: "Projects", to: "/projects" },
            { label: project.name },
          ]}
        />
      }
      properties={properties}
      description={project.description ? <Markdown content={project.description} /> : null}
      sections={sections}
    />
  );
}
