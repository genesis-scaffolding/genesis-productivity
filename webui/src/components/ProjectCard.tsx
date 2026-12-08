import { Link } from "react-router-dom";

import type { ProjectOut } from "@/api/types";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import { statusLabel, statusTone } from "@/lib/status";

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
 */
export function ProjectCard({ project, onEdit, onDelete }: ProjectCardProps) {
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-lead font-semibold text-ink">
          <Link to={`/projects/${encodeURIComponent(project.uid)}`} className="hover:underline">
            {project.name}
          </Link>
        </CardTitle>
        <StatusBadge tone={statusTone(project.status)}>{statusLabel(project.status)}</StatusBadge>
      </CardHeader>
      <CardContent className="space-y-3">
        {project.description ? (
          <p className="line-clamp-3 text-body text-ink-muted">{project.description}</p>
        ) : (
          <p className="text-body text-ink-muted italic">No description.</p>
        )}
        <p className="text-label text-ink-muted">
          {project.deadline ? `Deadline: ${formatDate(project.deadline)}` : "No deadline"}
        </p>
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
