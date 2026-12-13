import { useNavigate, useSearchParams } from "react-router-dom";

import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { TaskForm } from "@/components/tasks/TaskForm";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The add task page.
 *
 * A page, not a dialog: the form has nine fields, and a dialog that
 * has to scroll is a page wearing a costume. A page has room to group
 * the fields, a back link and a URL.
 *
 * The URL is the artifact: `/tasks/new` is shareable, and the back
 * link points at the list the person came from, with its filters.
 *
 * The page stays the deep link: it is what a bookmark points at, it
 * is what the phone opens, and it is what the desktop's side panel
 * links to with the same parameters. On the desktop the button opens
 * a panel over the page the reader was on (ADR-042); the page
 * itself is unchanged.
 */
export function TaskNew() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const project = searchParams.get("project") ?? "";
  const returnTo = searchParams.get("returnTo");
  const backTo = safeInternalPath(returnTo, "/tasks");

  return (
    <div className="space-y-6">
      <BackLink to={backTo} />

      <PageHeader title="Add a task" caption="What needs doing, and when." />

      <TaskForm
        defaultProjectId={project || null}
        showCancel={false}
        submitLabel="Add task"
        onSaved={(task) =>
          // Back where the person came from, so the list they were
          // looking at is the list they get. A form opened from
          // outside the app has nowhere to go back to, so it opens
          // the task it made.
          navigate(returnTo ? backTo : `/tasks/${encodeURIComponent(task.uid)}`, { replace: true })
        }
        onCancel={() => navigate(backTo)}
      />
    </div>
  );
}
