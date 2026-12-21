# Plan for t-axbym0, rework round 1: one generic BulkBar, and a form instead of a wizard

Task: t-axbym0, bulk actions on the projects page (first action: change status).
Repo: genesis-productivity. Branch: `se/t-axbym0-projects-bulk-actions`.
Worktree: `/home/gentran/Documents/worktrees/t-axbym0-projects-bulk-actions/genesis-productivity`.
Rework feedback: journal `j-f6pnq9` (2026-12-21, round 1).

This plan is the plan of record for the rework, and it replaces the plan
the first draft of ADR-050 carried. The gate decisions at the bottom
are the ones the human took; they override the recommendations of the
plan.

## What the human rejected, and what replaces it

| Rejected | Replaced by |
|---|---|
| The step wizard (menu, then a step, then a back arrow) | One surface, a form, one Apply |
| The session-key remount of the surface | The bar resets its own draft when the surface closes |
| The `renderSurface` factory prop | The `actions` array of descriptors |
| The `BulkSurface` chrome component | The surface markup lives inside `BulkBar.tsx` |
| The off-page count computed inside the bar | The caller counts and passes `offPageCount` |
| The subtitle duplicated between the bar and the sheet | The bar says the count; the surface says "Bulk actions" |
| A separate surface component the caller must know about | The caller renders `<BulkBar ... />` and nothing else |

What stays: the two layouts of the bar, the "Show" popover, the clear button, the
batch routes (one request per bulk action), the toast that names the refused row,
and the selection that survives a refusal.

## 1. The descriptor contract

New file: `webui/src/components/bulk/bulk-action.ts`. It is types plus pure
helpers, no React (the frontend conventions put the pure helpers in the leaf
layer; `components/bulk/bulk-summary.ts` is the precedent).

```ts
/**
 * The bulk action contract.
 *
 * The bar knows nothing about tasks or projects. The caller hands it a list
 * of action descriptors, and the bar renders them: the fast ones on the bar,
 * the others in the form behind the Actions button.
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
 * A null is not "leave unchanged": it is "clear". The field the reader did
 * not touch is not in the payload at all, so it keeps its value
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
   * Its control sits on the bar and applies at once: no Apply, no surface.
   * The field is still in the form, because the phone's bar has two rows
   * and the form is the only way in there (see the open decisions).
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
  /** The label of the destructive button. */
  label: string;
  /** The hint under the label. */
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
```

Pure helpers in the same file:

```ts
/** The payload of the touched fields. The untouched and the invalid are absent. */
export function bulkPayload(drafts: Record<string, BulkFieldDraft>): BulkPayload;

/** True when one of the drafts carries a value the reader has to fix. */
export function bulkDraftsHaveError(drafts: Record<string, BulkFieldDraft>): boolean;
```

### How a compound action sends its payload

The payload is flat and keyed by the field id. A compound action (several
fields) contributes several entries, and the caller merges them into one
patch. So the appointment sends its start and its duration together, in one
entry:

```ts
{ appointment: { kind: "appointment", value: { start: "2026-12-08T09:30.000Z", durationMinutes: 30 } } }
```

and the caller turns it into two wire keys (`scheduled_start`,
`duration_minutes`) in the same item. One Apply, one request, one patch per
row.

### How "unset" is expressed

- The reader never touched the field: the field id is **absent** from the
  payload. The caller leaves the wire key out of the patch. "Leave unchanged".
- The reader chose the explicit unset (the project field's "No project"):
  the value is `null`. The caller sends `project_id: null`. "Clear".
- The reader pressed the clear button on a date field: the value is `null`.
  The caller sends `hard_deadline_date: null`.

The two are different states and the payload says which one it is. A `null`
never means "leave unchanged" (ADR-038, convention P).

### Why the payload is keyed by the field id and not by the wire key

The bar stays entity-agnostic: it does not know that a deadline is
`hard_deadline_date` and an assigned date is `assigned_date`. The caller owns
that mapping, in its own pure builder, where it is unit tested without a
browser. The field ids are the caller's names for its fields ("status",
"project", "deadline", "assigned-date", "appointment").

## 2. The BulkBar component

One file: `webui/src/components/bulk/BulkBar.tsx`. It draws the bar, the
surface and the fields. The field widgets live next door in
`webui/src/components/bulk/BulkField.tsx`, because they are React and the
contract file is not.

### The props

```tsx
export interface BulkBarProps {
  /** The selected row ids. The count comes from them. */
  selectedIds: ReadonlySet<string>;
  /** The selected rows, named in the "Show" popover. */
  items: BulkBarItem[];
  /** The ids of the rows on the current page. The bar marks the rows that are not. */
  visibleIds: ReadonlySet<string>;
  /** The number of the selected rows that are not on the current page. The caller counts them. */
  offPageCount: number;
  /** The noun of the rows: "task" or "project". The old prop was "noun". */
  entityName: string;
  /** The actions the bar offers. */
  actions: BulkActionDescriptor[];
  /**
   * The form's Apply, and the fast action's immediate apply.
   *
   * One call, one request for the whole selection. The promise answers true
   * when the change was applied: the surface closes and the selection is
   * cleared. It answers false when the write was refused: the surface stays
   * open, the draft stays, and the selection stays.
   */
  onApply: (payload: BulkPayload, ids: string[]) => boolean | Promise<boolean>;
  /** The selection is cleared. */
  onClear: () => void;
}
```

The caller's render is exactly one line of component and nothing else:

```tsx
<BulkBar
  actions={TASK_ACTIONS}
  selectedIds={selectedIds}
  items={items}
  visibleIds={visibleIds}
  offPageCount={offPageCount}
  entityName="task"
  onApply={apply}
  onClear={onClear}
/>
```

No factory, no render prop, no surface component.

### The two layouts

Desktop, one row:

```
3 selected | 1 not on this page | [Show] | [Set status ▾] | [Actions] | [Clear]
```

- The count comes from `selectedIds.size`.
- The off-page count is `offPageCount`, printed as it is. The bar does not
  compute it: some selected rows may not be readable, so only the caller
  knows the true number.
- The fast controls sit between "Show" and "Actions".
- The bar sits over the content column, not over the rail (as today).

Phone, two rows:

```
row 1: 3 selected | 1 not on this page | [Show] | [Clear]
row 2: [Actions                     ] (full width, 48px)
```

- The fast controls are not on the phone's bar: the two rows are full. The
  phone reaches every action through the form. This is why the form carries
  the fields of the fast actions too (open decision 1).
- Nothing of the bar is behind a horizontal scroller (the test stays).

The bar keeps `data-bulk-layout="desktop" | "phone"`, the "Show" popover, the
"(not on this page)" marker per row, the "N of the selected tasks could not be
read" note, and the rule that the phone's navigation bar steps aside while a
selection is up.

### The fast actions on the bar

A fast action renders **its single field's control** on the desktop row, with
no Apply button:

- the control is the same widget the form uses, without the hint and without
  the clear button;
- the control carries the action's label ("Set the status"), so the reader
  knows what it does. A `Select` shows it as its placeholder. A native date
  input cannot take a placeholder, so the fast copy of a date is a **trigger**
  instead: a button of the same shape as the select, which says the action's
  label until a day is picked and the picked day itself after that. The click
  opens the native picker, and the browser draws that picker from a native
  date input; the input sits in a popover, so it is there for the browsers
  that have no picker to show. The trigger keeps its own accessible name;
- picking a value applies it **immediately**: the bar builds a one-field
  payload and calls `onApply(payload, ids)`;
- the control resets to its placeholder afterwards, so the same value can be
  picked again;
- the control is disabled while the apply is in flight;
- the aria-label is derived: `Set the <field label> of the selected <entity
  name>s`, so the desktop keeps "Set the status of the selected tasks".

The fast action applies alone: its payload carries only its own field, never
the form's draft.

### The Actions button and the form

The Actions button opens the surface: a bottom sheet on the phone, a centred
dialog on the desktop. The surface is **a form**, not a wizard:

```
Bulk actions
-------------------------------------------
Status            [ Needs action        ▾ ]
                  Where the task stands.

Project           [ No project          ▾ ]
                  The project the task belongs to, or none.

Deadline          [ 2026-12-08   ][ X ]
                  The end of the day the task is due.

Assigned date     [              ][ X ]
                  The day you want to work on the task.

Appointment       [ 2026-12-08T09:30     ]
                  Turns the task into a calendar appointment.
Duration (minutes)[ 30                   ]
                  How long it takes, in minutes.

-------------------------------------------
[ Delete the 3 tasks ]   (destructive)
-------------------------------------------
[ Cancel ]                  [ Apply to 3 tasks ]
```

- The title is "Bulk actions". The count is not repeated here: the bar says
  "3 selected", and the surface does not repeat it as a subtitle.
- The form is a flat list of fields, in the order the caller listed them.
  There is no group title: the field's own label says what the field is, and
  its own hint says what the field is about. A group title would say the same
  thing twice, and the reader has to read it twice.
- Every field is a proper shadcn field: a `Select` for the status and the
  project, an `Input` of type `date` for the days, an `Input` of type
  `datetime-local` plus a number `Input` for the appointment. Each field has
  its label, its hint and its error.
- The date field has a clear button (an X), next to the input. It is the only
  thing that produces the explicit null.
- The project field's select carries an explicit unset option ("No project"),
  next to the projects. It is not "leave unchanged": picking it sends null.
- The form is a `<form>` element and the Apply button is its submit button.
- The footer: Cancel (outline) and Apply (default). The Apply label names the
  reach: "Apply to 3 tasks".
- The Apply is disabled when nothing was touched, or when a field carries an
  error the reader has to fix.
- There is no menu, no step and no back arrow.

### The single Apply

1. The reader presses Apply.
2. The bar collects the drafts of every field of every set action into one
   payload (the untouched and the invalid are absent).
3. The bar calls `onApply(payload, ids)` with the ids of the whole selection,
   including the rows that are not on the current page.
4. The promise answers true: the surface closes, the draft is reset, the
   selection is cleared (`onClear`).
5. The promise answers false: the surface stays open, the draft stays, the
   selection stays. The caller has already said what was refused (the toast).

One Apply, one request, one patch per row: the caller merges the payload into
one patch and sends one batch request.

### The delete

The delete action is the destructive zone at the bottom of the form:

- the button reads "Delete the 3 tasks" (the action's label plus the count).
- pressing it opens the app's one destructive confirmation
  (`components/ConfirmDialog.tsx`): the title names the count, the body says
  that it cannot be undone.
- confirming calls the delete descriptor's `onDelete(ids)`: one request
  (`DELETE /api/v1/productivity/tasks/batch`), the rows are gone.
- when the promise answers true, the surface closes (the items are already
  gone) and the selection is cleared.
- when it answers false, the surface stays open and the refusal is said in the
  toast.

## 3. What happens to the files

| File | What happens |
|---|---|
| `webui/src/components/bulk/bulk-action.ts` | **New.** The descriptor contract, the field kinds, the value types, the payload, the pure helpers. |
| `webui/src/components/bulk/BulkBar.tsx` | **Rewritten.** The bar, the two layouts, the fast controls, the surface (the form), the single Apply, the delete confirmation. No `renderSurface`, no session key, no off-page computation. |
| `webui/src/components/bulk/BulkField.tsx` | **New.** `BulkFieldControl` (the bare widget by kind) and `BulkFieldGroup` (label, hint, control, error). |
| `webui/src/components/bulk/BulkSurface.tsx` | **Deleted.** The chrome component is rejected. The surface markup lives in `BulkBar.tsx`. |
| `webui/src/components/bulk/BulkActionList.tsx` | **Deleted.** The menu and the choice rows go with the wizard. The form uses the shadcn `Select`, `Input` and `Label`. |
| `webui/src/components/bulk/bulk-summary.ts` | **Kept.** `summarizeBatch` is the shared wording of the outcome. |
| `webui/src/components/tasks/task-bulk.ts` | **Rewritten.** The action descriptors of the tasks, and the pure builder `taskPatch(payload): TaskUpdateBody`. The old builders (`buildStatusItems`, `buildAssignProjectItems`, `buildUnassignProjectItems`, `buildDateItems`, `buildDeleteBody`) and the old draft model (`BulkDateDrafts`, `BulkDateState`, `parseBulkDateDraft`) go: the drafts are the shared ones now. |
| `webui/src/components/tasks/TaskBulkBar.tsx` | **Rewritten.** It becomes the caller: the descriptors, the two mutations, the toast, the apply. It renders `<BulkBar ... />` and nothing else. |
| `webui/src/components/tasks/TaskBulkSheet.tsx` | **Deleted.** The wizard is rejected. |
| `webui/src/components/tasks/TaskBulkDates.tsx` | **Deleted.** The date field is the shared one, and it serves the tasks and the projects. |
| `webui/src/components/projects/project-bulk.ts` | **Rewritten.** The action descriptors of the projects and the pure builder `projectPatch(payload): ProjectUpdateBody`. |
| `webui/src/components/projects/ProjectBulkBar.tsx` | **Rewritten.** The caller, like the task one. |
| `webui/src/components/projects/ProjectBulkSheet.tsx` | **Deleted.** |
| `webui/src/components/tasks/TaskTable.tsx`, `webui/src/components/projects/ProjectTable.tsx` | **Touched.** The `actions` prop (the list of action ids) is dropped: the caller defines the action set. The bar's props change (`offPageCount`). |
| `webui/src/routes/dashboard.tsx` | **Touched.** The `TaskBulkBar`'s props change. |
| `webui/src/components/MobileBar.test.tsx` | **Touched.** The `TaskBulkBar`'s props change. |
| `src/genesis/api/routers/productivity.py`, `src/genesis/api/schemas.py` | **Untouched.** The batch routes already carry every field the task actions need: `status`, `project_id`, `assigned_date`, `hard_deadline_date`, `scheduled_start`, `duration_minutes`. |
| `webui/src/api/mutations.ts`, `webui/src/api/types.ts` | **Untouched.** `useBatchUpdateTasks`, `useBatchDeleteTasks` and `useBatchUpdateProjects` stay as they are. |
| `tools/screenshot-bulk.mjs` | **Touched.** The harness looks for `[data-bulk-action-list]`, which is gone. It must look at the form (`[data-bulk-form]`) and its fields. |
| `docs/adr/adr-050-the-bulk-action-surface-is-shared.md` | **Rewritten.** The decision changes: the descriptor contract, the form, no wizard. It is still `Proposed`, so it is amended in place and not superseded (open decision 6). |
| `docs/plans/adr-050-the-bulk-action-surface-is-shared.md` | **Rewritten** to match this plan. |

### The old "unassign the project" action

It disappears as an action of its own: the project field's explicit unset
option covers it, and it sends the same `project_id: null`. The task action
set loses one row and gains an option.

## 4. The action sets

### The tasks (the six actions the human named)

| Action | `type` | fields | fast | the payload | the wire (one item) |
|---|---|---|---|---|---|
| Set the status | `status` | `[{ id: "status", kind: "status", label: "Status", options: TASK_STATUSES }]` | yes (desktop) | `{ status: { kind: "status", value: "completed" } }` | `status: "completed"` |
| Set the project | `project` | `[{ id: "project", kind: "project", label: "Project", options: the projects }]` | no | `{ project: { kind: "project", value: "p-1" } }` or `{ project: { kind: "project", value: null } }` | `project_id: "p-1"` or `project_id: null` |
| Set the deadline | `date` | `[{ id: "deadline", kind: "date", label: "Deadline" }]` | no | `{ deadline: { kind: "date", value: "2026-12-08" } }` or `value: null` | `hard_deadline_date: "2026-12-08"` or `null` |
| Set the assigned date | `date` | `[{ id: "assigned-date", kind: "date", label: "Assigned date" }]` | no | `{ "assigned-date": { kind: "date", value: "2026-12-08" } }` | `assigned_date: "2026-12-08"` |
| Set the appointment | `datetime-duration` | `[{ id: "appointment", kind: "datetime-duration", label: "Appointment" }]` | no | `{ appointment: { kind: "appointment", value: { start: "<UTC instant>", durationMinutes: 30 } } }` | `scheduled_start` + `duration_minutes` |
| Delete the tasks | `delete` | none | - | - | `DELETE /tasks/batch` with the uids |

Notes:

- The deadline is the **day** form (`hard_deadline_date`), never
  `hard_deadline`. The appointment's start is a **UTC instant** on the wire
  and a local datetime in the input; the shared helpers
  (`webui/src/lib/datetime.ts`) do the parsing, as they do for the inline
  cell editors.
- The project action is never fast: an unset in a one-click control is one
  stray tap away.
- The task action set is the whole set: the tasks page offers all six.

### The projects

| Action | `type` | fields | fast | the wire |
|---|---|---|---|---|
| Set the status | `status` | `[{ id: "status", kind: "status", label: "Status", options: PROJECT_STATUSES }]` | yes (desktop) | `status` |
| Set the deadline | `date` | `[{ id: "deadline", kind: "date", label: "Deadline" }]` | no | `deadline` (the project's key) |

- The date field is the same field the tasks use: the archetype is shared.
- The project status keeps the cascade to the open tasks (ADR-022) and the
  activity event (ADR-048): the batch route is the same facade call the
  single write is.
- The projects page has **no delete**: there is no `DELETE /projects/batch`
  route. Adding one is API work outside this rework (open decision 3).

## 5. The QA plan

### The gate

```
make webui-typecheck
make webui-lint
make webui-test
make check          # the Python gate and the SPA gate
```

The Python gate must not move: the API is untouched, so `make test` is a
check that the contract did not shift.

### The tests that change

| Test file | What happens |
|---|---|
| `webui/src/components/bulk/BulkBar.test.tsx` | **New.** The shared component's contract. |
| `webui/src/components/bulk/bulk-action.test.ts` | **New.** The pure helpers: the payload of the drafts, the error. |
| `webui/src/components/tasks/task-bulk.test.ts` | **Rewritten.** The patch builder, not the old item builders. |
| `webui/src/components/tasks/TaskBulkBar.test.tsx` | **Rewritten.** The caller's behaviour. |
| `webui/src/components/tasks/TaskBulkSheet.test.tsx` | **Deleted.** |
| `webui/src/components/projects/project-bulk.test.ts` | **Rewritten.** The project's patch builder. |
| `webui/src/components/projects/ProjectBulkBar.test.tsx` | **Rewritten.** |
| `webui/src/components/projects/ProjectBulkSheet.test.tsx` | **Deleted.** |
| `webui/src/components/MobileBar.test.tsx` | **Updated.** The props. |

### What the new tests pin

The shared bar (`BulkBar.test.tsx`):

1. The two layouts: the desktop is one row, the phone is two rows, and the
   phone's bar has no inline fast control.
2. The fast action applies immediately, with one request for the whole
   selection, and no Apply button anywhere.
3. The surface is a form: a `<form>` with one submit button, and no menu
   (`[data-bulk-action-list]` is absent) and no back arrow.
4. The Apply is disabled when nothing was touched.
5. One Apply, one call: the payload carries the fields of **every** action
   that was touched, and the untouched ones are absent.
6. The bar does not compute the off-page count: it prints the
   `offPageCount` it is given, even when `visibleIds` says otherwise.
7. The delete asks first, then closes the surface and clears the selection.
8. A refusal keeps the surface open and keeps the selection.

The caller's builders (`task-bulk.test.ts`, `project-bulk.test.ts`):

9. The patch of a touched field; the untouched field is **absent** from the
   patch (no `clear_*` key ever).
10. The unset project sends `project_id: null`, not "leave unchanged".
11. The cleared date sends `hard_deadline_date: null`.
12. The deadline is the day form (`hard_deadline_date`), never
    `hard_deadline`.
13. The appointment sends `scheduled_start` and `duration_minutes` together.
14. One item per selected uid.

The caller's component (`TaskBulkBar.test.tsx`, `ProjectBulkBar.test.tsx`):

15. The status fast path sends one `PATCH /tasks/batch` (or
    `/projects/batch`) with one item per selected uid.
16. The form's Apply sends one request with the merged patch: the status and
    the deadline in one body.
17. The refusal: the toast names the refused row, the surface stays open, the
    selection stays.

### The browser

```
make dev-up
make dev-info
make webui-shot-bulk ROUTE=/tasks
make webui-shot ROUTE=/projects WIDTHS=390,1440
make webui-probe
make dev-reset
make dev-down
```

- The pictures at 390, 768, 1024, 1280 and 1440: the bar, the surface with
  the form, the form at the top and scrolled to the delete button.
- Drive the interaction, do not infer it from a picture: select two rows on
  the phone, open Actions, set a status and a deadline, press Apply once, and
  check that **one** request went out with both fields, that the toast says
  how many were applied, and that the selection is cleared.
- Drive the delete: the confirmation, then the close.
- The harness (`tools/screenshot-bulk.mjs`) must find the new surface: the
  form (`[data-bulk-form]`), its fields (`[data-bulk-field]`) and the delete
  button.
- Reset the data when the run wrote to it, and stop the instance at the end.

## 6. The open decisions

The human decides these. The plan does not decide them.

1. **The fast action and the form.** The human wrote that a fast action has
   "no Apply button, no surface". The phone's bar has two rows and no room
   for an inline control, so a fast action that is not in the form is
   unreachable on the phone, and the mobile-first rule says a breakpoint
   never removes a capability. Recommendation: the fast action's field is in
   the form too (as it is today: the desktop has the inline select and the
   sheet has the status step), and the fast flag only adds the inline copy
   on the desktop. Alternative: the status is not fast at all, and every
   action lives in the form.
2. **Which actions are fast.** Recommendation: only "set status", and only on
   the desktop. The project action is never fast (the unset is one stray tap
   away). The deadline, the assigned date and the appointment are never fast.
3. **The projects page's action set.** Status only (the scope of the task),
   or status and deadline (the API already carries the deadline)? And the
   delete: the projects page has no batch delete route. Recommendation: status
   and deadline now; the delete waits for a `DELETE /projects/batch` route.
4. **The type discriminator's vocabulary.** The plan uses the archetype names
   the human listed (`status | project | date | datetime-duration | delete`),
   so the type and the field kind come from one list. Alternative: a coarser
   `set | delete` type, with the archetype living only on the field kind.
   Recommendation: the archetype names.
5. **The payload's key.** The field id (the plan) or the wire key on the
   field descriptor (`{ hard_deadline_date: "2026-12-08" }`). Recommendation:
   the field id, so the bar stays entity-agnostic and the wire mapping lives
   in the caller's tested builder.
6. **ADR-050.** The ADR is `Proposed` and lives in this branch, so the
   recommendation is to amend it in place (it was never accepted, and a new
   ADR would record a decision nobody made). The alternative is to supersede
   it with a new number.
7. **The delete's confirmation.** The app's one `ConfirmDialog` (a dialog
   over the sheet on the phone) or an inline confirmation inside the surface
   ("Delete 3 tasks? [Cancel] [Delete]"). Recommendation: `ConfirmDialog`,
   because it is the house rule for every destructive action.
8. **The appointment's clear.** Recommendation: yes, the same three states as
   the date field: a cleared appointment sends `scheduled_start: null` and
   `duration_minutes: null`. Alternative: the appointment has no clear in
   this rework.
9. **The selection after a successful apply.** Recommendation: cleared, as
   today (the bar calls `onClear` when the promise answers true).

## 7. The order of the work

1. The ADR and this plan, amended and approved.
2. `components/bulk/bulk-action.ts` (the contract) and its test.
3. `components/bulk/BulkField.tsx` and `components/bulk/BulkBar.tsx` (the bar,
   the form, the fields) and `BulkBar.test.tsx`.
4. The tasks side: `task-bulk.ts`, `TaskBulkBar.tsx`, the tests.
5. The projects side: `project-bulk.ts`, `ProjectBulkBar.tsx`, the tests.
6. The tables, the dashboard and the mobile bar test: the props.
7. The harness (`tools/screenshot-bulk.mjs`).
8. The gate, the browser, the pictures.

## Gate decisions (Gen, 2026-12-21, journal j-5g195i) — these override the plan's recommendations

1. Fast action and the form: the fast action's field is in the form too; the fast flag only adds the inline copy on the desktop. (Agreed.)
2. Which actions are fast: **set status AND set assigned date are fast** (desktop). The project action is never fast. Deadline and appointment are never fast. (This deviates from the plan's status-only recommendation.)
3. The projects page's action set: **status and deadline**. Delete left alone for now (no DELETE /projects/batch route).
4. Type vocabulary: the archetype names (status | project | date | datetime-duration | delete). Approved.
5. Payload key: the field id. Approved.
6. ADR-050: amend in place. Approved.
7. Delete confirmation: the house ConfirmDialog. Approved.
8. Appointment clear: yes, a cleared appointment sends scheduled_start: null and duration_minutes: null. Approved.
9. Selection after a successful apply: cleared. Approved.

## Review round 2 (Gen, 2026-12-21, journal j-v0oms2) — the form and the fast labels

The rework was implemented and reviewed. Two things came back:

1. **The form has no group title.** The form showed a title per action ("Set
   the status", "Set the project", ...) and a description line under it, and
   then the field's own label ("Status") and its own hint. The title says
   what the field's label already says, and the reader reads both. The
   group title and its description line are gone: the form is a flat list of
   fields, each with its own label and its own hint. The set action carries
   no hint any more; the hint belongs to the field.
2. **The fast controls carry labels.** The fast status is a `Select` and
   shows "Set the status" as its placeholder. The fast assigned date is a
   native date input, and a native date input cannot take a placeholder: the
   browser shows its own "mm/dd/yyyy", which says nothing about what the
   control does. The label is drawn over the input instead, it goes away when
   a date is picked, the input keeps its accessible name, and the click that
   lands on the drawn label opens the native picker. (Round 3 replaced this
   one: see below.)

What the tests pin after this round:

- the form has no group title, and every field shows its own hint;
- the fast date control shows the action's label and keeps its accessible
  name, and it applies at once, like the fast status;
- every field of every action set carries a hint (`task-bulk.test.ts`,
  `project-bulk.test.ts`).

## Review round 3 (Gen, 2026-12-21, journal j-t3n0ff) — the fast date control is a trigger

The fast date control drew its label over the native date input (the
`FastLabel` overlay) and opened the picker with `showPicker()` on the click.
Three things came back:

1. **A label drawn over an input is a label pretending to be a placeholder.**
   It covers the browser's own text, it is a second mechanism for one job,
   and it goes away when a value is picked.
2. **The `showPicker()` workaround is fragile.** It is a call the browser may
   refuse, and it was carrying the whole interaction.

What replaced it:

- the fast copy of a date is a **trigger**: a button of the same shape as the
  fast status select (a bordered box, the bar's height, the same placeholder
  styling). It says the action's label ("Set the assigned date") until a day
  is picked, and the picked day ("2026-12-08") after that;
- the click opens the native picker. The browser draws that picker from a
  native date input, and the input sits in a popover: the browser opens the
  picker when it can, and a browser that cannot still shows the input, so the
  day can be picked by hand;
- the trigger keeps the accessible name it always had ("Set the assigned date
  of the selected tasks"), and it has no clear button, like every fast
  control;
- picking a day applies at once (a one-field payload), and the trigger goes
  back to its label, so the same day can be picked again.

What stays: the form's date fields (the day input with the clear button), the
fast status select, and the appointment's fast copy (a datetime-local, out of
scope).

What the tests pin after this round:

- the fast date control is a button that says the action's label, and there is
  no date input in the bar: no label is drawn over one;
- the click opens the popover with the native date input;
- picking a day applies at once, and the trigger shows the picked day and
  then goes back to its label (`BulkBar.test.tsx`).
