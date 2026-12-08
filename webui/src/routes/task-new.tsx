import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/PageHeader";
import { TaskForm } from "@/components/tasks/TaskForm";

/**
 * The add task page.
 *
 * A page, not a dialog: the form has nine fields, and a dialog that
 * has to scroll is a page wearing a costume. A page has room to group
 * the fields, a back link and a URL.
 *
 * The URL is the artifact: `/tasks/new` is shareable, and the back
 * link points at the list the person came from, with its filters.
 */
export function TaskNew() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const project = searchParams.get("project") ?? "";
  const returnTo = searchParams.get("returnTo");
  const backTo = returnTo && returnTo.startsWith("/") ? returnTo : "/tasks";

  return (
    <div className="space-y-6">
      <PageHeader title="Add a task" caption="What needs doing, and when." />

      <TaskForm
        defaultProjectId={project || null}
        showCancel={false}
        submitLabel="Add task"
        onSaved={(task) => navigate(`/tasks/${encodeURIComponent(task.uid)}`, { replace: true })}
        onCancel={() => navigate(backTo)}
      />

      <p className="text-body text-ink-muted">
        <Link to={backTo} className="text-brand underline underline-offset-2">
          Back to the tasks
        </Link>
      </p>
    </div>
  );
}
