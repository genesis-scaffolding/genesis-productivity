import { useState } from "react";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import type { TimeLogCategory, TimeLogMode } from "@/api/types";
import { SessionFields } from "@/components/SessionFields";
import { PICKABLE_SESSION_TYPE_ICONS, SessionTypeIcon } from "@/components/session-types/SessionTypeIcon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DIALOG_BOUND } from "@/components/dialog-bounds";
import {
  MAX_SESSION_TYPES,
  customTypeId,
  sessionTypesValue,
  type SessionType,
} from "@/lib/session-types";
import { cn } from "@/lib/utils";
import { useToast } from "@/providers/toast-provider";

export interface SessionTypeDialogProps {
  /** The dialog is open. */
  open: boolean;
  /** The dialog was opened or closed. */
  onOpenChange: (open: boolean) => void;
  /**
   * The type being edited, or null when a new type is created.
   *
   * An edit keeps the type's id: a rename keeps the id, so the
   * references to it keep working (ADR-056).
   */
  type: SessionType | null;
  /** The account's own types today, for the id rule and the cap. */
  existing: ReadonlyArray<SessionType>;
  /** The type was created or updated. */
  onSaved?: () => void;
}

/** The longest duration a countdown type may carry, in minutes. */
const MAX_DURATION_MINUTES = 240;

/**
 * The dialog that defines a session type.
 *
 * It reuses the start dialog's fields (the shared `SessionFields`),
 * adapted for this purpose: no task alignment (a type is not aligned
 * to a task), an explicit category (a type's category is a decision,
 * not an inference), an icon picker, and a "Create type" button that
 * writes the configuration document instead of starting a session
 * (ADR-056).
 *
 * The write is one key of one section, so ADR-038's convention P
 * merges section by section and it cannot clobber another setting.
 * The caller keys the dialog by the edit, so the draft is the edit's
 * draft and never an earlier one's.
 */
export function SessionTypeDialog({
  open,
  onOpenChange,
  type,
  existing,
  onSaved,
}: SessionTypeDialogProps) {
  const patch = usePatchUserConfig();
  const toast = useToast();

  const [label, setLabel] = useState(type?.label ?? "");
  const [mode, setMode] = useState<TimeLogMode>(type?.mode ?? "countdown");
  const [duration, setDuration] = useState(
    type === null ? "25" : type.durationMinutes === null ? "" : String(type.durationMinutes),
  );
  const [category, setCategory] = useState<TimeLogCategory>(type?.category ?? "learning");
  const [icon, setIcon] = useState(type?.icon ?? PICKABLE_SESSION_TYPE_ICONS[0] ?? "timer");

  function handleCategoryChange(value: TimeLogCategory | "auto") {
    // The type dialog's picker offers the ten only: the "auto"
    // marker is the start dialog's, and a type's category is a
    // decision, not an inference (ADR-056).
    if (value === "auto") return;
    setCategory(value);
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    // The dialog owns the validation: the number input's own min and
    // max would otherwise block the submit before the handler runs,
    // and a refused value must say why in the dialog's words.
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      toast.push("The session label is required.", "danger");
      return;
    }
    let minutes: number | null = null;
    if (mode === "countdown") {
      minutes = Number.parseInt(duration, 10);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_DURATION_MINUTES) {
        toast.push("The duration must be between 1 and 240 minutes.", "danger");
        return;
      }
    }
    if (type === null && existing.length >= MAX_SESSION_TYPES) {
      toast.push(`An account holds at most ${MAX_SESSION_TYPES} session types.`, "danger");
      return;
    }

    // The id is assigned when the type is created and never changes:
    // an edit keeps it, so the references to it keep working.
    const id = type !== null ? type.id : customTypeId(trimmed, existing);
    const next: SessionType = {
      id,
      label: trimmed,
      displayLabel: `Start ${trimmed.toLowerCase()}`,
      mode,
      durationMinutes: minutes,
      category,
      icon,
      custom: true,
    };

    // The write is the whole list, the edited type in place of the
    // old one: the section holds one blob, and the blob is written
    // as one.
    const others = type !== null ? existing.filter((entry) => entry.id !== type.id) : existing;
    const types = [...others, next];
    try {
      await patch.mutateAsync({ session_types: { items: sessionTypesValue(types) } });
      toast.push(type !== null ? `Updated: ${trimmed}` : `Created: ${trimmed}`, "success");
      onSaved?.();
      onOpenChange(false);
    } catch (error) {
      toast.push(error instanceof ApiError ? error.message : "The type was not saved.", "danger");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(DIALOG_BOUND, "grid-cols-1 sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>{type !== null ? "Edit session type" : "New session type"}</DialogTitle>
          <DialogDescription>
            {type !== null
              ? "The type keeps its id, so the references to it keep working."
              : "The type is stored in the configuration document and appears in the focus page's start menu."}
          </DialogDescription>
        </DialogHeader>

        {/* The form validates itself (noValidate): the dialog owns
            the validation, in its own words, and the number input's
            own min and max do not pre-empt the refusal. */}
        <form className="min-w-0 space-y-4" noValidate onSubmit={handleCreate}>
          <SessionFields
            label={label}
            onLabelChange={setLabel}
            mode={mode}
            onModeChange={setMode}
            duration={duration}
            onDurationChange={setDuration}
            category={category}
            onCategoryChange={handleCategoryChange}
            autoFocusLabel={type === null}
            idPrefix="session-type"
          />

          <div className="space-y-1.5">
            <p className="text-body font-medium text-ink">Icon</p>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-10" role="radiogroup" aria-label="Icon">
              {PICKABLE_SESSION_TYPE_ICONS.map((name) => (
                <Button
                  key={name}
                  type="button"
                  variant="outline"
                  size="icon"
                  role="radio"
                  aria-checked={icon === name}
                  aria-label={name}
                  title={name}
                  className={cn("aspect-square", icon === name && "border-brand bg-brand/10 text-brand")}
                  onClick={() => setIcon(name)}
                >
                  <SessionTypeIcon name={name} />
                </Button>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={patch.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={patch.isPending}>
              {patch.isPending ? "Saving..." : type !== null ? "Save type" : "Create type"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}