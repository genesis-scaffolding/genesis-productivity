import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useTask } from "@/api/queries";
import { PageHeader } from "@/components/PageHeader";
import { TaskForm } from "@/components/tasks/TaskForm";
import { Skeleton } from "@/components/ui/skeleton";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The edit task page.
 *
 * The same form as the add page, with the task's own values in it.
 * The page is at `/tasks/<uid>/edit`, and the back link points at the
 * task it came from.
 */
export function TaskEdit() {
  const { uid } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const taskQuery = useTask(uid);

  const returnTo = searchParams.get("returnTo");
  const backTo = safeInternalPath(returnTo, uid ? `/tasks/${uid}` : "/tasks");

  if (taskQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (taskQuery.isError || !taskQuery.data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Task not found" />
        <Link to="/tasks" className="text-brand underline underline-offset-2">
          Back to the tasks
        </Link>
      </div>
    );
  }

  const task = taskQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Edit the task" caption={task.title} />

      <TaskForm
        task={task}
        showCancel={false}
        submitLabel="Save"
        onSaved={() => navigate(`/tasks/${encodeURIComponent(task.uid)}`, { replace: true })}
        onCancel={() => navigate(backTo)}
      />

      <p className="text-body text-ink-muted">
        <Link to={backTo} className="text-brand underline underline-offset-2">
          Back to the task
        </Link>
      </p>
    </div>
  );
}
