import { useNavigate, useSearchParams } from "react-router-dom";

import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { TaskForm } from "@/components/tasks/TaskForm";
import { isDayInput, isLocalInput } from "@/lib/datetime";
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
 *
 * The URL carries the defaults the new task starts with: the
 * project, the assigned day and the scheduled moment. They are
 * defaults and not a lock: the form shows them in its own fields,
 * and the reader changes them.
 */
export function TaskNew() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const project = searchParams.get("project") ?? "";
  // The URL is user input: a hand edited day or a hand edited moment
  // is ignored, and the field stays empty. The page still works.
  const rawAssigned = searchParams.get("assigned");
  const rawScheduled = searchParams.get("scheduled");
  const assignedDate = rawAssigned && isDayInput(rawAssigned) ? rawAssigned.trim() : null;
  const scheduledStart = rawScheduled && isLocalInput(rawScheduled) ? rawScheduled.trim() : null;
  const returnTo = searchParams.get("returnTo");
  const backTo = safeInternalPath(returnTo, "/tasks");

  return (
    <div className="space-y-6">
      <BackLink to={backTo} />

      <PageHeader title="Add a task" caption="What needs doing, and when." />

      <TaskForm
        defaultProjectId={project || null}
        defaultAssignedDate={assignedDate}
        defaultScheduledStart={scheduledStart}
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
