import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useTask } from "@/api/queries";
import { TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The task detail.
 *
 * The detail is a path route, so its URL is the shareable artifact:
 * pasting `/tasks/<uid>` into a fresh tab opens the task. The back
 * link is a link too, and it points at the list the user came from,
 * with that list's filters intact (the `returnTo` parameter).
 */
export function TaskDetail() {
  const { uid } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const taskQuery = useTask(uid);

  const returnTo = searchParams.get("returnTo");
  const backTo = returnTo && returnTo.startsWith("/") ? returnTo : "/tasks";

  if (taskQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (taskQuery.isError || !taskQuery.data) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">Productivity &gt; Tasks</p>
        <h2 className="text-lg font-semibold text-ink">Task not found</h2>
        <Button variant="outline" size="sm" asChild>
          <Link to={backTo}>Back to the tasks</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">Productivity &gt; Tasks</p>
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link to={backTo}>Back</Link>
        </Button>
      </div>
      <TaskDetailPanel task={taskQuery.data} onDeleted={() => navigate(backTo)} />
    </div>
  );
}
