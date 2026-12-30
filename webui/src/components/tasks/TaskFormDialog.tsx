import { useProjects } from "@/api/queries";
import type { ProjectOut, TaskOut } from "@/api/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TaskForm } from "./TaskForm";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import { cn } from "@/lib/utils";

export interface TaskFormDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The task to edit. Null creates a task. */
  task?: TaskOut | null;
  /** Every project, for the project field. The table passes them; a
      standalone caller lets the component read them. */
  projects?: ProjectOut[];
  /** The project a new task is attached to. */
  defaultProjectId?: string | null;
  /** The task was saved. */
  onSaved?: (task: TaskOut) => void;
}

/**
 * The task form in a dialog.
 *
 * The form is a **page** now: `/tasks/new` adds a task and
 * `/tasks/<uid>/edit` changes one. A dialog is left for the one
 * place where a page would break the flow: the onboarding wizard,
 * which is a modal step and must not lose its place.
 *
 * The desktop's add task panel holds the same form, so the form has
 * four surfaces now: the add page, the edit page, this dialog and
 * the panel (ADR-042).
 *
 * An occurrence of a recurrence series owns its schedule: the series
 * fields are disabled for an occurrence, and the series edit is the
 * only way to change them (ADR-033).
 */
export function TaskFormDialog({
  open,
  onOpenChange,
  task = null,
  projects,
  defaultProjectId = null,
  onSaved,
}: TaskFormDialogProps) {
  // The project fetch waits for the dialog to open: mounted
  // unopened, this must not ask for the projects on every visit.
  // A caller that passes `projects` still sees its own list; the
  // fetch is then a cache hit on the shared key.
  const projectsQuery = useProjects({ enabled: open });
  const allProjects = projects ?? projectsQuery.data?.items ?? [];
  const isRecurrent = Boolean(task?.recurrence);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "sm:max-w-2xl")}>
        <DialogHeader>
          <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
          <DialogDescription>
            {isRecurrent
              ? "The schedule of an occurrence belongs to its series. Edit the series to change it."
              : "The deadline is a calendar day; it is stored at the end of that day."}
          </DialogDescription>
        </DialogHeader>

        <TaskForm
          key={task?.uid ?? "new"}
          task={task}
          projects={allProjects}
          defaultProjectId={defaultProjectId}
          onSaved={(saved) => {
            onSaved?.(saved);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
