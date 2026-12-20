import { useState, type ReactNode } from "react";
import { ArrowLeft, ListChecks } from "lucide-react";

import { BulkActionList, BulkChoiceList, type BulkActionEntry } from "@/components/bulk/BulkActionList";
import { BulkSurface } from "@/components/bulk/BulkSurface";
import { Button } from "@/components/ui/button";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import type { ProjectBulkActionId, ProjectBulkChoice } from "./project-bulk";

export interface ProjectBulkSheetProps {
  /** The surface is open. */
  open: boolean;
  /** The surface was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /** The number of the selected projects. */
  count: number;
  /** The number of the selected projects that are not on the current page. */
  offPage: number;
  /** The actions the surface offers. Absent means every action. */
  actions?: ProjectBulkActionId[];
  /**
   * The user chose an action.
   *
   * The promise settles when the action is done: it answers `true`
   * when the change was applied, and the surface then closes.
   */
  onChoose: (choice: ProjectBulkChoice) => Promise<boolean>;
}

/** The steps of the surface. */
type BulkStep = "menu" | "status";

/**
 * The actions of the surface.
 *
 * The registry is data: an action is an id, a label, a hint and an
 * icon. The next bulk action is one more entry (ADR-050).
 */
const ACTIONS: Array<BulkActionEntry & { step: BulkStep }> = [
  {
    id: "status",
    label: "Set the status",
    hint: "Needs action, in progress, completed or canceled. Completed and canceled take the project's open tasks with them.",
    icon: <ListChecks aria-hidden="true" className="size-4" />,
    step: "status",
  },
];

/** The title of every step. */
const STEP_TITLES: Record<BulkStep, string> = {
  menu: "Bulk actions",
  status: "Set the status",
};

/**
 * The bulk action surface of the projects.
 *
 * The chrome - the placement, the header, the body and the footer -
 * is the shared one (ADR-050). What is the project's own is the
 * action registry and the status step.
 */
export function ProjectBulkSheet({
  open,
  onOpenChange,
  count,
  offPage,
  actions,
  onChoose,
}: ProjectBulkSheetProps) {
  const [step, setStep] = useState<BulkStep>("menu");
  const [statusChoice, setStatusChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const offered = (action: ProjectBulkActionId) => actions === undefined || actions.includes(action);
  const entries = ACTIONS.filter((entry) => offered(entry.id as ProjectBulkActionId));

  const choice: ProjectBulkChoice | null =
    step === "status" && statusChoice !== null
      ? { kind: "status", status: statusChoice as ProjectBulkChoice["status"] }
      : null;

  const canApply = choice !== null && !busy;

  /** The label of the footer's button. */
  function applyLabel(): string {
    return `Apply to ${count} project${count === 1 ? "" : "s"}`;
  }

  /**
   * The change is sent.
   *
   * When it worked, the surface closes; a refusal leaves it open, so
   * the choice can be changed and the apply retried.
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

    return (
      <>
        <BulkChoiceList
          options={PROJECT_STATUSES.map((status) => ({ id: status, label: statusLabel(status) }))}
          selectedId={statusChoice}
          onSelect={setStatusChoice}
        />
        {/* The cascade is the consequence of the terminal statuses
            (ADR-022): the project's open tasks go with it. The
            reader is told before the apply. */}
        <p className="pt-3 text-label text-ink-muted">
          Completed and canceled take the project's open tasks with them.
        </p>
      </>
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
          variant="default"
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
