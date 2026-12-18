import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useTask } from "@/api/queries";
import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { TaskForm } from "@/components/tasks/TaskForm";
import { PanelSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The edit task page.
 *
 * The same form as the add page, with the task's own values in it.
 * The page is at `/tasks/<uid>/edit`, and the back link points at
 * where the person came from.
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
        <TextSkeleton lines={1} className="h-8 w-48" />
        <PanelSkeleton className="h-64" />
      </div>
    );
  }

  if (taskQuery.isError || !taskQuery.data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Task not found" />
        <BackLink to="/tasks" />
      </div>
    );
  }

  const task = taskQuery.data;

  return (
    <div className="space-y-6">
      <BackLink to={backTo} />

      <PageHeader title="Edit the task" caption={task.title} />

      <TaskForm
        task={task}
        showCancel={false}
        submitLabel="Save"
        onSaved={() => navigate(backTo, { replace: true })}
        onCancel={() => navigate(backTo)}
      />
    </div>
  );
}
