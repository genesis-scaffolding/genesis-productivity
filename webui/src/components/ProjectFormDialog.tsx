import { useState } from "react";

import { ApiError } from "@/api/client";
import { useCreateProject, useUpdateProject } from "@/api/mutations";
import type { ProjectOut, ProjectStatus } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

export interface ProjectFormDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The project to edit. Null creates a project. */
  project?: ProjectOut | null;
  /** The project was saved. */
  onSaved?: (project: ProjectOut) => void;
}

/**
 * The body of the project form.
 *
 * It is a component of its own, mounted only while the dialog is
 * open, so its draft is seeded from the project when it opens and is
 * never the draft of an earlier open.
 */
function ProjectFormBody({
  project,
  onSaved,
  onDone,
}: {
  project: ProjectOut | null;
  onSaved?: (project: ProjectOut) => void;
  onDone: () => void;
}) {
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const toast = useToast();

  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "needs-action");
  const [startDate, setStartDate] = useState(project?.start_date ?? "");
  const [deadline, setDeadline] = useState(project?.deadline ?? "");

  const busy = createProject.isPending || updateProject.isPending;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      toast.push("The name is required.", "danger");
      return;
    }

    try {
      if (project) {
        // The patch convention: an absent key is not patched, an
        // explicit `null` clears the field (ADR-038).
        const saved = await updateProject.mutateAsync({
          uid: project.uid,
          body: {
            name: name.trim(),
            description: description.trim() === "" ? null : description.trim(),
            status,
            start_date: startDate === "" ? null : startDate,
            deadline: deadline === "" ? null : deadline,
          },
        });
        toast.push(`Updated: ${saved.name}`, "success");
        onSaved?.(saved);
      } else {
        const created = await createProject.mutateAsync({
          name: name.trim(),
          description: description.trim() === "" ? null : description.trim(),
          status,
          start_date: startDate === "" ? null : startDate,
          deadline: deadline === "" ? null : deadline,
        });
        toast.push(`Created: ${created.name}`, "success");
        onSaved?.(created);
      }
      onDone();
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The project was not saved.", "danger");
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div className="space-y-1.5">
        <Label htmlFor="project-form-name">Name</Label>
        <Input
          id="project-form-name"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="project-form-description">Description</Label>
        <Textarea
          id="project-form-description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="project-form-status">Status</Label>
          <select
            id="project-form-status"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-line bg-panel px-2 text-body"
            value={status}
            onChange={(event) => setStatus(event.target.value as ProjectStatus)}
          >
            {PROJECT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="project-form-start">Start</Label>
          <Input
            id="project-form-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="project-form-deadline">Deadline</Label>
          <Input
            id="project-form-deadline"
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : project ? "Save" : "Add"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * The create and edit dialog of a project.
 *
 * One form, two callers: the projects page's "New project" button
 * creates one, and a card's edit action edits one.
 */
export function ProjectFormDialog({ open, onOpenChange, project = null, onSaved }: ProjectFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>{project ? "Edit project" : "New project"}</DialogTitle>
          <DialogDescription>
            A project groups the tasks that serve one outcome. The status change cascades to the open tasks.
          </DialogDescription>
        </DialogHeader>

        <ProjectFormBody
          key={project?.uid ?? "new"}
          project={project}
          onSaved={onSaved}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
