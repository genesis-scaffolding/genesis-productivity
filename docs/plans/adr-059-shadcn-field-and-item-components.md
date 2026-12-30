# Plan for adr-059: the forms are built from the shadcn Field components, and the list card is the shadcn Item

Task: t-3mp789-shadcn-audit. Repo: `genesis-productivity`, worktree
branch `se/t-3mp789-shadcn-audit`, synced with `origin/master` at
`3023b71` (fast-forward, no conflicts).

ADR: `docs/adr/adr-059-shadcn-field-and-item-components.md`
(Proposed).

Status: plan only. Nothing is implemented on this branch yet.

## 1. The goal

The SPA draws a lot of what shadcn already draws. This change makes
the app's own surfaces sit on the vendored shadcn components where
shadcn covers the need, and leaves the app's code where shadcn does
not.

Three concrete outcomes:

1. **One field shape.** The 82 hand-built label-and-control blocks
   become the shadcn `Field` family.
2. **One select, one checkbox.** The 8 native `<select>` elements
   become the vendored `Select`; the 4 native checkboxes become the
   vendored `Checkbox`.
3. **One card frame.** The data table's card and the calendar event
   are drawn on the shadcn `Item`.

The audit below says what each hand-built thing is, what shadcn
covers, and what the recommendation is.

## 2. The audit

### 2.1 The vendored layer today

25 primitives in `webui/src/components/ui/`:

`alert`, `badge`, `button`, `card`, `checkbox`, `combobox`, `dialog`,
`dropdown-menu`, `input`, `input-group`, `label`, `popover`,
`progress`, `radio-group`, `scroll-area`, `select`, `separator`,
`sheet`, `skeleton`, `table`, `tabs`, `textarea`, `toggle`,
`toggle-group`, `tooltip`.

The shadcn registry carries 65. The 40 that are not vendored and
matter to this audit are `field`, `item`, `empty`, `native-select`,
`breadcrumb`, `pagination`, `switch`, `spinner`, `accordion`,
`alert-dialog`, `avatar`, `button-group`, `calendar`, `chart`,
`command`, `context-menu`, `hover-card`, `input-otp`, `kbd`,
`menubar`, `navigation-menu`, `resizable`, `sidebar`, `slider`,
`sonner`, `toast`, and the rest.

### 2.2 The audit table

| # | What it is | Where | Hand-built? | shadcn equivalent | Recommendation |
|---|---|---|---|---|---|
| 1 | The label-and-control block | 20 files, 82 label sites (75 shadcn `<Label>` + 7 native `<label>`) | yes | **`field`** (`Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldContent`, `FieldTitle`) | **Replace.** One block, one file. |
| 2 | The native select | `TaskForm` x3, `SeriesFormDialog` x3, `ProjectFormDialog` x1, `TaskDetailPanel` x1 | yes | **`select`** (already vendored) | **Replace.** The other seven files already use it. |
| 3 | The native checkbox in a label | `TaskForm`, `ProjectFormDialog`, `SeriesFormDialog`, `LogSessionDialog` | yes | **`checkbox`** (vendored) + `Field orientation="horizontal"` | **Replace.** |
| 4 | The journals "New entry" button | `routes/journal.tsx` -> `components/MenuButton.tsx` | **no** | `dropdown-menu` (vendored) | **No change.** Already shadcn. See 2.3. |
| 5 | The data table's card | `components/table/DataTable.tsx`, `renderCard` | yes | **`item`** (not vendored) | **Replace the frame.** `Item` + `ItemContent` + `ItemActions`; keep the heading, the pills and the value grid. See 2.4. |
| 6 | The calendar event row | `components/CalendarEvent.tsx` | yes | **`item`** | **Replace.** The cleanest fit in the app. |
| 7 | The empty state | `components/EmptyState.tsx` | yes | **`empty`** (not vendored) | **Replace.** `docs/webui-shadcn.md` says "shadcn has no equivalent"; that line is out of date. |
| 8 | The search box's icon overlay | `components/filters/SearchField.tsx` | yes | **`input-group`** (vendored, one importer today) | **Replace.** `InputGroup` + `InputGroupAddon`. |
| 9 | The chip | `components/Pill.tsx` | yes | `badge` (vendored) | **Decide.** The `Badge` is `h-5`/`text-xs`; `Pill` has a `body` size. See 4. |
| 10 | The settings row | `components/ConfigField.tsx` | yes | none | **Keep.** ADR-047 pins a two-column row (facts left, control right). A `Field` is a label above a control. See 4. |
| 11 | The detail fact list | `components/detail/DetailProperties.tsx` | yes | none | **Keep.** A `<dl>` of facts. `Item` is a flex row and would lose the semantics. |
| 12 | The app's panel | 13 sites of `rounded-[var(--radius)] border border-line bg-panel` | yes | `card` (vendored, 8 importers) | **Out of scope.** `Card` is `rounded-xl` with a ring, not a border. One visual decision for the whole app, not an audit fix. See 6. |
| 13 | The tags input | `components/TagsInput.tsx` | yes | `combobox` / `command` | **Keep.** A different contract (controlled tags, a vocabulary, a keyboard model). The app's own `combobox.tsx` is a different component too. |
| 14 | The priority band buttons | `components/tasks/TaskForm.tsx` | yes | `toggle-group` (vendored) | **Decide.** `ToggleGroup type="single"` is the segmented control; the app has three round buttons. See 4. |
| 15 | The pager | `components/table/TablePagination.tsx` | yes | `pagination` | **Keep.** The pager is prev/next on the desktop and a server-side "load more" on the phone. |
| 16 | The breadcrumb | `components/Breadcrumbs.tsx` | yes | `breadcrumb` | **Keep.** Seven lines, no behaviour, nothing to gain. |
| 17 | The week strip, the stepper | `components/WeekStrip.tsx`, `OnboardingStepper.tsx` | yes | none | **Keep.** App-specific shapes. |
| 18 | The activity timeline rows | `components/ActivityTimeline.tsx` | yes | `item` (weak fit) | **Keep.** A two-column grid (`max-content 1fr`) with a kind badge; `Item` is a flex row and does not fit the grid. |
| 19 | The file input | `components/BackupPanel.tsx` | yes | none | **Keep.** A file input is a file input. |
| 20 | The six unused primitives | `alert`, `radio-group`, `scroll-area`, `separator`, `toggle`, `tooltip` | n/a | themselves | **Keep for now.** `separator` is used by `Field` once vendored; `tooltip` and `alert` have honest uses. The rest is backlog. |
| 21 | The toast | `providers/toast-provider.tsx` | yes | `sonner` | **Keep.** `docs/webui-shadcn.md` records the decision: `sonner` needs `next-themes`, a second theme provider. |
| 22 | The charts | `components/scorecard/*` | yes | `chart` | **Keep.** `recharts` is already a dependency and the charts are app-specific. |

### 2.3 Gen's candidate 2: the journals dropdown button

**Verified: there is nothing to replace.**

`webui/src/routes/journal.tsx` renders the "New entry" action as
`<MenuButton label="New entry" icon={<Plus/>} items={newEntryItems} />`.
`webui/src/components/MenuButton.tsx` is an application component
that wraps the vendored `DropdownMenu`, `DropdownMenuTrigger`,
`DropdownMenuContent` and `DropdownMenuItem` from
`webui/src/components/ui/dropdown-menu.tsx`.

So the journals page's dropdown is already the shadcn dropdown. The
`MenuButton` itself stays application code: it carries the
"items as data" contract (an id, a label, an icon and an action),
and the app uses it in two places (the journals page's "New entry"
menu and the focus page's "Start session" menu). Moving it into the
vendored layer would break the one-way import rule.

The audit found nothing else that is a hand-built dropdown: every
other menu in the app (`table/SortMenu.tsx`, `table/row-actions.tsx`,
`table/ViewingOptions.tsx`) uses the vendored `DropdownMenu` too.
The one hand-built popup in the app is the `TagsInput` suggestion
list, which is a listbox inside the field (item 13, keep).

### 2.4 Gen's candidate 3: the data table's card

**Verified: partially replaceable.**

`DataTable.renderCard` draws:

```
<div class="relative rounded-[var(--radius)] border border-line bg-panel p-3">
  <div class="flex gap-2">
    <div class="card-complete">  <Checkbox/>  </div>
    <div class="min-w-0 flex-1 space-y-2">
      <div class="flex items-start gap-2">
        <h3> the heading (a link, or inert while selecting) </h3>
        <div> the corner menu </div>
      </div>
      <div> the pills (the always-shown fields) </div>
      <p> the description </p>
      <div class="grid"> the label/value fields </div>
    </div>
  </div>
</div>
```

What the shadcn `Item` covers: the frame (the border, the radius,
the padding, the hover and the focus ring), the `ItemContent` column
and the `ItemActions` box for the corner menu. `Item variant="outline"`
is `border-border`, which is the app's `--line` through the token
map.

What the `Item` does not cover, and what stays the app's:

- the heading. `ItemTitle` is `text-sm` with `line-clamp-1`. The
  card's heading is the app's `text-lead font-semibold` and it must
  wrap (`DataTable.test.tsx`: "lets the card's heading wrap instead
  of running past the card"). `line-clamp-1` cannot be undone from a
  `className`: both are the same Tailwind utility family, so the
  winner is the one later in the stylesheet. **The card keeps its own
  `<h3>`.**
- the pills. They are the app's `Pill`, and the `Item` has no chip
  row.
- the label/value grid. The `Item` has no such shape.
- the selection surface: the tap that selects the row, the
  `data-selected` state, the `border-brand bg-brand/5` tint, the
  completion checkbox strip and the selected mark in the corner.
  These are the bulk-select gesture (ADR-050) and they stay.
- the `@container/card` container query and the `@md/card:grid-cols-2`
  rule for the value grid.

So: `Item` is the frame, the app's behaviour is on top of it. That
is the visual coherence Gen asked for, and it is not a drop-in.

The calendar event (`components/CalendarEvent.tsx`) is the clean
fit: a bordered box with a title and two lines of text is exactly
`Item` + `ItemContent` + `ItemTitle` + `ItemDescription`.

### 2.5 The numbers

| Measure | Count |
|---|---|
| Files with a hand-built label-and-control block | 20 |
| Label sites (75 shadcn `<Label>` + 7 native `<label>`) | 82 |
| Native `<select>` elements | 8 |
| Native `<input type="checkbox">` | 4 |
| Hand-built card frames to move onto `Item` | 2 |
| Hand-built empty states | 1 |
| Vendored primitives with no importer | 6 |
| Vendored primitives to add | 3 (`field`, `item`, `empty`) |
| New npm dependencies | 0 |

## 3. The approach

Six phases. Each phase is green on its own.

### Phase 0: vendor the components

```
npx shadcn@latest add field item empty
```

The CLI writes three files into `webui/src/components/ui/` and
rewrites `separator.tsx` (it adds the `"use client"` line and
nothing else). `label.tsx` is left alone (the CLI reports it as
identical). No npm dependency is added: `cn`,
`class-variance-authority` and `radix-ui` are already in
`package.json`, and `field` needs the vendored `label` and
`separator`.

The dry run on this branch says:

```
$ npx shadcn@latest add field item empty --dry-run -y
- Resolving items.
┌ shadcn add field, item, empty (dry run)
│
├ Files (5) +3 new, ~1 overwrite, =1 skip
│ + webui/src/components/ui/empty.tsx      create
│ = webui/src/components/ui/label.tsx      skip (identical)
│ ~ webui/src/components/ui/separator.tsx  overwrite
│ + webui/src/components/ui/field.tsx      create
│ + webui/src/components/ui/item.tsx       create
│
├ Dependencies (1)
│ + cn
│
⚠ 1 file will be overwritten.
│ 5 files, 1 dep
```

`cn` is already in `package.json`, so the one dependency is already
there. The `separator.tsx` overwrite is the `"use client"` line and
nothing else.

The three files are upstream code and are not hand-edited
(`docs/webui-shadcn.md`).

### Phase 1: the field family

One file at a time, in this order (smallest first, so the pattern is
settled before the big forms):

1. `components/filters/SearchField.tsx` (1 label) - and the
   `InputGroup` change at the same time.
2. `components/ProfileDocument.tsx` (1 label).
3. `components/ConfigField.tsx` (1 label) - **the label only**. The
   row keeps its two-column grid (ADR-047).
4. `components/BackgroundPicker.tsx` (2), `components/MusicPicker.tsx`
   (2).
5. `components/bulk/BulkField.tsx` (2) - `BulkFieldGroup` becomes a
   `Field` + `FieldLabel` + `FieldDescription` + `FieldError`. The
   `data-bulk-field` attribute stays on the element, and the
   `aria-labelledby` wiring between the label and the select stays.
6. `components/tasks/task-filter-controls.tsx` (2) - the deadline
   window.
7. `routes/login.tsx` (2).
8. `components/BackupPanel.tsx` (2).
9. `components/JournalEditor.tsx` (4).
10. `components/FocusStartDialog.tsx` (5),
    `components/LogSessionDialog.tsx` (5).
11. `components/ProjectFormDialog.tsx` (8).
12. `components/SeriesFormDialog.tsx` (10).
13. `components/ContactFormDialog.tsx` (15).
14. `components/tasks/TaskForm.tsx` (13) - the biggest one, because
    it also has the local `FieldGroup` helper (which becomes the
    vendored `FieldGroup` inside the app's bordered `<section>`) and
    the priority band buttons.

The shape of the change, every time:

```tsx
// before
<div className="space-y-1.5">
  <Label htmlFor="x">Title</Label>
  <Input id="x" ... />
</div>

// after
<Field>
  <FieldLabel htmlFor="x">Title</FieldLabel>
  <Input id="x" ... />
</Field>
```

Rules the conversion follows:

- The `id` and the `htmlFor` stay exactly as they are. The tests
  query by label text, and the ids are the app's contract with the
  probes.
- The `<Label>` becomes a `<FieldLabel>`. `FieldLabel` renders the
  vendored `Label`, so the markup is the same `<label>` element.
- The `space-y-1.5` wrapper disappears. `Field` owns the spacing
  (`gap-2`).
- A hint under a field becomes a `FieldDescription`.
- An error under a field becomes a `FieldError`.
- A field that has no hint and no error is a `Field` with a label
  and a control. Nothing else changes.
- The grid wrappers (`grid grid-cols-1 gap-3 sm:grid-cols-2`) stay:
  they are the layout of the group, not the field.

### Phase 2: the selects and the checkboxes

The 8 native `<select>` elements become the vendored `Select`, in the
shape the other seven files already use:

```tsx
<Select value={status} onValueChange={(value) => setStatus(value as TaskStatus)}>
  <SelectTrigger id="task-form-status" className="w-full">
    <SelectValue />
  </SelectTrigger>
  <SelectContent>
    {TASK_STATUSES.map((value) => (
      <SelectItem key={value} value={value}>{statusLabel(value)}</SelectItem>
    ))}
  </SelectContent>
</Select>
```

The 4 native checkboxes become the vendored `Checkbox` inside a
horizontal `Field`:

```tsx
<Field orientation="horizontal">
  <Checkbox id="..." checked={recurrent} onCheckedChange={(checked) => setRecurrent(checked === true)} />
  <FieldContent>
    <FieldLabel htmlFor="...">This task repeats</FieldLabel>
  </FieldContent>
</Field>
```

`TaskDetailPanel`'s backlog-state select is the odd one: it sits in
a detail row next to a free-text input, not in a form. It becomes
the vendored `Select` too, because the native one does not match the
app's other selects.

### Phase 3: the card and the event

- `components/CalendarEvent.tsx` becomes `Item variant="outline"` +
  `ItemContent` + `ItemTitle` + `ItemDescription`.
- `components/table/DataTable.tsx` `renderCard` becomes `Item
  variant="outline"` + `ItemContent` + `ItemActions`, keeping the
  app's `<h3>`, the `Pill` row, the description paragraph and the
  label/value grid. The selection classes (`border-brand bg-brand/5`),
  the `data-selected` attribute, the completion strip and the
  selected mark stay.

The `Item` is `flex flex-wrap items-center`, and the card's inner
`flex gap-2` becomes the `Item`'s own flex with the completion strip
as a sibling of `ItemContent`. The completion strip's
`.card-complete` class stays, because the base layer's touch-target
exception names it.

### Phase 4: the empty state and the search box

- `components/EmptyState.tsx` is re-expressed on the vendored
  `Empty`, `EmptyHeader`, `EmptyTitle`, `EmptyDescription` and
  `EmptyContent`. The component keeps its name, its props and its
  callers.
- `components/filters/SearchField.tsx` uses `InputGroup` +
  `InputGroupAddon` for the search icon, instead of the absolute
  `<Search>`.

### Phase 5: the docs

- `docs/webui-shadcn.md`: correct the "shadcn has no equivalent" line
  about `EmptyState`, and refresh the list of what is not vendored.
- `docs/webui-frontend-conventions.md`: add the rule that a form
  field is a `Field`.

## 4. What stays hand-built, and why

| Thing | Why it stays |
|---|---|
| `components/MenuButton.tsx` | It carries the "items as data" contract and is used in two places. It is already the vendored `DropdownMenu` underneath. Moving it into `components/ui/` would break the one-way import rule. |
| `components/ConfigField.tsx`'s row | ADR-047 pins the settings row: the label and the four facts on the left, the control and the buttons on the right. A `Field` is a label above a control. Only the `Label` becomes a `FieldLabel`. |
| `components/detail/DetailProperties.tsx` | A `<dl>` of label and value. `Item` is a flex row and would lose the definition-list semantics. |
| `components/EmptyState.tsx` (the component) | It stays an application component. Only its shape comes from `Empty`. It is named as application code in `docs/webui-shadcn.md`. |
| `components/Pill.tsx` | See 6. Open decision. |
| `components/TagsInput.tsx` | A controlled widget with a vocabulary, a keyboard model and a suggestion list. The shadcn `Combobox` and `Command` are a different contract. |
| `components/detail/DetailSection.tsx`, `DayCard`, `StatStrip`, `ProfileDocument`'s article, the 13 hand-built panels | See 6. A visual decision about the app's panel, not an audit fix. |
| `components/table/TablePagination.tsx` | The pager is prev/next on the desktop and a server-side "load more" on the phone. |
| `components/Breadcrumbs.tsx` | Seven lines, no behaviour. |
| `components/ActivityTimeline.tsx`'s rows | A two-column grid with a kind badge. `Item` is a flex row and does not fit. |
| `providers/toast-provider.tsx` | `docs/webui-shadcn.md` records the decision: `sonner` needs `next-themes`, a second theme provider. |
| The Streamlit surface | Frozen (AGENTS.md). |

## 5. Files and areas touched

### New (vendored, upstream code, not hand-edited)

- `webui/src/components/ui/field.tsx`
- `webui/src/components/ui/item.tsx`
- `webui/src/components/ui/empty.tsx`

### Vendored, rewritten by the CLI

- `webui/src/components/ui/separator.tsx` (the CLI adds `"use
  client"`; nothing else changes)

### Application code, phase 1 (the field family)

- `webui/src/components/BackgroundPicker.tsx`
- `webui/src/components/BackupPanel.tsx`
- `webui/src/components/bulk/BulkField.tsx`
- `webui/src/components/ConfigField.tsx`
- `webui/src/components/ContactFormDialog.tsx`
- `webui/src/components/filters/SearchField.tsx`
- `webui/src/components/FocusStartDialog.tsx`
- `webui/src/components/JournalEditor.tsx`
- `webui/src/components/LogSessionDialog.tsx`
- `webui/src/components/MusicPicker.tsx`
- `webui/src/components/ProfileDocument.tsx`
- `webui/src/components/ProjectFormDialog.tsx`
- `webui/src/components/SeriesFormDialog.tsx`
- `webui/src/components/tasks/task-filter-controls.tsx`
- `webui/src/components/tasks/TaskForm.tsx`
- `webui/src/routes/login.tsx`

### Application code, phase 2 (the selects and the checkboxes)

- `webui/src/components/ProjectFormDialog.tsx`
- `webui/src/components/SeriesFormDialog.tsx`
- `webui/src/components/LogSessionDialog.tsx`
- `webui/src/components/tasks/TaskForm.tsx`
- `webui/src/components/tasks/TaskDetailPanel.tsx`

### Application code, phase 3 (the `Item`)

- `webui/src/components/table/DataTable.tsx`
- `webui/src/components/CalendarEvent.tsx`

### Application code, phase 4 (the empty state and the search box)

- `webui/src/components/EmptyState.tsx`
- `webui/src/components/filters/SearchField.tsx`

### Docs

- `docs/webui-shadcn.md`
- `docs/webui-frontend-conventions.md`
- `docs/adr/adr-059-shadcn-field-and-item-components.md` (this ADR)
- `docs/plans/adr-059-shadcn-field-and-item-components.md` (this plan)

### Not touched

- `webui/src/api/**` (no API change)
- `webui/src/providers/**`
- `webui/src/lib/**`
- `src/**` (the Python side, and the frozen Streamlit surface)
- `package.json` / `package-lock.json` (no new dependency)
- `components.json` (the style stays `radix-nova`)

## 6. Open decisions for Gen

These need an answer before the code is written. The plan assumes the
first option in each.

1. **The chip (`Pill`).** Re-express it on the shadcn `Badge`, or
   keep it? The `Badge` is `h-5`, `text-xs`, `rounded-4xl`. The
   `Pill` has a `body` size that a `Badge` cannot hold (`text-body`,
   not `text-xs`). The plan's assumption: **keep the `Pill`**, and
   note it in `docs/webui-shadcn.md` as a deliberate exception, the
   way `StatusBadge` is noted.

2. **The priority bands.** The task form's three round buttons
   (`aria-pressed`) become the shadcn `ToggleGroup type="single"`,
   or stay as they are? The `ToggleGroup` is a segmented control with
   a different shape. The plan's assumption: **keep the buttons**
   for now, and take the `ToggleGroup` up separately.

3. **The app's panel.** Thirteen places draw the app's own panel and
   eight files use the shadcn `Card`. The two are not the same shape.
   Making them one is a visual decision about the whole app. The
   plan's assumption: **out of scope**, and a separate ADR when
   Gen wants it.

4. **The six unused primitives.** `alert`, `radio-group`,
   `scroll-area`, `separator`, `toggle` and `tooltip` have no
   importer. `separator` stops being unused once `Field` is
   vendored. The plan's assumption: **keep them**, and put `tooltip`
   (the icon-only buttons) and `alert` (the error banners) on the
   backlog.

5. **The field error.** The forms that show an error today show it
   as one `<p role="alert">` under the whole form (the name is
   required, the save failed). The plan moves a **field's own**
   error under the field, in the `FieldError`, and leaves the
   form-level error where it is. The plan's assumption: **that is the
   split**. The alternative is to leave every error at the form
   level, which throws away the `FieldError` slot.

## 7. The QA plan

### The gate (must pass)

```
make webui-install    # npm ci from the committed lockfile
make webui-typecheck  # tsc --noEmit
make webui-lint       # eslint
make webui-test       # vitest
make webui-build      # vite build into webui/dist
```

`make test-webui` is the SPA gate (install, typecheck, build, lint,
test). `make check` is the Python gate and the SPA gate; the Python
side is untouched, so `make test`, `make typecheck`, `make lint` and
`make format-check` are expected to be green already and are only a
regression check.

The baseline on this branch, before any change:

```
$ npm run typecheck
> tsc --noEmit
(exit 0)

$ npm run lint
> eslint .
(exit 0)

$ npm test
> vitest run
 Test Files  81 passed (81)
      Tests  802 passed (802)
   Duration  18.50s
(exit 0)
```

The 802 tests and the 81 files are the number to hold. A test that
has to change is a test that pinned the hand-built shape, and the
change has to be argued in the commit message, not made silently.

### The manual check (the gate has no browser)

The repo's rule is that the picture is the check
(`docs/webui-dev-workflow.md`):

```
make dev-up
make webui-shot ROUTE=/tasks WIDTHS=390,1440
make webui-shot ROUTE=/journal WIDTHS=390,1440
make webui-shot ROUTE=/contacts WIDTHS=390,1440
make webui-shot ROUTE=/login WIDTHS=390,1440
make webui-shot ROUTE=/settings WIDTHS=390,1440
make webui-down
```

The pages that carry a form (the task form, the contact form, the
project form, the series form, the journal editor, the focus and log
dialogs, the login page) and the pages that carry a card (the task
list, the project list, the journal list, the contacts list, the
calendar) are looked at at 390 and 1440, in light and dark.

The mobile-first checklist (`docs/webui-mobile-first.md`) is run on
the touched pages:

1. No horizontal scrollbar at 360.
2. The frame does not move.
3. Every interactive target is at least 44 by 44 on a touch device.
   **This is the one to watch**: the `Field` puts the label and the
   control in a flex column with an 8 pixel gap, and the horizontal
   `Field` puts the checkbox beside its label. Neither changes a
   control's height, but it is checked.
4. A long value truncates.
5. The table becomes cards, and the cards still carry every column.
6. The page is capped.

### The probes

`make webui-probe` runs the committed browser checks:
`tools/frame-probe.mjs`, `tools/scroll-probe.mjs`,
`tools/table-probe.mjs`, `tools/filter-panel-probe.mjs` and
`tools/task-panel-probe.mjs`. The table and the filter-panel probes
touch the card and the field surfaces this change moves, so they are
run.

### The boundaries test

`webui/src/boundaries.test.ts` is part of the vitest run. The new
vendored files import only `cn`, `class-variance-authority`,
`radix-ui` and the vendored `label` and `separator`, so the leaf
rule holds.

## 8. The risks

| Risk | What it is | What is done about it |
|---|---|---|
| The diff is large and the change is visual | 82 fields in 20 files move, and the spacing changes from 6 to 8 pixels. A green gate does not mean the forms still look right. | One file at a time, each phase green on its own, and the picture is checked on the dev instance after every phase. The mobile-first checklist is run on the touched pages. |
| `FieldLabel`'s `w-fit` fights `Field`'s `*:w-full` | Both are the same Tailwind specificity, so the stylesheet's order decides. The label is a left-aligned line of text either way, so the picture should not change. | Looked at in the screenshots. If the label ends up the wrong width, the field gets an explicit class. |
| `Field` adds `role="group"` to every field | The accessibility tree of every form gains a group per field. A test that queries by role will see it. | The change is intended, and `DataTable.test.tsx` and the other role-based tests are checked by name. |
| `ItemTitle`'s `line-clamp-1` cannot be undone | The card's heading has to wrap. `line-clamp-1` and `line-clamp-none` are the same utility family, so the stylesheet decides, not the `className`. | The card keeps its own `<h3>`. `Item` is the frame, not the title. This is in the ADR. |
| The `Item` frame is `rounded-lg` and the app's card is `rounded-[var(--radius)]` | The card's radius and border change on every list. | It is the visual change Gen asked for. It is looked at on every list page. |
| The `Select` needs a `SelectValue` and an id | The native select took a plain value. The `Select` needs a trigger with the id the label points at. | The id is kept, the `SelectTrigger` carries it, and the tests that query by label text are checked. The trigger is `w-full`, so the field's width does not change. |
| A `Select` cannot hold an empty value | The native select could. The app already works around this in `BulkField` with a `__unset__` sentinel. The project select in `SeriesFormDialog` has a "(none)" option with an empty value today. | The "(none)" option gets a sentinel value of its own, in the shape `BulkField` already uses. |
| The `separator.tsx` rewrite | The CLI rewrites the vendored file. | The diff is one line (`"use client"`), and it is in the commit, not hidden. |
| The `Field` is upstream code and cannot be patched | A gap in the upstream component cannot be fixed in the vendored file. | The gap is closed in the application layer (a `className` on the `Field`), not in the vendored file. |
| The `Empty` block is newer than the repo's note about it | `docs/webui-shadcn.md` claims shadcn has no equivalent for `EmptyState`. That claim is wrong today. | The doc is corrected in phase 5, and the same check (the registry index against the vendored files) is worth doing again in a year. |
| The `Item` changes the card's touch surface | The card is the tap surface of the bulk-select mode (ADR-050). The `Item` has `focus-visible:ring-3` and `[a]:hover:bg-muted`, which are new states on the card. | The selection behaviour is unchanged and is covered by `DataTable.test.tsx` and `TaskBulkBar.test.tsx`. The bulk bar is looked at on the dev instance. |

## 9. What this plan does not do

- It does not move any behaviour into the vendored layer.
- It does not add an npm dependency.
- It does not touch the API, the Python side or the Streamlit
  surface.
- It does not change the app's panel, the `Pill`, the `TagsInput`,
  the pager or the breadcrumb (section 6).
- It does not re-run `shadcn init`, which would rewrite
  `webui/src/styles/index.css` and clobber the token map
  (`docs/webui-shadcn.md`).

## 10. What the implementation did

The six phases landed in six commits on `se/t-3mp789-shadcn-audit`.
What the implementation changed against the plan:

- **The ADR number moved from 052 to 055.** The plan was written
  against `3023b71`, where 052 was free. The branch then merged
  `origin/master`, which brought ADR-052 (the phone's quick add tray)
  with it. The repo's rule is that an ADR number is never reused, so
  the ADR and this plan are 055.
- **The ADR number moved from 055 to 059.** The rework merged
  `origin/master` at `25a2a93` (PR #52), which had taken 055
  (quick-action string field), 056, 057 and 058. The repo's rule is
  that an ADR number is never reused, so the ADR and this plan are
  059; the 11 commits that first landed them keep their messages.
- **The search box's `InputGroup` landed in phase 4**, not with the
  `Field` in phase 1. The plan's phase 1 said "at the same time" and
  its file list puts the file in phase 4; the file list won, so each
  phase is one change.
- **The three native labels outside the plan's file list stayed.**
  The audit counted 82 label sites in 20 files. 75 of them were
  shadcn `<Label>` sites, and all 75 are `FieldLabel` now. The four
  native checkboxes are horizontal `Field`s. That is 79 of the 82.
  The three that are left are in `FocusSessionCard` (a `<label>` for
  a select that is already the vendored one), `StatusFilter` and
  `JournalFilterPanel` (a `<label>` around a checkbox in a filter
  list). The plan's phase lists do not name those three files, so
  they are a separate piece of work.
- **The task form's group rhythm is the app's 12 pixels.** The
  vendored `FieldGroup` is `gap-5` (20 pixels). The task form's
  groups were `space-y-3`, so the vendored group is used with
  `gap-3`: the spacing the ADR names (6 pixels to 8 pixels between a
  label and its control) is the only spacing that moves.
- **The card's content column is narrower.** The corner menu is the
  `Item`'s `ItemActions`, a sibling of the `ItemContent`, so it takes
  its width out of the content column: on a 350 pixel card the
  content column is 248 pixels wide, where it was 302. The pills
  wrap one row earlier on a narrow card. The gap between the
  completion strip and the content column is the app's 8 pixels
  (`gap-2`), not the `Item`'s 10.
- **The test setup grew a `ResizeObserver` shim.** A vendored
  `Checkbox` inside a `<form>` measures its own box, and jsdom has
  no `ResizeObserver`. The shim is in `webui/src/test/setup.ts`,
  next to the pointer capture shim that is already there.
- **`tools/task-panel-probe.mjs` fails, before and after.** It fails
  the same way on the pre-change code: the phone's capture button is
  the quick add tray that `origin/master` brought in (ADR-052, the
  phone's quick add tray), and the probe's `getByLabel("Project")`
  matches the project's combobox and its "Open the project list"
  button. `make webui-probe` (the committed gate) does not run it,
  and it passes.
- **The review round of 2026-12-29 asked for five things, and the
  ADR now carries them.** The three labels that stayed are named in
  the ADR (Context, Decision 1 and section 6), the measured visual
  deltas are in its Consequences, the settings row's own error is a
  `FieldError` (the smaller of the two ways to make the ADR's rule
  true), the test setup's `ResizeObserver` shim is in the ADR, and
  the two new sentinels are the app's own `__unset__`. The backlog
  state's select gives a state the app's `state:<state>` name, so a
  state called `__unset__` cannot be the "No state" choice.
