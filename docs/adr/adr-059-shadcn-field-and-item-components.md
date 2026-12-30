# 059. The forms are built from the shadcn Field components, and the list card is the shadcn Item

Numbered 055 at first writing; renumbered to 059 when master took
055-058.

## Context

The SPA adopted the shadcn component library in ADR-037 (section 5).
The primitives in `webui/src/components/ui/` are vendored from
upstream and the application code composes them. Twenty-five
primitives are vendored, and this decision adds three: `field`,
`item` and `empty`.

The composition did not settle. The audit behind this decision
(`docs/plans/adr-059-shadcn-field-and-item-components.md`) found
that the app still draws a lot of what shadcn already draws:

- **82 label sites in 20 files.** Seventy-nine of them are a
  hand-built block: a `<div className="space-y-1.5">`, a `<Label>`,
  and the control. The block is the same block in every file, and it
  is the shadcn `Field` component, which the app has not vendored.
  The three that stay are named in section 6.
- **8 native `<select>` elements.** `TaskForm`, `ProjectFormDialog`,
  `SeriesFormDialog` and `TaskDetailPanel` draw their own select.
  The app has already standardised on the shadcn `Select` everywhere
  else (`JournalEditor`, `FocusSessionCard`, `LogSessionDialog`,
  `FocusStartDialog`, `BulkField`, `BackgroundPicker`, `MusicPicker`),
  so the four files that did not are the exception, not the rule.
- **4 native `<input type="checkbox">` inside a `<label>`.** The
  shadcn `Checkbox` is vendored and is used in five files; four
  places kept the browser's own box.
- **Two hand-built card frames.** The data table's card
  (`components/table/DataTable.tsx`, `renderCard`) and the calendar
  event (`components/CalendarEvent.tsx`) draw their own bordered
  title-and-text box. That is the shadcn `Item`.
- **One hand-built empty state.** `components/EmptyState.tsx` is the
  shadcn `Empty` block. `docs/webui-shadcn.md` still says "shadcn
  has no equivalent" about it, and that line is out of date: the
  `Empty` block is in the registry today, and the note predates it.
- **Five vendored primitives that nothing imports.** `alert`,
  `radio-group`, `scroll-area`, `toggle` and `tooltip` are in
  `webui/src/components/ui/` and have no importer in the app.
  (`separator` joins them until the `Field` lands.)

The cost of the hand-built blocks is not only the duplication. The
field block is written 79 times, and each copy decides on its own
what the gap between the label and the control is, whether the
control is full width, whether the label is bold, and where the
error goes. The spacing drifts between the forms, the select on the
task form looks different from the select on the journal form, and a
reader who moves between two pages meets two different controls.

Forces at play:

- **The vendored layer is not ours to edit.** `docs/webui-shadcn.md`
  says so, and ADR-037 section 5 says it. A component is added by
  running the CLI and committing the file. The application code adds
  the behaviour, not the shape.
- **The application layer carries the behaviour.** `DataTable` and
  `EmptyState` are named in `docs/webui-shadcn.md` as application
  code, and they stay application code. This decision does not move
  any behaviour into the vendored layer.
- **The import direction is one way.** `components/ui/` is a leaf
  (`webui/src/boundaries.test.ts` is the test). A vendored component
  never imports from `components/`.
- **No new npm dependency without the developer's approval.** The
  `Field` and `Item` components import `cn`, `class-variance-authority`,
  `radix-ui` and the vendored `Label` and `Separator`. All of them
  are already in `package.json`. The `Item` needs no new package.
- **The mobile first rule is not negotiable.** A form on a phone has
  a 44 by 44 touch target, and the card is the touch surface of the
  bulk-select mode. A component that changes the shape of the card
  changes the gesture with it.
- **The existing field layout is load-bearing in a few places.** The
  settings row (ADR-047) is a two-column grid: the label and the
  facts on the left, the control and the buttons on the right. The
  shadcn `Field` is a label above (or beside) a control. They are
  not the same shape and the settings row does not change.

## Decision

We will build the app's own surfaces on the vendored shadcn
components wherever shadcn already draws that surface. The app code
carries the behaviour; the shadcn component carries the shape.

### 1. A form field is a shadcn `Field`

The shadcn `Field` family is vendored (`npx shadcn@latest add
field`) and every hand-built label-and-control block that is a field
becomes one (the three that stay are named in section 6):

```
<Field>
  <FieldLabel htmlFor="...">Title</FieldLabel>
  <Input id="..." />
  <FieldDescription>...</FieldDescription>
  <FieldError>...</FieldError>
</Field>
```

- `Field` is the one field: a label, a control, an optional
  description and an optional error.
- `FieldGroup` is the stack of fields inside a group.
- `FieldSet` and `FieldLegend` are the semantic group. **They are
  not used for the app's boxed groups.** The task form's groups are
  a bordered `<section>` with an `<h3>` in it, and the code says
  why: a `legend` sits on the `fieldset`'s border, and the border
  then runs through the words. The boxed group keeps its `<section>`
  and its `<h3>`; the fields inside it are a `FieldGroup`.
- `FieldContent` groups a label and a description when the control
  sits beside them.
- `Field` with `orientation="horizontal"` is the checkbox-with-a-
  label shape: the control, then `FieldContent` with the label and
  the description.

`FieldError` is where a field's error goes. The forms that show an
error today show it as a bare `<p role="alert">` under the whole
form; a field's own error moves under the field, in the `FieldError`,
and the form-level error stays where it is. The settings row is the
one field whose error is not under its label: the row is not a
`Field` (ADR-047), and the error is the field's, under the control.

### 2. A select is the vendored `Select`, and a checkbox is the vendored `Checkbox`

The eight native `<select>` elements become the vendored `Select`,
which is what the other seven files already use. The four native
checkboxes become the vendored `Checkbox`, wrapped in a horizontal
`Field`.

The shadcn `NativeSelect` is **not** adopted. It is a second select
primitive, and the app has one select.

### 3. The list card is the shadcn `Item`

The shadcn `Item` is vendored (`npx shadcn@latest add item`). The
data table's card and the calendar event are drawn with it.

The `Item` supplies the frame: the border, the radius, the padding,
the hover and the focus ring, and the `ItemContent` / `ItemActions`
layout. The app keeps the parts the `Item` does not model:

- the card's heading stays the app's own `<h3>` with its own type
  scale. `ItemTitle` is `text-sm` with `line-clamp-1`, and the card's
  heading has to wrap (`line-clamp-1` cannot be overridden from a
  `className`, because both are the same Tailwind utility family and
  the one that wins is the one later in the stylesheet).
- the card's facts stay the app's `Pill`, not a `Badge`.
- the card's label-and-value grid stays the app's own. The `Item` has
  no such shape.
- the card's selection surface, the completion checkbox, the
  selected mark and the corner menu stay where they are. They are
  the bulk-select gesture, not the card's shape.

The `Item` is the frame. The app's behaviour is on top of it.

### 4. The empty state is the shadcn `Empty`

The shadcn `Empty` block is vendored (`npx shadcn@latest add empty`)
and `components/EmptyState.tsx` is re-expressed on it. The component
keeps its name and its props, because its callers are the app's, and
its behaviour stays in the application layer.

`docs/webui-shadcn.md` is corrected: the line that says shadcn has
no equivalent for `EmptyState` is wrong.

### 5. The search box is the vendored `InputGroup`

`InputGroup` is vendored and imported by one file. The search field's
hand-built icon overlay (`<div className="relative">` plus an
absolutely positioned `<Search>`) becomes `InputGroup` with an
`InputGroupAddon`.

### 6. What does not change

- **No behaviour moves into the vendored layer.** The `DataTable`
  still sorts, selects and edits on the server's terms. The
  `EmptyState` is still the app's component.
- **Three labels stay as the app draws them.** The audit counted 82
  label sites; 79 of them become a `Field`. The three that stay are
  `FocusSessionCard`'s label above its category select, and the two
  labels that wrap a checkbox in a filter row (`StatusFilter` and
  `JournalFilterPanel`). The filter rows are list rows and not
  fields, and the focus session card's label is the one shape the app
  draws by hand that this decision did not reach.
- **The settings row stays the settings row.** ADR-047 pins the
  shape of the settings row (the label and the facts on the left,
  the control on the right). It is not a `Field`, and this decision
  does not change it.
- **The detail fact list stays a `<dl>`.** `DetailProperties` is a
  definition list of label and value; `Item` is a flex row and would
  lose the semantics.
- **The app's panel stays the app's panel, for now.** Thirteen places
  draw `rounded-[var(--radius)] border border-line bg-panel`, and
  eight files use the shadcn `Card`. The two are not the same shape
  (`Card` is `rounded-xl` with a ring, not a border). Making them
  one is a visual decision about the app, not an audit fix, and it is
  a separate question.
- **The `TagsInput` stays hand-built.** It is a controlled widget
  with a vocabulary and a keyboard model. The shadcn `Combobox` and
  `Command` are a different contract, and the app's own
  `combobox.tsx` is a different component again.
- **The pager, the breadcrumb and the week strip stay hand-built.**
  shadcn has `pagination` and `breadcrumb`, and the gain is small:
  the pager is a server-side "load more" on a phone, and the
  breadcrumb is seven lines.
- **The Streamlit surface stays frozen** (AGENTS.md).
- **No new npm dependency.** `field`, `item` and `empty` need
  `cn`, `class-variance-authority`, `radix-ui` and the vendored
  `Label` and `Separator`, all of which are already in
  `package.json`.

### 7. The unused primitives

Six vendored primitives have no importer: `alert`, `radio-group`,
`scroll-area`, `separator`, `toggle` and `tooltip`.

They are not deleted in this change. `separator` is used by the
`Field` now that the `Field` is vendored, and `tooltip` and `alert`
have honest uses (the icon-only buttons and the error banners). The
others are a backlog item, and removing them is a separate decision.

## Status

Proposed. The task is t-3mp789-shadcn-audit; the plan is
`docs/plans/adr-059-shadcn-field-and-item-components.md`.

## Consequences

Positive:

- One field shape in the app instead of 79 copies of it. The gap
  between a label and its control, the width of the control and the
  place of the error are decided in one file.
- The select looks the same everywhere. The four forms that drew
  their own select look like the seven that use the vendored one.
- The card's frame comes from the same source as the rest of the UI,
  so the card and the panel and the button agree on the border, the
  radius and the focus ring.
- The app picks up the upstream fixes to the primitives for free,
  the way ADR-037 intends.
- The audit found the stale line in `docs/webui-shadcn.md`, and the
  five primitives that nothing imports. Both are now on the record.

Negative:

- The forms move, and a few things are a different size. Every field
  in every form is touched, so the diff is large and the visual
  result has to be looked at, not only tested. The measured deltas,
  on the phone (the app's coarse-pointer layout):

  | What | Before | After |
  |---|---|---|
  | The gap between a label and its control | 6 pixels | 8 pixels |
  | A converted checkbox | 13 by 13 pixels | 44 by 44 pixels |
  | A converted select | 36 pixels tall | 44 pixels tall |
  | The card's vertical padding | 12 pixels | 10 pixels |
  | The card's content column (on a 350 pixel card) | 300 pixels | 248 pixels |
  | The calendar event's time and location lines | 12 pixels, one line, truncated | 14 pixels, up to two lines, wrapped |
  | The empty state's radius and padding | 10 pixels, `px-6 py-10` | 14 pixels, `p-6` |

  The checkbox and the select are the app's own coarse-pointer rule
  (every button is 44 by 44 on a touch device), so the converted
  controls now match the five files that already used the vendored
  `Checkbox` and the seven that already used the vendored `Select`.
  The card's content column is narrower because the corner menu is
  the `Item`'s `ItemActions`, a sibling of the `ItemContent`.
- `Field` renders `role="group"`, so the accessibility tree of every
  form gains a group per field. That is the point of the component,
  but it is a change, and the tests that query by role will see it.
- `FieldLabel` sets `w-fit`, and the app's labels were full-width
  blocks. The label's text is left-aligned either way, so the picture
  does not change, but the box does.
- The card's `Item` frame is `rounded-lg` and `text-sm`, and the app's
  card is `rounded-[var(--radius)]` with the app's own type scale.
  The card keeps its own type scale; its radius and border come from
  the `Item`. That is a small visual change on every list.
- The `Field`'s `w-full` on the direct children and the `FieldLabel`'s
  `w-fit` are the same Tailwind specificity, so which one wins
  depends on the stylesheet's order. It does not change what is on
  screen, but it is the kind of thing that has to be looked at.

Neutral:

- The `Field` and the `Item` are upstream code. They are not
  hand-edited; a change to one is a change to the vendored file and
  belongs to the CLI.
- **The test setup grew a `ResizeObserver` shim.**
  `webui/src/test/setup.ts` is the only file outside the SPA's
  components that this decision touches. A vendored `Checkbox` inside
  a `<form>` measures its own box, and jsdom has no
  `ResizeObserver`, so the shim is what lets the four converted
  checkboxes mount in a test. It changes no assertion.
- The `Item` is used for the frame only. The heading, the facts and
  the value grid are the app's, and they stay.
- `docs/webui-shadcn.md` changes: the `EmptyState` line is corrected
  and the list of what is not vendored is refreshed.
- The five unused primitives stay. `separator` stops being unused
  once the `Field` is vendored.

## References

- ADR-037: the SPA, the buckets, the vendored primitive layer
  (section 5), the import direction.
- ADR-047: the settings page's groups and rows. The settings row is
  not a field.
- ADR-043: the entity detail component. The fact list stays a `<dl>`.
- ADR-046: loading is a skeleton. The card placeholder is unchanged.
- ADR-050: the bulk-action surface. The card's selection gesture is
  unchanged.
- `docs/webui-shadcn.md`: the vendored layer, the token map, and the
  list of what is not vendored.
- `docs/webui-frontend-conventions.md`: the import direction and the
  `components/ui/` leaf rule.
- `docs/webui-mobile-first.md`: the touch targets and the card
  checklist.
- `webui/src/boundaries.test.ts`: the import direction as a test.
- https://ui.shadcn.com/docs/components/base/field
- https://ui.shadcn.com/docs/components/base/item
- https://ui.shadcn.com/docs/components/base/empty
