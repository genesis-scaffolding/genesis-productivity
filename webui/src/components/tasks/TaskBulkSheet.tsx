import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CalendarDays,
  FolderX,
  ListChecks,
  Tag,
  Trash2,
} from "lucide-react";

import type { ProjectOut, TaskStatus } from "@/api/types";
import { BulkActionList, BulkChoiceList, type BulkActionEntry } from "@/components/bulk/BulkActionList";
import { BulkSurface } from "@/components/bulk/BulkSurface";
import { Button } from "@/components/ui/button";
import { TASK_STATUSES, statusLabel } from "@/lib/status";
import { TaskBulkDates } from "./TaskBulkDates";
import {
  bulkDateDraftsHaveError,
  bulkDateFields,
  emptyBulkDateDrafts,
  type BulkDateDrafts,
  type TaskBulkActionId,
  type TaskBulkChoice,
} from "./task-bulk";

export interface TaskBulkSheetProps {
  /** The surface is open. */
  open: boolean;
  /** The surface was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The number of the selected tasks. */
  count: number;
  /** The number of the selected tasks that are not on the current page. */
  offPage: number;
  /** Every project, for the project action. */
  projects: ProjectOut[];
  /** The actions the surface offers. Absent means every action. */
  actions?: TaskBulkActionId[];
  /**
   * The user chose an action.
   *
   * The promise settles when the action is done: it answers `true`
   * when the change was applied, and the surface then goes back to
   * its first step with every field back to "not changed".
   */
  onChoose: (choice: TaskBulkChoice) => Promise<boolean>;
}

/** The steps of the surface. */
type BulkStep = "menu" | "status" | "project" | "dates" | "unassign" | "delete";

/**
 * The actions of the surface.
 *
 * The order is the order the reader scans them in: the two actions
 * that change the task itself, the dates, and then the two that
 * throw something away.
 */
const ACTIONS: Array<BulkActionEntry & { step: BulkStep }> = [
  {
    id: "status",
    label: "Set the status",
    hint: "Needs action, in progress, completed or canceled.",
    icon: <ListChecks aria-hidden="true" className="size-4" />,
    step: "status",
  },
  {
    id: "assign-project",
    label: "Assign a project",
    hint: "Put the tasks in a project.",
    icon: <Tag aria-hidden="true" className="size-4" />,
    step: "project",
  },
  {
    id: "dates",
    label: "Set the dates",
    hint: "The assigned date, the deadline and the scheduled start.",
    icon: <CalendarDays aria-hidden="true" className="size-4" />,
    step: "dates",
  },
  {
    id: "unassign-project",
    label: "Unassign the project",
    hint: "Take the tasks out of their project.",
    icon: <FolderX aria-hidden="true" className="size-4" />,
    step: "unassign",
  },
  {
    id: "delete",
    label: "Delete the tasks",
    hint: "This cannot be undone.",
    icon: <Trash2 aria-hidden="true" className="size-4" />,
    step: "delete",
  },
];

/** The title of every step. */
const STEP_TITLES: Record<BulkStep, string> = {
  menu: "Bulk actions",
  status: "Set the status",
  project: "Assign a project",
  dates: "Set the dates",
  unassign: "Unassign the project",
  delete: "Delete the tasks",
};

/**
 * The bulk action surface of the tasks.
 *
 * It is the task-specific surface: it knows the task's actions, its
 * steps and its date panel. The chrome - the placement, the header,
 * the body and the footer - is the shared one (ADR-050).
 *
 * The surface is presentational. It collects the choice and reports
 * it; the bar turns the choice into a request and says what
 * happened.
 *
 * The surface has steps: the action list, and then the choices of
 * the action the reader picked. The footer's button is the one place
 * the change is sent from, and it names the number of the tasks the
 * change reaches - including the ones that are not on the page.
 */
export function TaskBulkSheet({
  open,
  onOpenChange,
  count,
  offPage,
  projects,
  actions,
  onChoose,
}: TaskBulkSheetProps) {
  const [step, setStep] = useState<BulkStep>("menu");
  const [statusChoice, setStatusChoice] = useState<TaskStatus | null>(null);
  const [projectChoice, setProjectChoice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<BulkDateDrafts>(emptyBulkDateDrafts);
  const [busy, setBusy] = useState(false);

  const offered = (action: TaskBulkActionId) => actions === undefined || actions.includes(action);
  const entries = ACTIONS.filter((entry) => offered(entry.id as TaskBulkActionId));

  /** The choice of the current step, or null when it is not made yet. */
  function currentChoice(): TaskBulkChoice | null {
    if (step === "status") {
      return statusChoice ? { kind: "status", status: statusChoice } : null;
    }
    if (step === "project") {
      return projectChoice ? { kind: "assign-project", projectId: projectChoice } : null;
    }
    if (step === "dates") {
      const fields = bulkDateFields(drafts);
      return Object.keys(fields).length > 0 ? { kind: "dates", fields } : null;
    }
    if (step === "unassign") return { kind: "unassign-project" };
    if (step === "delete") return { kind: "delete" };
    return null;
  }

  const choice = currentChoice();
  const canApply = choice !== null && !busy && !bulkDateDraftsHaveError(drafts);

  /** The label of the footer's button. */
  function applyLabel(): string {
    if (step === "delete") return `Delete ${count} task${count === 1 ? "" : "s"}`;
    if (step === "unassign") return `Unassign the project of ${count} task${count === 1 ? "" : "s"}`;
    return `Apply to ${count} task${count === 1 ? "" : "s"}`;
  }

  /**
   * The change is sent.
   *
   * When it worked, the surface closes and every field goes back to
   * "not changed": the panel is ready for the next round.
   */
  async function apply() {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const applied = await onChoose(choice);
      if (!applied) return;
      onOpenChange(false);
      setStep("menu");
      setStatusChoice(null);
      setProjectChoice(null);
      setDrafts(emptyBulkDateDrafts());
    } finally {
      setBusy(false);
    }
  }

  const subtitle =
    offPage > 0
      ? `${count} selected, ${offPage} not on this page`
      : `${count} selected`;

  /** The content of the current step. */
  function content(): ReactNode {
    if (step === "menu") {
      return (
        <BulkActionList
          actions={entries}
          onSelect={(id) => {
            const entry = entries.find((candidate) => candidate.id === id);
            if (entry) setStep(entry.step);
          }}
        />
      );
    }

    if (step === "status") {
      return (
        <BulkChoiceList
          options={TASK_STATUSES.map((status) => ({ id: status, label: statusLabel(status) }))}
          selectedId={statusChoice}
          onSelect={(id) => setStatusChoice(id as TaskStatus)}
        />
      );
    }

    if (step === "project") {
      if (projects.length === 0) {
        return <p className="text-body text-ink-muted">There is no project to assign.</p>;
      }
      return (
        <BulkChoiceList
          options={projects.map((project) => ({ id: project.uid, label: project.name }))}
          selectedId={projectChoice}
          onSelect={setProjectChoice}
        />
      );
    }

    if (step === "dates") {
      return <TaskBulkDates drafts={drafts} onChange={setDrafts} />;
    }

    if (step === "unassign") {
      return (
        <p className="text-body text-ink-muted">
          The project of {count} task{count === 1 ? "" : "s"} is cleared. The task keeps everything
          else.
        </p>
      );
    }

    return (
      <p className="text-body text-ink-muted">
        {count} task{count === 1 ? "" : "s"} will be deleted. This cannot be undone.
        {offPage > 0 ? ` ${offPage} of them are not on this page.` : ""}
      </p>
    );
  }

  const back =
    step === "menu" ? undefined : (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Back to the actions"
        className="size-12 shrink-0 md:size-8"
        onClick={() => setStep("menu")}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
      </Button>
    );

  const footer =
    step === "menu" ? (
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full md:h-8 md:w-auto"
        onClick={() => onOpenChange(false)}
      >
        Close
      </Button>
    ) : (
      <>
        <Button
          type="button"
          variant="outline"
          className="h-12 w-full md:h-8 md:w-auto"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant={step === "delete" ? "destructive" : "default"}
          className="h-12 w-full md:h-8 md:w-auto"
          disabled={!canApply}
          onClick={() => void apply()}
        >
          {busy ? "Working..." : applyLabel()}
        </Button>
      </>
    );

  return (
    <BulkSurface
      open={open}
      onOpenChange={onOpenChange}
      title={STEP_TITLES[step]}
      subtitle={subtitle}
      back={back}
      footer={footer}
    >
      {content()}
    </BulkSurface>
  );
}
