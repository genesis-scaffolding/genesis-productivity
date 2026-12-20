# 050. The bulk action surface is shared, and a bulk action is one request

## Context

The tasks page has a bulk action pattern: tap a row to select it,
tap more rows to extend the selection, and a bar fixed to the bottom
of the screen offers the actions. The bar has two layouts (one row
with an inline fast path on the desktop, two rows and an action
surface on the phone), and the surface is a bottom sheet on the phone
and a centred dialog on the desktop. The pattern is implemented in
three places:

- `webui/src/components/tasks/TaskBulkBar.tsx` — the bar;
- `webui/src/components/tasks/TaskBulkSheet.tsx` — the surface;
- `webui/src/components/tasks/task-bulk.ts` — the action ids and the
  pure payload builders.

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
   keeps its actions (status, assign a project, dates, unassign,
   delete) and the project list gets its own (status first).

The second is what the rest of the SPA already does. `ListTable` is
"not a task list and not a project list", `DataTable` owns the
mechanics of every list, `rowActionsColumn` owns the row's menu, and
`useMediaQuery` owns the placement decision. The bulk bar being the
one task-specific copy of a generic idea is the odd one out.

The backend has the same shape. The tasks page sends one request for
the whole selection: `PATCH /api/v1/productivity/tasks/batch`. ADR-036
decided that route because the agent CLI used to loop over the items
with one request each, and the loop was slow. The projects API has
no batch route: `PATCH /api/v1/productivity/projects/{uid}` is the
only write. A bulk action on the projects page therefore has no route
to call, and the browser would have to send one request per selected
project - the loop ADR-036 removed, back again, in the browser and
over HTTP.

## Decision

We will make the bulk action pattern a shared component, and we will
send every bulk action as one request to the API.

### 1. One surface, many lists

The bar and the action surface move to `webui/src/components/bulk/`,
and they know nothing about tasks or projects:

- `BulkBar.tsx` owns the two layouts, the count, the "not on this
  page" count, the list of the selected rows, the clear button and
  the session counter that remounts the surface;
- `BulkSurface.tsx` owns the placement (a bottom sheet on the phone, a
  centred dialog on the desktop), the header, the scrolling body and
  the footer;
- `BulkActionList.tsx` owns the menu of the actions: a full-width row
  of 48 pixels per action, never behind a scroller.

A list supplies three things:

- the **action registry**: the actions it offers, each with an id, a
  label, a hint and an icon;
- the **payload builder** of each action: a pure function from the
  selection to the request body, unit tested without a browser;
- the **choice**: what the surface reports when the reader applies an
  action.

The task list keeps `components/tasks/task-bulk.ts` and
`TaskBulkSheet.tsx`; the project list gets `components/projects/
project-bulk.ts` and `ProjectBulkSheet.tsx`. Both render the shared
bar and the shared surface.

### 2. The menu of a surface is data; the step bodies are the list's own

The **menu** of a surface is generated from the action registry: an
entry is an id, a label, a hint and an icon, and the shared
`BulkActionList` draws the rows. A new action is a registry entry
and a payload builder; it is not a new bar and it is not a new
surface.

The **step behind an action** is the list's own code, and it stays
there for now. The shapes a step takes are known:

- a **choice**: a list of options the reader picks one of (the
  status, a project, a tag);
- a **confirmation**: a sentence and an apply button (the delete);
- a **custom body**: the list renders the body itself (the task
  dates panel).

The shared surface offers the three shapes as building blocks - the
choice rows, the action rows and a slot for a body the list renders
- and a surface composes them in its own step code. Making the
step bodies themselves a data structure is a later change, and it is
not needed for the next action: the shape is already there.

### 3. One action, one request

A bulk action is one request for the whole selection, and the request
carries every selected row, including the ones that are not on the
current page. The API is the single implementation of the domain
rules, so the batch lives there and not in the browser.

Every entity that offers a bulk write has a batch route, on the
model of `PATCH /api/v1/productivity/tasks/batch` (ADR-036 section
5): the items are applied in order, the first failing item stops the
batch and is reported, the items applied before it stay applied, and
the batch is not atomic.

### 4. The batch route is declared before the row route

A literal path declared after a `{uid}` path is read as the uid of a
row named "batch" (ADR-038, the route-ordering rule). Every batch
route is declared before the route it would shadow.

## Status

Proposed

## Consequences

Positive:

- One implementation of the bulk pattern. The two layouts, the
  placements, the 48 pixel targets, the wording of the counts and the
  session reset of the surface are decided once.
- The next bulk action is small. A status action on the projects page
  is a registry entry and a payload builder; the next one after that
  is the same.
- The bar and the surface are testable once, for every list.
- One request per bulk action, on the projects page as on the tasks
  page. The browser does not loop.
- The batch route is on the API, so the agent extension can use it too
  (ADR-036's reason for the task batch).

Negative:

- The tasks page is touched. The extraction is a move, and the task
  tests (`TaskBulkBar.test.tsx`, `TaskBulkSheet.test.tsx`,
  `task-bulk.test.ts`) are the net under it, but the change is not
  free.
- The shared surface is a piece of abstraction. It pays for itself
  when the second list uses it, and the projects page is the second
  list.
- A batch route is a public contract. Once the agent extension knows
  about `PATCH /api/v1/productivity/projects/batch`, it is there to
  stay.

Neutral:

- The selection stays where it is: local state in the list, or the
  caller's when a page draws more than one list.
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
