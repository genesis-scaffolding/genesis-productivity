import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  FolderX,
  ListChecks,
  Tag,
  Trash2,
} from "lucide-react";

import type { ProjectOut, TaskStatus } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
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

/** One action of the surface. */
interface ActionEntry {
  /** The identity of the action. */
  id: TaskBulkActionId;
  /** The label of the row. */
  label: string;
  /** The hint under the label: what the action does. */
  hint: string;
  /** The icon of the row. */
  icon: ReactNode;
  /** The step the row opens. */
  step: BulkStep;
}

/**
 * The actions of the surface.
 *
 * The order is the order the reader scans them in: the two actions
 * that change the task itself, the dates, and then the two that
 * throw something away.
 */
const ACTIONS: ActionEntry[] = [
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
 * One row of the action list.
 *
 * The row is the whole width of the surface and it is 48 pixels
 * tall: on a phone it is a target a thumb can hit, and nothing of it
 * is ever hidden behind a scroller.
 */
function ActionRow({
  label,
  hint,
  icon,
  onClick,
}: {
  label: string;
  hint: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-sm)] border border-line bg-panel px-3 py-2 text-left hover:bg-panel-muted"
      onClick={onClick}
    >
      <span className="shrink-0 text-ink-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink">{label}</span>
        <span className="block text-label text-ink-muted">{hint}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
    </button>
  );
}

/**
 * One row of a choice list: a status or a project.
 *
 * The chosen row says so: the check is the mark of the choice, and
 * the row is pressed for the screen reader.
 */
function ChoiceRow({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-sm)] border border-line bg-panel px-3 py-2 text-left hover:bg-panel-muted"
      onClick={onClick}
    >
      <span className="min-w-0 flex-1 truncate text-body text-ink">{label}</span>
      {selected ? <Check aria-hidden="true" className="size-4 shrink-0 text-brand" /> : null}
    </button>
  );
}

/**
 * The bulk action surface.
 *
 * It is one component with two placements: a bottom sheet on the
 * phone and a centred dialog on the desktop. The placement is
 * decided by the viewport (`useMediaQuery(MD_UP)`), the same way the
 * calendar page picks its layout.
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
  const isDesktop = useMediaQuery(MD_UP);
  const [step, setStep] = useState<BulkStep>("menu");
  const [statusChoice, setStatusChoice] = useState<TaskStatus | null>(null);
  const [projectChoice, setProjectChoice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<BulkDateDrafts>(emptyBulkDateDrafts);
  const [busy, setBusy] = useState(false);

  const offered = (action: TaskBulkActionId) => actions === undefined || actions.includes(action);
  const entries = ACTIONS.filter((entry) => offered(entry.id));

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
   * When it worked, the surface goes back to its first step and
   * every date field goes back to "not changed": the panel is ready
   * for the next round.
   */
  async function apply() {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const applied = await onChoose(choice);
      if (!applied) return;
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
        <ul className="space-y-2" data-bulk-action-list="">
          {entries.map((entry) => (
            <li key={entry.id}>
              <ActionRow
                label={entry.label}
                hint={entry.hint}
                icon={entry.icon}
                onClick={() => setStep(entry.step)}
              />
            </li>
          ))}
        </ul>
      );
    }

    if (step === "status") {
      return (
        <ul className="space-y-2">
          {TASK_STATUSES.map((status) => (
            <li key={status}>
              <ChoiceRow
                label={statusLabel(status)}
                selected={statusChoice === status}
                onClick={() => setStatusChoice(status)}
              />
            </li>
          ))}
        </ul>
      );
    }

    if (step === "project") {
      if (projects.length === 0) {
        return <p className="text-body text-ink-muted">There is no project to assign.</p>;
      }
      return (
        <ul className="space-y-2">
          {projects.map((project) => (
            <li key={project.uid}>
              <ChoiceRow
                label={project.name}
                selected={projectChoice === project.uid}
                onClick={() => setProjectChoice(project.uid)}
              />
            </li>
          ))}
        </ul>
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

  const back = (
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

  const body = (
    <div className="min-h-0 max-h-[60vh] flex-1 overflow-y-auto px-4 py-3">{content()}</div>
  );

  const footer = (
    <div className="flex flex-col gap-2 border-t border-line p-4 md:flex-row md:justify-end">
      {step === "menu" ? (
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
      )}
    </div>
  );

  /**
   * The phone's surface: a bottom sheet.
   *
   * The sheet is as tall as it needs to be and no taller: the body
   * scrolls, the footer stays where the thumb is.
   */
  if (!isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        /* The sheet reaches the bottom of the phone, so its last row
           clears the home indicator. The indicator is not the app's,
           and a button under it is a button that cannot be pressed. */
        <SheetContent side="bottom" className="max-h-[85vh] gap-0 rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetHeader className="gap-1 border-b border-line p-4">
            <div className="flex items-center gap-2">
              {step === "menu" ? null : back}
              <SheetTitle className="min-w-0 flex-1 truncate">{STEP_TITLES[step]}</SheetTitle>
            </div>
            <SheetDescription className="text-label text-ink-muted">{subtitle}</SheetDescription>
          </SheetHeader>
          {body}
          {footer}
        </SheetContent>
      </Sheet>
    );
  }

  /**
   * The desktop's surface: a centred dialog.
   *
   * The same surface, the same steps and the same payloads: only the
   * placement is different.
   */
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <DialogHeader className="gap-1 border-b border-line p-4">
          <div className="flex items-center gap-2">
            {step === "menu" ? null : back}
            <DialogTitle className="min-w-0 flex-1 truncate">{STEP_TITLES[step]}</DialogTitle>
          </div>
          <DialogDescription className="text-label text-ink-muted">{subtitle}</DialogDescription>
        </DialogHeader>
        {body}
        {footer}
      </DialogContent>
    </Dialog>
  );
}
