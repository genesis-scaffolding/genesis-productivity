import { X } from "lucide-react";

import {
  bulkDateState,
  parseBulkDateDraft,
  type BulkDateDraft,
  type BulkDateDrafts,
  type TaskBulkDateField,
} from "./task-bulk";

export interface TaskBulkDatesProps {
  /** The drafts of the three fields. */
  drafts: BulkDateDrafts;
  /** The draft change. */
  onChange: (drafts: BulkDateDrafts) => void;
}

/** The options of one date field. */
interface DateFieldOptions {
  /** The field the input writes. */
  field: TaskBulkDateField;
  /** The label of the field. */
  label: string;
  /** The hint under the field: what the field takes. */
  hint: string;
  /** The type of the input: a day, or a day and a time. */
  inputType: "date" | "datetime-local";
  /** The id of the input, so the label can name it. */
  id: string;
}

/** The text of a state: the three states must be tellable apart. */
function stateText(state: ReturnType<typeof bulkDateState>): string {
  if (state.kind === "set") return "Will be set";
  if (state.kind === "cleared") return "Will be cleared";
  return "Not changed";
}

/** The colour of a state. */
function stateClass(state: ReturnType<typeof bulkDateState>): string {
  if (state.kind === "set") return "text-brand";
  if (state.kind === "cleared") return "text-danger";
  return "text-ink-muted";
}

/**
 * One date field of the bulk panel.
 *
 * The input is the browser's own: a day for the assigned date and
 * the deadline, a local date and time for the scheduled start. The
 * panel parses the text with the shared helpers
 * (`webui/src/lib/datetime.ts`), so the bulk panel and the inline
 * cell editors cannot drift.
 *
 * The field has three states and the panel says which one it is in:
 * *not changed* (the key is absent from the body), *will be set* (the
 * key carries the value) and *will be cleared* (the key carries an
 * explicit `null`).
 */
function DateField({ field, label, hint, inputType, id, draft, onDraft }: DateFieldOptions & {
  draft: BulkDateDraft;
  onDraft: (draft: BulkDateDraft) => void;
}) {
  const state = bulkDateState(draft);
  return (
    <div className="space-y-1.5" data-bulk-date-field={field} data-bulk-date-state={state.kind}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-body font-medium text-ink">
          {label}
        </label>
        <span className={`shrink-0 text-label font-medium ${stateClass(state)}`}>{stateText(state)}</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={inputType}
          aria-label={label}
          className="h-12 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-line bg-canvas px-3 text-body text-ink outline-none focus:border-brand"
          value={draft.raw}
          onChange={(event) => onDraft(parseBulkDateDraft(field, event.target.value))}
        />
        {/* The Clear button is the only thing that produces the
            explicit null. It prevents the default mousedown, so the
            input does not blur before the click lands. */}
        <button
          type="button"
          aria-label={`Clear the ${label.toLowerCase()}`}
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-line text-ink-muted hover:bg-panel-muted hover:text-ink"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onDraft({ raw: "", touched: true })}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <p className="text-label text-ink-muted">{hint}</p>
      {draft.error ? <p className="text-label text-danger">{draft.error}</p> : null}
    </div>
  );
}

/**
 * The date panel of the bulk surface.
 *
 * The three fields are independent: one request can set one field
 * and clear another, because they are different keys. The panel owns
 * no state of its own beyond the drafts it is given: the surface
 * holds them, so it can reset them after a successful apply.
 */
export function TaskBulkDates({ drafts, onChange }: TaskBulkDatesProps) {
  function change(field: TaskBulkDateField, draft: BulkDateDraft) {
    onChange({ ...drafts, [field]: draft });
  }

  return (
    <div className="space-y-4" data-bulk-date-panel="">
      <p className="text-body text-ink-muted">
        Every field is independent. A field you leave alone keeps its value; a field you clear is sent
        as an explicit <span className="font-medium text-ink">null</span>.
      </p>

      <DateField
        field="assigned"
        id="bulk-assigned-date"
        label="Assigned date"
        hint="A day, for example 2026-12-08."
        inputType="date"
        draft={drafts.assigned}
        onDraft={(draft) => change("assigned", draft)}
      />

      <DateField
        field="deadline"
        id="bulk-deadline"
        label="Deadline"
        hint="A day, for example 2026-12-08. The deadline is the end of that day."
        inputType="date"
        draft={drafts.deadline}
        onDraft={(draft) => change("deadline", draft)}
      />

      <DateField
        field="scheduled"
        id="bulk-scheduled-start"
        label="Scheduled start"
        hint="A day and a time, in your own timezone."
        inputType="datetime-local"
        draft={drafts.scheduled}
        onDraft={(draft) => change("scheduled", draft)}
      />
    </div>
  );
}
