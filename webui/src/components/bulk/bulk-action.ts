import type { ReactNode } from "react";

/**
 * The bulk action contract.
 *
 * The bar knows nothing about tasks or projects. The caller hands it a
 * list of action descriptors, and the bar renders them: the fast ones
 * on the bar, the others in the form behind the Actions button.
 *
 * This file is types and pure helpers: no React, so the mapping from a
 * payload to a wire body is unit tested without a browser.
 */

/** The archetype of a bulk action. The bar picks the rendering from it. */
export type BulkActionType = "status" | "project" | "date" | "datetime-duration" | "delete";

/** The kind of a field. The bar renders a field by its kind. */
export type BulkFieldKind = "status" | "project" | "date" | "datetime-duration";

/** One choice of a choice field. */
export interface BulkOption {
  /** The value that is sent. */
  value: string;
  /** The label the reader reads. */
  label: string;
}

/** What every field has. */
export interface BulkFieldBase {
  /** The identity of the field. It is unique in one bar's action set. */
  id: string;
  /** The label of the field. */
  label: string;
  /** The hint under the widget: what the field is about. */
  hint?: string;
}

/** The status field: one of the entity's statuses. */
export interface BulkStatusField extends BulkFieldBase {
  kind: "status";
  /** The statuses of the entity, in the order they are shown. */
  options: BulkOption[];
}

/** The project field: one of the projects, or no project at all. */
export interface BulkProjectField extends BulkFieldBase {
  kind: "project";
  /** The projects. */
  options: BulkOption[];
  /** The label of the option that unsets the field. Default "No project". */
  unsetLabel?: string;
}

/** The date field: a day, with a clear that sends null. */
export interface BulkDateField extends BulkFieldBase {
  kind: "date";
}

/** The appointment field: a start datetime and a duration. */
export interface BulkAppointmentField extends BulkFieldBase {
  kind: "datetime-duration";
  /** The label of the duration input. Default "Duration (minutes)". */
  durationLabel?: string;
  /** The minutes the duration input starts with. Default 30. */
  defaultDurationMinutes?: number;
}

export type BulkField = BulkStatusField | BulkProjectField | BulkDateField | BulkAppointmentField;

/**
 * The value of a field the reader has touched.
 *
 * A null is not "leave unchanged": it is "clear". The field the reader
 * did not touch is not in the payload at all, so it keeps its value
 * (ADR-038's convention P).
 */
export type BulkFieldValue =
  | { kind: "status"; value: string }
  | { kind: "project"; value: string | null }
  | { kind: "date"; value: string | null }
  | { kind: "appointment"; value: { start: string; durationMinutes: number } | null };

/** What the reader set: the touched fields, by field id. */
export type BulkPayload = Record<string, BulkFieldValue>;

/** The state of one field in the form. */
export type BulkFieldDraft =
  | { kind: "untouched" }
  | { kind: "set"; value: BulkFieldValue }
  | { kind: "invalid"; error: string };

/** The action that sets fields on the selected rows. */
export interface BulkSetAction {
  /** The identity of the action. */
  id: string;
  /** The archetype of the action. */
  type: "status" | "project" | "date" | "datetime-duration";
  /**
   * The label of the action.
   *
   * It is the label of the fast control ("Set the status"), the one
   * the reader sees in the bar's row.
   */
  label: string;
  /** The icon of the action. */
  icon?: ReactNode;
  /**
   * The action is fast.
   *
   * Its control sits on the bar and applies at once: no Apply, no
   * surface. The field is still in the form, because the phone's bar
   * has two rows and the form is the only way in there (see the open
   * decisions).
   */
  fast?: boolean;
  /** The fields of the action. At least one. */
  fields: BulkField[];
}

/** The action that removes the selected rows. */
export interface BulkDeleteAction {
  /** The identity of the action. */
  id: string;
  /** The archetype of the action. */
  type: "delete";
  /**
   * The label of the destructive button.
   *
   * The label names the count: "Delete the 3 tasks".
   */
  label: string;
  /** The hint under the button. */
  hint?: string;
  /** The icon of the destructive button. */
  icon?: ReactNode;
  /**
   * The removal.
   *
   * A removal is not a patch, so it is not the form's Apply: it has its own
   * request and its own confirmation. The promise answers true when the rows
   * are gone; the surface then closes.
   */
  onDelete: (ids: string[]) => boolean | Promise<boolean>;
}

export type BulkActionDescriptor = BulkSetAction | BulkDeleteAction;

/**
 * The payload of the touched fields.
 *
 * The untouched and the invalid are absent: a field the reader did
 * not touch keeps its value, and a field the reader has to fix is
 * never sent.
 */
export function bulkPayload(drafts: Record<string, BulkFieldDraft>): BulkPayload {
  const payload: BulkPayload = {};
  for (const [id, draft] of Object.entries(drafts)) {
    if (draft.kind === "set") payload[id] = draft.value;
  }
  return payload;
}

/** True when one of the drafts carries a value the reader has to fix. */
export function bulkDraftsHaveError(drafts: Record<string, BulkFieldDraft>): boolean {
  return Object.values(drafts).some((draft) => draft.kind === "invalid");
}
