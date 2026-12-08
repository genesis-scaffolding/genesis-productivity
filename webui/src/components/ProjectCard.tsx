import { Link } from "react-router-dom";

import type { ProjectOut } from "@/api/types";
import { Pill } from "@/components/Pill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { dueLabel } from "@/lib/format";
import { splitProjectName } from "@/lib/project";
import { statusLabel, statusTone } from "@/lib/status";
import { cn } from "@/lib/utils";

export interface ProjectCardProps {
  /** The project the card shows. */
  project: ProjectOut;
  /** The edit action. The card shows no edit control without it. */
  onEdit?: (project: ProjectOut) => void;
  /** The delete action. The card shows no delete control without it. */
  onDelete?: (project: ProjectOut) => void;
}

/**
 * One project card.
 *
 * The name is a link to the project's detail page, so the card is
 * middle-clickable and the URL can be copied. The project list groups
 * these cards by status.
 *
 * The card speaks the same language as every other card: the name is
 * the heading, the facts are pills, and the description comes last.
 * A project card that listed its fields the way a form does was a
 * second design language on one page.
 */
export function ProjectCard({ project, onEdit, onDelete }: ProjectCardProps) {
  const due = dueLabel(project.deadline);
  const tone = statusTone(project.status);
  const { prefix, label: name } = splitProjectName(project.name);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-1.5 text-lead font-semibold text-ink">
          {prefix ? (
            <span className="rounded-[var(--radius-sm)] bg-panel-muted px-1 text-label whitespace-nowrap text-ink-muted">
              {prefix}
            </span>
          ) : null}
          <Link to={`/projects/${encodeURIComponent(project.uid)}`} className="hover:underline">
            {name}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* The facts: the status and the deadline, as pills. A fact
            that is not there is not shown: "No deadline" is a fact
            about the absence of a fact. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill>
            <span
              className={cn(
                tone === "brand" && "text-brand",
                tone === "success" && "text-success",
                tone === "danger" && "text-danger",
              )}
            >
              {statusLabel(project.status)}
            </span>
          </Pill>
          {due ? (
            <Pill tone={due.overdue ? "danger" : "muted"}>{due.text}</Pill>
          ) : null}
        </div>

        {project.description ? (
          <p className="line-clamp-3 text-body text-ink-muted">{project.description}</p>
        ) : null}

        {onEdit || onDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            {onEdit ? (
              <Button type="button" variant="outline" size="sm" onClick={() => onEdit(project)}>
                Edit
              </Button>
            ) : null}
            {onDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-danger"
                onClick={() => onDelete(project)}
              >
                Delete
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
