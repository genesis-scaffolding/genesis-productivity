# 043. The entity detail is one shared component, specialised per entity

## Context

The SPA has three detail pages: a task, a contact and a project.
They were written one after another and each grew its own shape.

- The task detail (`webui/src/routes/task-detail.tsx` and
  `webui/src/components/tasks/TaskDetailPanel.tsx`) draws a title, a
  status badge, two buttons, a description and a grid of seven boxed
  facts, then a journal section.
- The contact detail (`webui/src/routes/contact-detail.tsx`) draws a
  title, two buttons, a back link and a flat grid of seventeen
  label/value pairs, most of which are an em dash.
- The project detail (`webui/src/routes/project-detail.tsx`) draws a
  title with a tag, a row of identity chips, a description and the
  task table.

Three pages, three layouts, one job. The shell is duplicated three
times: the way back (three placements, three labels), the title row,
the actions, the loading skeleton and the not-found block are copied
with small differences. The facts are the loudest part: the task's
seven boxes and the contact's seventeen pairs are one idea drawn two
ways, and the contact's page is mostly em dashes.

The human asked for two things. The pages should read like the detail
of a modern app; the reference is the Flowrun task details drawer,
where every fact sits in its own section and the reader stays in
flow. And the page should be hoisted into one shared component that
is specialised per entity, the way the data table is: `DataTable<T>`
plus `Column<T>` plus `buildTaskColumns()` plus `TaskTable`.

Two constraints shape the answer.

ADR-037 section 7: a detail is a route, not a query parameter.
`/tasks/:uid`, `/contacts/:uid` and `/projects/:uid` are deep links,
and the back link returns to the list with its filters intact
(`?returnTo=`).

ADR-039: the frame never scrolls. The content column is the only
vertical scroller in the app. A drawer floating over the list is a
fixed element, so it needs a scroll area of its own, and it needs the
list to stay mounted behind it. That is a change to the navigation
model, not to a page.

The data table is the precedent to follow. `DataTable<T>` knows about
rows, columns, sorting and selection, and it knows nothing about
tasks. The columns are descriptors (`Column<T>`), the task's meaning
is in `buildTaskColumns()`, and `TaskTable` is the specialisation: it
knows the task's columns, its actions and its bulk bar, and it takes
its data as props.

## Decision

We will hoist the detail into a shared component and specialise it per
entity.

### 1. The shared component

`EntityDetail` lives in `webui/src/components/detail/`. It owns the
frame of a detail and nothing else:

- the way back (the `BackLink`),
- the title row and the actions beside it,
- the properties (the facts),
- the entity's own words (its description),
- the list of sections,
- the loading state and the not-found state.

It knows nothing about tasks, contacts, projects or journal entries.
It fetches nothing and it navigates nowhere: the way back is a path
the caller gives it.

### 2. The contract is a descriptor

The contract mirrors the table's. A property is `{ id, label, value }`
and a section is `{ id, title, content, action? }`. The entity
supplies the descriptors; the shared component owns the layout, the
type scale, the spacing and the responsive rules.

A property with nothing to say is not rendered. An em dash is not a
fact, and a list of em dashes is the noise the restructure is here to
remove.

### 3. The specialisations

Each entity gets a panel in its own bucket:

- `components/tasks/TaskDetailPanel.tsx`,
- `components/contacts/ContactDetailPanel.tsx`,
- `components/projects/ProjectDetailPanel.tsx`,
- `components/journal/JournalDetailPanel.tsx`.

A panel builds its entity's properties and its sections, renders them
through `EntityDetail`, and owns the entity's own behaviour: the edit
link, the delete confirmation, the journal editor, the contact form.

### 4. The routes stay routes

The four routes keep their paths, their `returnTo` handling and their
linkable state (`?mode=edit` on the contact and on the journal
entry). A route fetches the entity, renders the pending and the
not-found state, and hands the entity to its panel. The routes get
thinner; they do not change shape.

### 5. The presentation: a quiet list of facts, and cards for the rest

The page is one column, and the reading order is: the title, the
facts, the entity's own words, then the sections.

- **The facts are a quiet list.** A label on the left, the value on
  the right, the labels in a column so the values line up. There is
  no box around them, no rule between the rows and no background: the
  facts are read, not scanned, and a border around them is the noise
  the page is being restructured to remove.
- **There is no identity line.** The status badge, the priority mark
  and the due pill were a row of chips above the facts, saying again
  what the facts already say. The facts are the one rendering of
  them: the status is a row of the task's facts, and the project's
  counts are rows of the project's facts.
- **The entity's own words are markdown.** The description of a task
  and the content of a journal entry are written in markdown, and the
  shared `Markdown` component renders them the way the journal list
  reads them.
- **A section is a card.** A table or a list with its heading is one
  unit, and a card says where the unit begins and ends: the project's
  task table, the task's journal entries, the contact's details, the
  contact's ways to reach it and its note.

### 6. The detail is drawn as a page, and the shared component is presentation-agnostic

The reference is a drawer. A drawer over the list is not a page
change: it needs the list mounted behind it, the URL to stay the deep
link, a scroll area of its own inside a frame that may not scroll
(ADR-039), and the back button to close the drawer instead of leaving
the route. That is a navigation decision, and it is not this task's.

What this task takes from the reference is its information
architecture: one column, the facts in one list, everything else in
named sections, nothing floating over the list.

The shared component is written so that this decision can be reversed
without touching the entities: it draws content, and it owns neither
the page padding nor a scroll container, so the same content can be
dropped into a sheet later. A drawer presentation, if it is wanted, is
a separate decision with its own ADR.

### 7. The pending and the not-found states are shared

The loading skeleton and the not-found block are copied three times
today. They move into the shared component
(`EntityDetailSkeleton`, `EntityDetailNotFound`), so the four pages
say the same thing.

## Status

Accepted (Gen approved the PR carrying this ADR, 2026-12-13)

## Consequences

Positive:

- The four detail pages read the same way, and a fifth entity gets a
  detail page by writing descriptors, not a page.
- The duplication goes: the way back, the title row, the pending
  state and the not-found state are written once.
- The facts stop shouting. One quiet list, one row per fact, the
  empty ones gone, and no row of chips saying them twice.
- The entity behaviour stays where it belongs: the panel owns the
  edit, the delete and the dialogs; the route owns the URL.

Negative:

- The shared component is a new pattern, and it is a place where
  entity-specific behaviour can leak in. The contract is deliberately
  small: descriptors, a title, the facts, the entity's own words and
  a way back. A property of one entity that no other entity has
  belongs in that entity's panel, not in the shared component.
- Hiding the empty properties removes information that the old pages
  showed as an em dash. The name parts of a contact and its history
  stay visible through their own sections.
- The dates on the detail pages change shape: the task detail shows
  an ISO date for the assigned day and a short date for the deadline
  today. One vocabulary is used instead, the one the tables use.
- The journal entry page moved with the rest: it is the frame now,
  and its content is rendered as markdown in the frame's own place.

Neutral:

- The routes keep their paths, so the links, the bookmarks and the
  `returnTo` mechanism are untouched.
- The Streamlit surface is frozen and is not ported.
- The journal entry list stays a section of the task detail. It is
  the discussion of a task, and moving it is a separate decision.

## References

- ADR-037: the Vite and React SPA. Section 4 (the buckets and the
  import direction) and section 7 (a deep link is a route).
- ADR-039: the app frame never scrolls.
- `webui/src/components/table/DataTable.tsx`: the shared table this
  decision mirrors.
- `webui/src/components/tasks/TaskTable.tsx`: the specialisation this
  decision mirrors.
- `docs/webui-frontend-conventions.md`: where the component lives and
  where its state lives.
