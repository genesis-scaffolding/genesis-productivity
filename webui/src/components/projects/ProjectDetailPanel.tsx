import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { Link } from "react-router-dom";

import type { ProjectSummaryOut } from "@/api/types";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EntityDetail } from "@/components/detail/EntityDetail";
import type { DetailProperty } from "@/components/detail/DetailProperties";
import type { DetailSection } from "@/components/detail/DetailSection";
import { Markdown } from "@/components/Markdown";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { dueLabel, formatDayLabel } from "@/lib/format";
import { splitProjectName } from "@/lib/project";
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
  const { prefix, label: name } = splitProjectName(project.name);
  const due = dueLabel(project.deadline);

  const properties: DetailProperty[] = [
    {
      id: "status",
      label: "Status",
      value: <StatusBadge tone={statusTone(project.status)}>{statusLabel(project.status)}</StatusBadge>,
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
      content: tasks,
    },
  ];

  return (
    <EntityDetail
      title={
        <span className="flex flex-wrap items-baseline gap-2">
          {prefix ? (
            <span className="rounded-[var(--radius-sm)] bg-panel-muted px-1.5 py-0.5 text-label align-middle text-ink-muted">
              {prefix}
            </span>
          ) : null}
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
      actions={
        // On the phone the capture button in the bottom bar does the
        // adding, so the page does not carry a second one.
        <Button type="button" className="hidden sm:inline-flex" asChild>
          <Link
            to={`/tasks/new?project=${encodeURIComponent(project.uid)}&returnTo=${encodeURIComponent(
              `/projects/${project.uid}`,
            )}`}
          >
            <Plus aria-hidden="true" className="size-4" />
            Add task
          </Link>
        </Button>
      }
      properties={properties}
      description={project.description ? <Markdown content={project.description} /> : null}
      sections={sections}
    />
  );
}
