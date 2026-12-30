import { ApiError } from "@/api/client";
import { isQueuedWrite, useUpdateTask } from "@/api/mutations";
import type { ActiveSession } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/providers/toast-provider";

export interface CompleteTaskDialogProps {
  /** The session that was stopped. Null means the prompt is closed. */
  session: ActiveSession | null;
  /** The prompt was opened or closed. */
  onOpenChange: (open: boolean) => void;
}

/**
 * The "mark the task complete?" prompt.
 *
 * It is asked once, after a session that was aligned to a task has
 * been stopped. The prompt does not live in the card of the session:
 * stopping the session unmounts the card, and a prompt the card owned
 * would disappear with it, before the user could answer.
 *
 * The prompt owns the completion itself, so the busy state and the
 * toast live with it.
 */
export function CompleteTaskDialog({ session, onOpenChange }: CompleteTaskDialogProps) {
  const updateTask = useUpdateTask();
  const toast = useToast();

  const taskTitle = session?.task_title ?? "the task";

  return (
    <ConfirmDialog
      open={session !== null}
      title={`Mark "${taskTitle}" as completed?`}
      description="The focus session on the task has ended. Marking it completes the task."
      confirmLabel="Yes, complete"
      cancelLabel="Not yet"
      destructive={false}
      busy={updateTask.isPending}
      onConfirm={() => {
        if (!session?.task_id) return;
        updateTask.mutate(
          { uid: session.task_id, body: { status: "completed" } },
          {
            onSuccess: (result) => {
              // A queued patch is not completed yet: the row
              // reads completed optimistically, and the replay
              // lands it. The dialog closes either way; the
              // toast says which.
              if (isQueuedWrite(result)) {
                toast.push(`Queued: completing ${taskTitle} will sync when you are back online.`, "info");
              } else {
                toast.push(`Completed: ${taskTitle}`, "success");
              }
              onOpenChange(false);
            },
            onError: (error) => {
              toast.push(
                error instanceof ApiError ? error.message : "The task was not completed.",
                "danger",
              );
            },
          },
        );
      }}
      onOpenChange={(open) => {
        if (!open) onOpenChange(false);
      }}
    />
  );
}
