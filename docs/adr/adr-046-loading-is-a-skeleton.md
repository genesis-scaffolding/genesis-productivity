# 046. Loading is a skeleton, never a false value

## Context

The SPA draws a number as soon as the page renders, even when the
number's query has not answered yet. The number in that first frame
is a default the browser invented: `0`, `""`, `[]`, "No tasks yet".
The reader sees a finished screen with a real-looking number on it,
and the number is wrong.

The dashboard is where it shows first. Its strip is four figures,
Assignments, Deadlines, Appointments and Projects, and each one is its
own query against the API. While those four queries are in flight the
strip reads 0, 0, 0, 0, and the three section headings read "Active
assignments (0)", "Deadlines (0)", "Appointments (0)". The page
looks finished and it is wrong.

The same pattern is everywhere:

- The focus page's strip reads "0", "0", "0 min", "0 min" until the
  day's statistics arrive.
- Every list page's pager reads "0 of 0" and "Page 1 of 1" until the
  count arrives, and the card view, which is the projects page's
  default, draws an empty area instead of the rows that are coming.
- The setup wizard's steps read "No projects yet", "No tasks yet",
  "No journal entries yet" and "No contacts yet" before the wizard has
  asked the API anything. Those are facts, said before the fact is
  known.
- The statistics page says "Loading your scorecard" in an empty-state
  box: honest, but it is the one screen with no skeleton.
- The character page draws a full progress meter for every stat,
  because the XP curve arrives after the character and an empty curve
  makes every band read as full.
- The task detail's journal section says "Loading the entries..." in
  words.

The repo already has a skeleton vocabulary: the vendored `Skeleton`
primitive (`webui/src/components/ui/skeleton.tsx`), used by the data
table's rows, the detail pages' shared pending state
(`EntityDetailSkeleton`, ADR-043), the calendar, the settings, the
character page and the profile page. It is used, but each page decides
on its own what a loading screen looks like, and the pages that show
figures decide to show a zero instead.

The rule that is missing is not "use a skeleton somewhere". It is: **a
value the browser does not have is never drawn.** A zero, an empty
string, an empty list and an empty-state message are all values, and
all four of them are wrong while the query is in flight.

Two constraints shape the answer:

- The import direction is one-way (ADR-037 section 4,
  `docs/webui-frontend-conventions.md`). A shared placeholder lives in
  `webui/src/components/`, and it may import the vendored `Skeleton`
  and nothing else.
- The API owns the numbers. A count is the envelope's `total`, and the
  browser never counts the rows it happened to receive
  (`webui/src/components/StatStrip.tsx`). The same rule holds for the
  pending state: the placeholder says "not known yet", and it never
  says "0".

## Decision

We will draw every value the browser does not have yet as an animated
skeleton, and we will say so in one convention.

### 1. The rule

- A figure, a count, a caption that carries a count and a pager's
  total are drawn as a skeleton while the query that carries them is
  pending.
- A list that has not arrived is not an empty list: the list draws the
  placeholders of the rows or the cards it is about to draw. "No tasks
  yet" is a statement about data, and it is never said before the data
  arrives.
- A placeholder is a skeleton and nothing else. No zero, no em dash,
  no "Loading..." text, no empty-state box.

### 2. The vocabulary

The vendored `Skeleton` primitive is the only shape language.
Application code composes it into a small set of named placeholders
in one new file, `webui/src/components/LoadingStates.tsx`, the way
ADR-043 put the detail's pending state into one shared component:

- a figure's value, the block the size of `text-figure`,
- an inline count, for a heading's count and a caption's count,
- a line of text, for a paragraph placeholder,
- a card, for one card of a list's card view and for a glance card,
- a panel, for a block of a page such as a chart.

The names are about the shape, not about the screen: the same shape is
the same placeholder on every page.

A shape that one screen needs and no other does is drawn with the
vendored primitive where it is used, and not named in the shared file:
a name for one caller is not a shared vocabulary. The character
page's meter and the focus clock's start button are the two of them.

### 3. The contracts that carry "not known yet"

Two contracts change, and they change together, because they are the
two places a number the browser does not have is drawn:

- `StatFigure` (in `webui/src/components/StatStrip.tsx`) gets a
  `loading` flag. A figure that is loading draws a skeleton in its
  value slot and keeps its label and its caption. The flag is per
  figure, because the dashboard's four figures are four queries and one
  of them can arrive before the others.
- `total` becomes `number | undefined` on the list chain (`ListTable`,
  `DataTable`, `TablePagination` and the five list tables that wrap
  it). `undefined` means "not known yet": the pager draws a skeleton
  instead of "0 of 0", and its buttons are disabled. A refetch keeps
  the number it has, because a refetch knows the total; only a first
  load says "not known yet".

The list pages and the project detail stop writing
`query.data?.total ?? 0` and pass `query.data?.total` instead. The
`?? 0` is what makes the false zero possible; removing it makes the
type carry the truth.

### 4. What stays as it is

- The data table's row skeletons stay: the table already knows how to
  draw a row that is coming.
- The detail pages' shared `EntityDetailSkeleton` stays.
- The empty states stay: they are the truth about data that has
  arrived and is empty.
- The API's own rule stands: a count is the envelope's `total`, never
  the browser's count of the rows.

### 5. The scope

The rule applies to every screen where loading happens. The plan
sequences it: the dashboard's strip first, the reported case; then the
shared list components, because one change there fixes six pages; then
the remaining screens one by one.

## Status

Accepted (Gen approved the plan and its implementation on 2026-12-18;
this ADR merges with the PR that carries the implementation, task
t-1rui1h). The plan is `docs/plans/adr-046-loading-is-a-skeleton.md`.

## Consequences

Positive:

- The first frame of every screen is honest: it says "loading" instead
  of "0".
- One vocabulary of placeholders: the dashboard, the focus page and
  the statistics page draw the same shapes.
- The false zeros cannot come back: `?? 0` on a count is gone from the
  list pages, so the type says what is true.

Negative:

- The skeletons are code: a new shared component, a changed prop type
  on the list chain and a changed contract on the stat strip. Every
  list table's `total` prop becomes optional, and every call site has
  to say what it knows.
- The loading state is transient, so it is easy to write without
  looking at it. The QA plan has to slow the API down to see it; the
  dev harness needs a way to hold a response.
- A page that shows a figure from several queries has to say which
  figure belongs to which query. The dashboard already does: each of
  its four figures is its own query.

Neutral:

- The numbers themselves do not change: the envelope's `total` is
  still the number, and the strip still reads it.
- The API is untouched. Nothing here changes what the server answers.
- The Streamlit surface is frozen and is not ported.

## References

- ADR-037: the Vite and React SPA. Section 4, the buckets and the
  import direction.
- ADR-043: the entity detail is one shared component. Its
  `EntityDetailSkeleton` is the precedent for a shared pending state.
- `webui/src/components/StatStrip.tsx`: the strip whose figures carry
  the false zero.
- `webui/src/components/ui/skeleton.tsx`: the vendored primitive every
  placeholder is made of.
- `docs/webui-frontend-conventions.md`: where a shared component lives
  and how the import direction is tested.
- `docs/webui-dev-workflow.md`: the loop, the dev instance and what
  "done" means.
