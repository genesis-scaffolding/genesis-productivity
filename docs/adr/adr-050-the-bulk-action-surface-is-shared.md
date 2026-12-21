# 050. The bulk action surface is shared, and a bulk action is one request

## Context

The tasks page has a bulk action pattern: tap a row to select it,
tap more rows to extend the selection, and a bar fixed to the bottom
of the screen offers the actions. The bar has two layouts (one row
with an inline fast path on the desktop, two rows and an action
surface on the phone), and the surface is a bottom sheet on the phone
and a centred dialog on the desktop.

The projects page has the same need and none of the machinery.
Changing a project's status today means: the row's menu, Edit, scroll
down in the dialog to the status field, choose, Save. One project at
a time. The projects page is a list of the same kind as the tasks
page, it is read the same way, and the reader will expect the same
gesture there.

Two ways to bring the pattern across:

1. **Copy it.** A second bar, a second surface and a second set of
   payload builders, named for the projects. The copy is about 350
   lines of layout, placement and wording, and it is a copy that will
   drift: the two layouts, the 48 pixel action rows, the "not on this
   page" count and the session reset of the surface are all decisions
   that must be made twice and kept in step.

2. **Share it.** One generic bar and one generic surface, and each
   list supplies what is specific to it: the actions it offers, the
   payload each action sends, and the words it uses. The task list
   keeps its actions (status, project, deadline, assigned date,
   appointment, delete) and the project list gets its own (status and
   deadline).

The second is what the rest of the SPA already does. `ListTable` is
"not a task list and not a project list", `DataTable` owns the
mechanics of every list, `rowActionsColumn` owns the row's menu, and
`useMediaQuery` owns the placement decision. The bulk bar being the
one task-specific copy of a generic idea is the odd one out.

The backend has the same shape. The tasks page sends one request for
the whole selection: `PATCH /api/v1/productivity/tasks/batch`. ADR-036
decided that route because the agent CLI used to loop over the items
with one request each, and the loop was slow. The projects API has a
batch route of its own now: `PATCH /api/v1/productivity/projects/batch`.
A bulk action is one request for the whole selection, and the browser
never loops.

The first cut of this decision put a **wizard** in the surface: a
menu of the actions, a step per action, a back arrow, and a step's
own apply. It was tried on the tasks page and it was rejected. The
reader has to walk into an action, come back out, and repeat it for
every field they want to change; the steps hide the other actions
while one of them is open; and the phone's surface is a sheet that
the reader has to scroll to find the apply. A bulk action is one
change to many rows, and the reader's intent is usually one payload
with several fields in it: a status and a deadline, a project and an
assigned date. The wizard asks for that intent one field at a time.

So the surface is a **form**: every action's fields are in it, one
apply sends them all, and the payload of the apply is the fields the
reader touched.

## Decision

We will make the bulk action pattern a shared component, and we will
send every bulk action as one request to the API.

### 1. One surface, many lists

The bar and the surface move to `webui/src/components/bulk/`, and
they know nothing about tasks or projects:

- `bulk-action.ts` owns the contract: the action descriptors, the
  field kinds, the value types, the payload and the two pure
  helpers that turn the drafts of a form into a payload;
- `BulkBar.tsx` owns the two layouts, the count, the "not on this
  page" count, the list of the selected rows, the clear button, the
  fast controls, the form and the delete confirmation;
- `BulkField.tsx` owns the field widgets: the select of the status
  and the project, the day input, the datetime input with its
  duration, and the clear button that sends the explicit null.

A list supplies three things:

- the **action descriptors**: the actions it offers, each with an id,
  a type, a label and its fields;
- the **payload builder**: a pure function from the payload to the
  request body, unit tested without a browser;
- the **apply**: the request, the toast and the refusal.

The caller renders `<BulkBar ... />` and nothing else: there is no
factory, no render prop and no surface component for the caller to
know about.

### 2. The surface is a form, not a wizard

The surface is one `<form>` with one Apply. There is no menu, no step
and no back arrow.

- The form is a flat list of fields, in the order the caller listed
  them. There is no group title: the field's own label says what the
  field is, and its own hint says what the field is about. A title
  above the group would say the same thing twice.
- Every field is a proper field: a label, a control, a hint and an
  error. The control is picked by the kind of the field: a `Select`
  for the status and the project, an `Input` of type `date` for a
  day, an `Input` of type `datetime-local` with a number input for
  the appointment.
- The Apply is disabled when nothing was touched, or when a field
  carries an error the reader has to fix.
- The Apply sends one request for the whole selection, including the
  rows that are not on the current page.

A **fast** action has its control on the desktop bar as well: the
reader picks a value and the change is applied at once, with no
Apply and no surface. The fast control is the same widget the form
uses, without the hint and without the clear button, and it is not on
the phone: the phone's bar has two rows and no room for it, and a
breakpoint never removes a capability. The fast action's field is in
the form too, so the phone reaches it.

The fast control carries the action's label ("Set the status"), so
the reader knows what it does. A `Select` shows it as its
placeholder. A native date input cannot take a placeholder, so the
fast copy of a date is a **trigger** instead: a button of the same
shape as the select, which says the action's label until a day is
picked and the picked day itself after that. The click opens the
native picker, and the browser draws that picker from a native date
input. The trigger keeps its own accessible name.

### 3. The payload is keyed by the field id, and the caller owns the wire

The bar is entity-agnostic: it does not know that a deadline is
`hard_deadline_date` and an assigned date is `assigned_date`. The
payload is a flat map keyed by the field id ("status", "project",
"deadline", "assigned-date", "appointment"), and the caller's pure
builder turns it into the wire body.

The three states of a field are three different things (ADR-038,
convention P):

- the reader did not touch the field: the field id is **absent** from
  the payload, and the wire key is absent from the patch. "Leave
  unchanged";
- the reader chose the explicit unset (the project field's "No
  project") or pressed the clear button: the value is `null`, and the
  wire key carries an explicit `null`. "Clear";
- the reader chose a value: the wire key carries the value.

A `null` never means "leave unchanged", and a `clear_*` flag is never
sent.

### 4. The delete asks first, and it is its own request

The delete is the destructive zone at the bottom of the form. It is
not a patch, so it is not the form's Apply: it has its own request
(`DELETE /api/v1/productivity/tasks/batch`) and it goes through the
house `ConfirmDialog`, the one confirmation every destructive action
in the SPA asks for.

The projects page has no delete: there is no
`DELETE /api/v1/productivity/projects/batch` route, and adding one is
API work of its own.

### 5. One action, one request

A bulk action is one request for the whole selection, and the request
carries every selected row, including the ones that are not on the
current page. The API is the single implementation of the domain
rules, so the batch lives there and not in the browser.

Every entity that offers a bulk write has a batch route, on the
model of `PATCH /api/v1/productivity/tasks/batch` (ADR-036 section
5): the items are applied in order, the first failing item stops the
batch and is reported, the items applied before it stay applied, and
the batch is not atomic. A refusal leaves the surface open, so the
reader can change the change and try again, and it leaves the
selection alone, so the refused row is still there to be looked at.

### 6. The batch route is declared before the row route

A literal path declared after a `{uid}` path is read as the uid of a
row named "batch" (ADR-038, the route-ordering rule). Every batch
route is declared before the route it would shadow.

## Status

Proposed

Amended in place on 2026-12-21 (the rework of the bulk surface, task
`t-axbym0`): the surface is a form and not a wizard, the payload is
keyed by the field id, and the fast action's field is in the form as
well. The decision was never accepted, so it is amended and not
superseded.

Amended in place on 2026-12-21 again (the review of the rework, task
`t-axbym0`, journal `j-v0oms2`): the form is a flat list of fields
with no group title, and the fast control carries the action's label
(a native date input cannot take a placeholder, so the label is drawn
over it).

Amended in place on 2026-12-21 again (the review of the rework, task
`t-axbym0`, journal `j-t3n0ff`): the fast copy of a date is a
trigger, not a native date input with a label drawn over it. A label
drawn over an input is a label pretending to be a placeholder, and
the `showPicker()` workaround that went with it was two mechanisms
doing one job. The trigger is a button of the same shape as the fast
select, and the native picker is the browser's own.

## Consequences

Positive:

- One implementation of the bulk pattern. The two layouts, the
  placements, the 48 pixel targets, the wording of the counts and the
  form are decided once.
- The next bulk action is small. A deadline action on the projects
  page is a descriptor and a patch builder; the next one after that is
  the same.
- The bar and the surface are testable once, for every list.
- One request per bulk action, on the projects page as on the tasks
  page. The browser does not loop.
- One apply for the fields the reader wants to change together, and
  one request that carries them all.
- The batch route is on the API, so the agent extension can use it too
  (ADR-036's reason for the task batch).

Negative:

- The tasks page is touched. The extraction is a move, and the task
  tests (`TaskBulkBar.test.tsx`, `task-bulk.test.ts`) are the net
  under it, but the change is not free.
- The shared surface is a piece of abstraction. It pays for itself
  when the second list uses it, and the projects page is the second
  list.
- A batch route is a public contract. Once the agent extension knows
  about `PATCH /api/v1/productivity/projects/batch`, it is there to
  stay.
- The fast control is one tap away from everything else, so it cannot
  carry a clear: the fast copy of a field has no clear button, and
  the project action is never fast for the same reason.

Neutral:

- The selection stays where it is: local state in the list, or the
  caller's when a page draws more than one list. A successful apply
  clears it.
- The project status change keeps its cascade to the project's open
  tasks (ADR-022). The bulk action is not a different rule, it is the
  same rule applied to many projects at once.
- The activity log of a project records the status change (ADR-048),
  one event per project, exactly as the single write does.

## References

- ADR-022: the cascade from a project's terminal status to its open
  tasks.
- ADR-034: the row-bound table widget.
- ADR-036: the href addressing and the task batch endpoint (section
  5).
- ADR-038: the API request conventions (convention P and the
  route-ordering rule).
- ADR-048: the activity events.
- `docs/webui-frontend-conventions.md`: where a piece of frontend code
  and a piece of state belong.
- `docs/webui-mobile-first.md`: the layout rules the bar and the
  surface follow.
