import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useTask } from "@/api/queries";
import { EntityDetailNotFound, EntityDetailSkeleton } from "@/components/detail/EntityDetailStates";
import { TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The task detail.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/tasks/<uid>` into a fresh tab opens the task. The back
 * link is a link too, and it points at the list the user came from,
 * with that list's filters intact (the `returnTo` parameter).
 *
 * The route owns the URL and the fetching. The panel owns the task's
 * own meaning, and the shared frame owns the layout.
 */
export function TaskDetail() {
  const { uid } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const taskQuery = useTask(uid);

  const backTo = safeInternalPath(searchParams.get("returnTo"), "/tasks");

  if (taskQuery.isPending) {
    return <EntityDetailSkeleton />;
  }

  if (taskQuery.isError || !taskQuery.data) {
    return <EntityDetailNotFound title="Task not found" backTo={backTo} />;
  }

  return (
    <TaskDetailPanel task={taskQuery.data} backTo={backTo} onDeleted={() => navigate(backTo)} />
  );
}
