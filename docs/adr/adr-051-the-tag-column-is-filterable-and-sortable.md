# 051. The tag column is filterable and sortable

## Context

The task table's tag column is display-only. The state of a task
rides as a `state:<state>` tag (ADR-048), and there is no way to ask
the webui for "every task at the blocked state" without reading the
whole table. The CLI can (`genesis tasks list --tag state:blocked`),
the SPA cannot.

What the API offers today:

- `GET /productivity/tasks?tag=<tag>` keeps the tasks that carry one
  tag. ADR-048 decided that the parameter is *repeatable* ("the API
  accepts a repeatable `tag` query parameter"), but the implementation
  takes a single value: `tag: str | None`. A repeated parameter is
  therefore silently narrowed to its last value.
- There is no sort field for the tags. `TASK_SORT_FIELDS`
  (`src/genesis/api/query.py`) has no `tags`, so a `sort=tags` is a
  422 and the column cannot be ordered.

The order the tags are stored in is the order they were written in:
CalDAV holds them as one comma-separated property, and the writers
(the SPA, the CLI, an agent, the migration) write them in their own
order. A sort that reads that order is a sort that depends on who
wrote the row.

The tag vocabulary has no owner, and that is the harder half:

- The *declared* states live on the project (`project.backlog.states`,
  ADR-048). They are the designed vocabulary of a backlog.
- A task may also carry a state the project does not name. ADR-048
  says so explicitly: "The select also takes a state of the reader's
  own: the vocabulary belongs to the project, but a free entry is
  written the same way, as one free-form tag."
- The free-form tags are the writers' own. Nobody owns them.

So a reader who wants "every task at the blocked state" needs a list
of the tags that are actually in play, and no surface offers one. The
SPA sees one page of fifty tasks, and the set it sees changes with
the filter; the API is the only surface that sees all of them.

The boundary that ADR-048 drew has to hold: the server stays general,
the workflow semantics live in the presentation layer. The `state:`
prefix is a presentation convention (`webui/src/lib/backlogState.ts`),
and the API stores opaque tags.

## Decision

We will make the tag column a queryable column. Four things, and only
four things.

### 1. The API owns the tag vocabulary

A new collection endpoint, `GET /productivity/tags`, returns the
distinct tags of the user's tasks and the number of tasks that carry
each one. It is a collection endpoint like every other (ADR-038,
convention Q): `q`, `sort`, `limit`, `offset`, and the
`{items, total, offset, limit}` envelope. The default order is the
count descending, then the tag ascending.

The vocabulary is server data for the same reason the tasks are: the
SPA must not scrape a vocabulary out of a page of rows. A list built
from the rows on screen changes with the filter, so the reader loses
the tags they wanted to add; a list built from the project's declared
states misses every free-form state, which is exactly the case the
feature exists for.

The endpoint is about the tasks' tags. The projects' tags are not in
it; a `kind` parameter can be added later if they are ever needed.

### 2. The `tag` filter is repeatable, and means "any of"

`GET /productivity/tasks?tag=a&tag=b` keeps the tasks that carry at
least one of the tags. This is what ADR-048 already decided; the
implementation had drifted to a single value, and the drift is what
the work fixes.

The semantics follow the convention the repeated equality parameters
already have: `status` is a repeated parameter and it means "any of
the statuses". The parameters combine with an AND between the fields
and an OR inside the field.

The CalDAV pre-filter follows the push-then-verify pattern the
completed-at window already uses. With one tag, the server-side
`X-TAGS contains` filter still narrows the candidate set and the exact
match is verified on the client. With several tags the server cannot
express "contains any of these", so no pre-filter is pushed and the
exact match is verified on the client alone.

An empty tag is no tag: `?tag=` is ignored, the way it was before
the parameter became repeatable. The value has to be dropped before
the pre-filter is pushed, because the server answers
`X-TAGS contains ''` with a 500.

### 3. The task list gains a `tags` sort field

`sort=tags` orders the rows by their tags. The sort key is the
**alphabetical tuple of the task's tags**, compared
case-insensitively: the first tag orders the rows and the rest break
the ties. A task with no tags sorts last, in both directions, like
every other level that has no real default.

The key does not depend on the order the tags were written in. The
API sorts the tags of every task and of every project
alphabetically when it builds the item, in the pass it already walks
the collection with, before the sort runs. The stored order is the
writer's order and the writer is not the API's business: a task
written by the SPA, by the CLI, by an agent or by the migration sorts
the same way.

The API sorts *tags*, not *states*. It does not know the `state:`
prefix and it does not need to. The rows therefore do **not** group by
their state: `state:blocked` sorts under "s", not first. That is the
price of a sort that is the same for every writer, and it is the
price we pay on purpose: predictability over grouping.

The sort key is a derived value, so the collection sorter grows one
hook: a table of per-field key functions, used by the same "missing
value sorts last" partition every other level uses. A field with no
key function keeps its current behaviour.

### 4. The SPA's tag filter is a multi-select, in the filter panel

The task list's filter panel gains a "Tags" section: a multi-select
over the vocabulary the API returns, the state tags first and the
other tags after them. The selection lives in the URL as a repeated
`tag` parameter, like every other filter, so a filtered list is
shareable and the back button restores it. Every selected tag is a
removable chip in the conditions row.

The control is the app's own tags input, `TagsInput`
(`webui/src/components/TagsInput.tsx`), which is the widget the task
form and the project form already use. We will extend it with an
optional vocabulary: a `suggestions` prop, the list of tags to
offer, and a `allowFreeform` prop that says whether a tag outside
the vocabulary may be written at all.

With a vocabulary, the input offers the matching tags as a dropdown
under the field: the arrow keys move through them, `Enter` commits
the highlighted one, and the blur closes the list. Without a
vocabulary, the widget behaves exactly as it does today. The
extension is backward compatible, so the forms keep working
unchanged, and they can adopt the vocabulary for their own benefit.

The filter's field is **select-only**: the suggestions come from the
vocabulary, and a tag that is not in the vocabulary is not committed.
A filter over a tag nobody wrote filters nothing, so the vocabulary
is the contract. The task form and the project form stay free-form:
writing a tag is never blocked by what the API happens to know.

The dropdown is drawn **inside the widget**, not in a portal. A
portal would put the list outside the filter panel's own layer, and
the panel (a Radix popover on the desktop, a sheet on the phone)
would read the reader's pick on the list as a press outside itself
and close under the finger. The dropdown is a plain element under the
field, so there is no outside press to read.

The grouping of the suggestions, the state tags first and the free
tags after them, is the SPA's business and stays: the SPA owns the
`state:` convention, the API does not (ADR-048).

## Status

Proposed

## Consequences

Positive:

- "Every task at the blocked state" is one click in the webui, and
  the list it produces is shareable through its URL.
- The tag column is ordered like every other column, and the sort is
  a server-side sort over the whole collection, not a sort of the
  page on screen.
- The sort is the same for every writer. A task tagged by the SPA, by
  the CLI, by an agent or by the migration sorts the same way, because
  the key is the alphabetical tuple and not the stored order.
- The tag vocabulary has one owner. An agent, the CLI and the SPA
  read the same list of the tags in play, and the CLI's
  `--tag state:blocked` and the SPA's filter mean the same thing.
- The API's `tag` parameter finally means what ADR-048 says it
  means.
- One tag widget, not two. The filter reuses the widget the forms
  already use, so the suggestion behaviour is written once and the
  forms get it for free.

Negative:

- One more endpoint, and it walks the tasks: the tags endpoint costs
  one CalDAV REPORT, the same walk the task list already does. The
  SPA asks for it once and caches it.
- The sort by tag is alphabetical, so it does not group by state. A
  task at the `blocked` state sorts under "s", among the other "s"
  tags, and not at the top of the table. The rows are ordered by their
  tag text, which is predictable and the same for every writer; it is
  not the workflow order. Accepted: predictability over grouping.
- The API returns the tags of a task and of a project in alphabetical
  order. The write order is not part of the contract any more, and a
  client that reads the tags and writes them back reorders them.
- The `tag` parameter changes shape. A client that sends one tag sees
  no change. A client that sends two tags and expected the last one to
  win now gets the union. Nothing in this repository does that, and
  the union is what ADR-048 asked for.
- The projects' `tag` parameter is still single-valued, where ADR-048
  says it is repeatable too. Aligning it is the same one-line change
  and is not part of this work.
- The dropdown lives inside the widget, and the widget lives inside
  whatever the reader is in: the filter panel, a dialog, the
  add-task panel. Those scroll, and a dropdown drawn under a field
  is cut off at the edge of the scroll area. The field that carries
  the suggestions is therefore placed where there is room for the
  list, and the list is checked in a real browser: a picture of the
  open dropdown is part of the work, not a nicety. The fallback is
  the dropdown in the flow of the panel, which pushes the content
  below it down instead of floating over it.

Neutral:

- The API still owns no tag vocabulary. `state:` stays a presentation
  convention; the API only sorts the tags it is given, alphabetically
  among themselves.
- The vendored combobox stays. The filter does not use it, and the
  project field of the task form still does.
- The Streamlit surface is frozen and is not touched.
