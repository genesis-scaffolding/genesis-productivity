import { Calendar, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseDateTimeInput, parseDayInput } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { BulkField, BulkFieldDraft, BulkFieldValue } from "./bulk-action";

/**
 * The field widgets of the bulk form.
 *
 * The widgets are shared: the tasks and the projects draw the same
 * status field, the same day field and the same appointment field. The
 * caller says which field it is and what it offers; the widget draws
 * it and reports what the reader did.
 */

/**
 * The value of the unset option of the project field.
 *
 * A select cannot carry an empty value: the empty value is the
 * placeholder, so the unset option needs a value of its own.
 */
const UNSET_VALUE = "__unset__";

/** The minutes an appointment lasts when the reader does not say. */
const DEFAULT_DURATION_MINUTES = 30;

/** What a select says when the reader has not chosen yet. */
const LEAVE_UNCHANGED = "Leave unchanged";

/**
 * The state of one field.
 *
 * The draft is the truth: it says what the field means. The texts are
 * what the inputs show, because a date input and a datetime input
 * speak two formats and the reader types in the one the browser shows.
 */
export interface BulkFieldState {
  /** The state of the field: untouched, set or invalid. */
  draft: BulkFieldDraft;
  /** The raw text of the input: a day, or a local date and time. */
  text: string;
  /** The raw text of the duration input, in minutes. */
  duration: string;
}

/** The state of a field nobody touched. */
export function emptyBulkFieldState(): BulkFieldState {
  return { draft: { kind: "untouched" }, text: "", duration: "" };
}

/** The message of an error. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The state of a day field.
 *
 * An empty input is "not changed": the field is absent from the
 * payload and the row keeps the day it has. The clear button is the
 * only thing that sends the explicit null.
 */
function dayState(state: BulkFieldState, text: string): BulkFieldState {
  if (text.trim() === "") return { ...state, text, draft: { kind: "untouched" } };
  try {
    const value = parseDayInput(text);
    if (value === null) return { ...state, text, draft: { kind: "untouched" } };
    return { ...state, text, draft: { kind: "set", value: { kind: "date", value } } };
  } catch (error) {
    return { ...state, text, draft: { kind: "invalid", error: errorMessage(error) } };
  }
}

/**
 * The state of an appointment field.
 *
 * The appointment is one value: the start and the duration travel
 * together. A duration without a start is not an appointment, so it is
 * an error and the apply is refused.
 */
function appointmentState(field: BulkField, state: BulkFieldState): BulkFieldState {
  const text = state.text.trim();
  const durationText = state.duration.trim();

  if (text === "") {
    if (durationText === "") return { ...state, draft: { kind: "untouched" } };
    return { ...state, draft: { kind: "invalid", error: "An appointment needs a start." } };
  }

  let start: string;
  try {
    const parsed = parseDateTimeInput(text);
    if (parsed === null) return { ...state, draft: { kind: "untouched" } };
    start = parsed;
  } catch (error) {
    return { ...state, draft: { kind: "invalid", error: errorMessage(error) } };
  }

  let durationMinutes = field.kind === "datetime-duration" ? field.defaultDurationMinutes : undefined;
  if (durationMinutes === undefined) durationMinutes = DEFAULT_DURATION_MINUTES;
  if (durationText !== "") {
    const minutes = Number(durationText);
    if (!Number.isInteger(minutes) || minutes < 0) {
      return { ...state, draft: { kind: "invalid", error: "The duration is a number of minutes." } };
    }
    durationMinutes = minutes;
  }

  return {
    ...state,
    draft: { kind: "set", value: { kind: "appointment", value: { start, durationMinutes } } },
  };
}

/** The value of a field the reader set, or undefined when it has none. */
function setValue(state: BulkFieldState): BulkFieldValue | undefined {
  return state.draft.kind === "set" ? state.draft.value : undefined;
}

export interface BulkFieldControlProps {
  /** The field the control draws. */
  field: BulkField;
  /** The state of the field. */
  state: BulkFieldState;
  /** The field changed. */
  onChange: (state: BulkFieldState) => void;
  /** The control is disabled. */
  disabled?: boolean;
  /**
   * The control is the bar's fast copy.
   *
   * It carries no label and no hint, and no clear button: a clear is
   * one stray tap away, and the fast control sits one tap away from
   * everything else.
   */
  fast?: boolean;
  /**
   * The label of the control, when it has no value yet.
   *
   * It is the placeholder of a select and the text of the fast date
   * trigger.
   */
  placeholder?: string;
  /** The id of the input, so the label can name it. */
  inputId?: string;
  /** The accessible name of the control, when it has no label. */
  ariaLabel?: string;
  /** The id of the label that names the control. */
  labelledBy?: string;
}

/**
 * The control of one field.
 *
 * The widget is picked by the kind of the field: a select for the
 * status and the project, a day input for the day, and a datetime
 * input with a duration for the appointment.
 */
export function BulkFieldControl({
  field,
  state,
  onChange,
  disabled,
  fast,
  placeholder,
  inputId,
  ariaLabel,
  labelledBy,
}: BulkFieldControlProps) {
  // The fast copy sits in the bar's row, so it is as tall as the
  // bar's own buttons. The form's control is a phone target.
  const height = fast ? "h-7" : "h-12 md:h-8";
  // A select says what an untouched select says. A native date input
  // has no placeholder at all, so it draws the label itself.
  const selectPlaceholder = placeholder ?? LEAVE_UNCHANGED;

  if (field.kind === "status") {
    const value = setValue(state);
    return (
      <Select
        value={value?.kind === "status" ? value.value : ""}
        disabled={disabled}
        onValueChange={(picked) =>
          onChange({ ...state, draft: { kind: "set", value: { kind: "status", value: picked } } })
        }
      >
        <SelectTrigger
          id={inputId}
          size={fast ? "sm" : "default"}
          aria-label={ariaLabel}
          aria-labelledby={labelledBy}
          className={cn("w-full", fast ? "" : "h-12 md:h-8")}
        >
          <SelectValue placeholder={selectPlaceholder} />
        </SelectTrigger>
        <SelectContent>
          {field.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  if (field.kind === "project") {
    const value = setValue(state);
    const selected = value?.kind === "project" ? value.value : undefined;
    return (
      <Select
        value={selected === null ? UNSET_VALUE : (selected ?? "")}
        disabled={disabled}
        onValueChange={(picked) =>
          onChange({
            ...state,
            draft: {
              kind: "set",
              value: { kind: "project", value: picked === UNSET_VALUE ? null : picked },
            },
          })
        }
      >
        <SelectTrigger
          id={inputId}
          size={fast ? "sm" : "default"}
          aria-label={ariaLabel}
          aria-labelledby={labelledBy}
          className={cn("w-full", fast ? "" : "h-12 md:h-8")}
        >
          <SelectValue placeholder={selectPlaceholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNSET_VALUE}>{field.unsetLabel ?? "No project"}</SelectItem>
          {field.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  if (field.kind === "date") {
    // The fast copy is a trigger, not a date input: the native input
    // cannot say what the control does, so the control says it.
    if (fast) {
      return (
        <FastDateTrigger
          label={placeholder ?? field.label}
          inputLabel={field.label}
          value={state.text}
          ariaLabel={ariaLabel}
          disabled={disabled}
          onPick={(day) => onChange(dayState(state, day))}
        />
      );
    }

    return (
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
          type="date"
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn("min-w-0 flex-1", height)}
          value={state.text}
          onChange={(event) => onChange(dayState(state, event.target.value))}
        />
        <ClearButton
          label={`Clear the ${field.label.toLowerCase()}`}
          disabled={disabled}
          onClear={() =>
            onChange({ ...state, text: "", draft: { kind: "set", value: { kind: "date", value: null } } })
          }
        />
      </div>
    );
  }

  const durationId = inputId === undefined ? `${field.id}-duration` : `${inputId}-duration`;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex min-w-0 flex-1">
          <Input
            id={inputId}
            type="datetime-local"
            aria-label={ariaLabel}
            disabled={disabled}
            className={cn("min-w-0 flex-1", height)}
            value={state.text}
            onChange={(event) => onChange(appointmentState(field, { ...state, text: event.target.value }))}
            onClick={fast ? openNativePicker : undefined}
          />
          {fast && state.text === "" && placeholder ? (
            <FastLabel>{placeholder}</FastLabel>
          ) : null}
        </div>
        {fast ? null : (
          <ClearButton
            label={`Clear the ${field.label.toLowerCase()}`}
            disabled={disabled}
            onClear={() =>
              onChange({
                ...state,
                text: "",
                duration: "",
                draft: { kind: "set", value: { kind: "appointment", value: null } },
              })
            }
          />
        )}
      </div>
      {field.hint ? <p className="text-label text-ink-muted">{field.hint}</p> : null}
      <Field>
        <FieldLabel htmlFor={durationId} className="text-label text-ink-muted">
          {field.durationLabel ?? "Duration (minutes)"}
        </FieldLabel>
        <Input
          id={durationId}
          type="number"
          min={0}
          step={5}
          aria-label={ariaLabel}
          disabled={disabled}
          className={height}
          value={state.duration}
          onChange={(event) => onChange(appointmentState(field, { ...state, duration: event.target.value }))}
        />
        <FieldDescription className="text-label text-ink-muted">
          How long it takes, in minutes.
        </FieldDescription>
      </Field>
    </div>
  );
}

/**
 * The fast copy of a date field.
 *
 * It is a trigger, not a date input. A native date input cannot take
 * a placeholder: the browser shows its own "mm/dd/yyyy", which says
 * nothing about what the control does, so the old copy drew the
 * label over the input and opened the picker from a click handler.
 * Two mechanisms for one job.
 *
 * The trigger is a button, the same shape as the fast status select.
 * It says what it does ("Set the assigned date") until a day is
 * picked, and the picked day itself after that.
 *
 * The click opens the native picker. The browser opens it when it
 * has one to open; the popover's own native input is there for the
 * browsers that do not, so the day can be picked by hand.
 */
function FastDateTrigger({
  label,
  inputLabel,
  value,
  ariaLabel,
  disabled,
  onPick,
}: {
  /** What the trigger says when no day is picked. */
  label: string;
  /** The accessible name of the native input in the popover. */
  inputLabel: string;
  /** The picked day, in the date input's own format. */
  value: string;
  /** The accessible name of the trigger. */
  ariaLabel?: string;
  /** The trigger is disabled. */
  disabled?: boolean;
  /** The reader picked a day. */
  onPick: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * The browser opens its own picker, when it has one to open.
   *
   * The input stays in the popover either way: a browser that does
   * not open the picker here still shows the input, and the reader
   * picks the day in it.
   */
  useLayoutEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    if (!input || typeof input.showPicker !== "function") return;
    try {
      input.showPicker();
    } catch {
      // The browser does not allow the picker here. The input is
      // there: the reader picks the day by hand.
    }
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={ariaLabel}
          disabled={disabled}
          className="w-full justify-between gap-1.5 rounded-[min(var(--radius-md),10px)] border-input bg-transparent px-2.5 text-sm font-normal"
        >
          <span className={cn("truncate", value === "" ? "text-ink-muted" : "text-ink")}>
            {value === "" ? label : value}
          </span>
          <Calendar aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        <Input
          ref={inputRef}
          type="date"
          aria-label={inputLabel}
          onChange={(event) => {
            const day = event.target.value;
            // An empty value is a half-typed date, not a day.
            if (day === "") return;
            setOpen(false);
            onPick(day);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The label of the fast copy of a native datetime input.
 *
 * A native datetime input cannot take a placeholder: the browser
 * shows its own "mm/dd/yyyy, hh:mm", which says nothing about what
 * the control does. The fast copy has no label of its own either,
 * because it sits in the bar's row, so the label is drawn over the
 * input. It goes away as soon as the reader has picked a moment.
 *
 * The label is drawn over the browser's own text, so it hides it: the
 * click that reaches the input is the click that opens the picker.
 */
function FastLabel({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-px flex items-center truncate bg-panel px-2.5 text-label text-ink-muted"
    >
      {children}
    </span>
  );
}

/**
 * The native picker, opened by the click on the input.
 *
 * The fast copy of the appointment draws its own label over the
 * input, so the click that would have opened the picker lands on the
 * label. The input opens the picker itself.
 */
function openNativePicker(event: MouseEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  if (typeof input.showPicker !== "function") {
    // The browser has no picker to open: the input takes the focus
    // and the reader types the date.
    input.focus();
    return;
  }
  try {
    input.showPicker();
  } catch {
    // The browser opened the picker already, or it does not allow it
    // here. The input still holds the value the reader typed.
  }
}

/**
 * The clear button of a field.
 *
 * It is the only thing that produces the explicit null: the field is
 * cleared, not left alone.
 *
 * It prevents the default mousedown, so the input does not blur before
 * the click lands.
 */
function ClearButton({
  label,
  disabled,
  onClear,
}: {
  label: string;
  disabled?: boolean;
  onClear: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      disabled={disabled}
      className="size-12 shrink-0 md:size-8"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClear}
    >
      <X aria-hidden="true" className="size-4" />
    </Button>
  );
}

export interface BulkFieldGroupProps {
  /** The field the group draws. */
  field: BulkField;
  /** The state of the field. */
  state: BulkFieldState;
  /** The field changed. */
  onChange: (state: BulkFieldState) => void;
  /** The control is disabled. */
  disabled?: boolean;
  /** The prefix of the ids, so two copies of a field do not collide. */
  idPrefix?: string;
}

/**
 * One field of the form: the label, the control, the hint and the
 * error.
 *
 * The group is a proper field: the label names the control, and the
 * error is under it, so the reader knows what is wrong with what.
 */
export function BulkFieldGroup({
  field,
  state,
  onChange,
  disabled,
  idPrefix = "bulk",
}: BulkFieldGroupProps) {
  const labelId = `${idPrefix}-${field.id}-label`;
  const inputId = `${idPrefix}-${field.id}`;
  // A select is a button, so the label names it with the label's id
  // and not with the input's.
  const isSelect = field.kind === "status" || field.kind === "project";
  const error = state.draft.kind === "invalid" ? state.draft.error : null;
  // The compound field (the appointment) is two widgets: it prints
  // its hint under the first one, so the group does not print it
  // again under the second.
  const compound = field.kind === "datetime-duration";

  return (
    <Field data-bulk-field={field.id}>
      <FieldLabel
        id={labelId}
        htmlFor={isSelect ? undefined : inputId}
        className="text-body font-medium text-ink"
      >
        {field.label}
      </FieldLabel>
      <BulkFieldControl
        field={field}
        state={state}
        onChange={onChange}
        disabled={disabled}
        inputId={inputId}
        labelledBy={labelId}
      />
      {!compound && field.hint ? (
        <FieldDescription className="text-label text-ink-muted">{field.hint}</FieldDescription>
      ) : null}
      {error ? <FieldError className="text-label text-danger">{error}</FieldError> : null}
    </Field>
  );
}
