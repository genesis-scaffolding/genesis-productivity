import type { ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TIME_LOG_CATEGORIES, categoryLabel } from "@/lib/focus";
import type { TimeLogCategory, TimeLogMode } from "@/lib/focus";

/**
 * The four fields a session definition and a session start share.
 *
 * The start dialog (the focus page) and the type dialog (the Focus
 * settings tab) both ask for a label, a mode, a duration and a
 * category. The fields live here, in one component, so the two
 * dialogs cannot drift on the mode, the duration rules or the
 * category list (ADR-056).
 *
 * The component is controlled: the caller owns the draft and the
 * validation. It draws no footer and sends nothing; the two dialogs
 * are two different writes.
 *
 * The one difference between the two dialogs is the category: the
 * start dialog infers it ("Auto (inferred)") and shows what the
 * session will save as; the type's category is a decision, not an
 * inference. The props say which of the two the caller is.
 */

/** The marker of "the inferred category, unless the user picks one". */
export const AUTO_CATEGORY = "auto";

/** The category a field holds: one of the ten, or the auto marker. */
export type SessionCategoryValue = TimeLogCategory | typeof AUTO_CATEGORY;

/** The longest label a session may carry, in characters. */
export const SESSION_LABEL_MAX_LENGTH = 64;

export interface SessionFieldsProps {
  /** The label the session is recorded under. */
  label: string;
  /** The label changed. */
  onLabelChange: (value: string) => void;
  /** The mode: a countdown or a count-up. */
  mode: TimeLogMode;
  /** The mode changed. */
  onModeChange: (mode: TimeLogMode) => void;
  /** The length of the countdown, as the input holds it. */
  duration: string;
  /** The duration changed. */
  onDurationChange: (value: string) => void;
  /** The category the session is recorded under, or the auto marker. */
  category: SessionCategoryValue;
  /** The category changed. */
  onCategoryChange: (category: SessionCategoryValue) => void;
  /**
   * The picker offers "Auto (inferred)" as the first option.
   *
   * The start dialog does: the category is inferred by the API and
   * the reader can override it. The type dialog does not: a type's
   * category is a decision, not an inference.
   */
  withAutoCategory?: boolean;
  /** One line under the category select: what the session saves as. */
  categoryNote?: ReactNode;
  /** The label input is focused when the dialog opens. */
  autoFocusLabel?: boolean;
  /**
   * The id prefix of the fields.
   *
   * Two dialogs on one page keep their fields apart by their ids.
   */
  idPrefix?: string;
}

/**
 * The label, the mode, the duration and the category.
 *
 * The duration is disabled for a count-up: a count-up carries no
 * length, and the field says so.
 */
export function SessionFields({
  label,
  onLabelChange,
  mode,
  onModeChange,
  duration,
  onDurationChange,
  category,
  onCategoryChange,
  withAutoCategory = false,
  categoryNote,
  autoFocusLabel = false,
  idPrefix = "session",
}: SessionFieldsProps) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-label`}>Session label</FieldLabel>
        <Input
          id={`${idPrefix}-label`}
          value={label}
          maxLength={SESSION_LABEL_MAX_LENGTH}
          autoFocus={autoFocusLabel}
          onChange={(event) => onLabelChange(event.target.value)}
        />
      </Field>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${idPrefix}-mode`}>Mode</FieldLabel>
          <Select value={mode} onValueChange={(value) => onModeChange(value as TimeLogMode)}>
            <SelectTrigger id={`${idPrefix}-mode`} className="w-full">
              <span className="min-w-0 truncate">
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="countdown">Countdown</SelectItem>
              <SelectItem value="countup">Count up</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field className="min-w-0">
          <FieldLabel htmlFor={`${idPrefix}-duration`}>Duration (minutes)</FieldLabel>
          <Input
            id={`${idPrefix}-duration`}
            type="number"
            min={1}
            max={240}
            value={duration}
            disabled={mode !== "countdown"}
            onChange={(event) => onDurationChange(event.target.value)}
          />
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor={`${idPrefix}-category`}>Category</FieldLabel>
        <Select value={category} onValueChange={(value) => onCategoryChange(value as SessionCategoryValue)}>
          <SelectTrigger id={`${idPrefix}-category`} className="w-full">
            <span className="min-w-0 truncate">
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            {withAutoCategory ? <SelectItem value={AUTO_CATEGORY}>Auto (inferred)</SelectItem> : null}
            {TIME_LOG_CATEGORIES.map((value) => (
              <SelectItem key={value} value={value}>
                {categoryLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {categoryNote ? <FieldDescription className="text-label text-ink-muted">{categoryNote}</FieldDescription> : null}
      </Field>
    </>
  );
}