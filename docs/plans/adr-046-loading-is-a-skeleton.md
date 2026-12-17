# Plan for adr-046

## Goal

The SPA must never show a value it does not have. Every figure, count
and list that is still on its way is drawn as an animated skeleton
placeholder, on every screen where loading happens.

The anchor case is the dashboard's stats strip: it shows 0 for
Assignments, Deadlines, Appointments and Projects while its four
queries are in flight.

The decision this plan implements is recorded in
`docs/adr/adr-046-loading-is-a-skeleton.md`.

## What is wrong today: the survey

Every row below is a place where the SPA draws a value it does not
have. "False zero" is a number the browser invented; "false empty" is
an empty state said before the query answered; "false state" is a
screen that says something is not the case when the answer is unknown.

| # | Screen | Where | What it shows while loading | Kind |
|---|---|---|---|---|
| 1 | Dashboard `/` | `webui/src/routes/dashboard.tsx:458` (the `StatStrip` figures) | 0 for Assignments, Deadlines, Appointments, Projects | false zero |
| 2 | Dashboard `/` | `webui/src/routes/dashboard.tsx:247` (`{title} ({section.total})`) | "Active assignments (0)", "Deadlines (0)", "Appointments (0)" | false zero |
| 3 | Dashboard `/` | `webui/src/routes/dashboard.tsx:199` (`total: rows?.total ?? 0`) | the source of the false zero above | false zero |
| 4 | Dashboard `/` | `webui/src/routes/dashboard.tsx:310` (`period.data?.date ?? ""`) | "Daily briefing — " with no date | false zero |
| 5 | Dashboard `/` | `webui/src/routes/dashboard.tsx:313` | "Looking for today's briefing..." (words, not a skeleton) | placeholder, no skeleton |
| 6 | Focus `/focus` | `webui/src/routes/focus.tsx:181` (the `StatStrip` figures) | 0, 0, "0 min", "0 min" | false zero |
| 7 | Focus `/focus` | `webui/src/routes/focus.tsx:208` | "Looking for the running sessions..." (words) | placeholder, no skeleton |
| 8 | Statistics `/statistics` | `webui/src/routes/statistics.tsx:120-121` | `EmptyState title="Loading your scorecard"`: honest, but no skeleton | placeholder, no skeleton |
| 9 | Statistics `/statistics` | `webui/src/routes/statistics.tsx:414,415,419,424` and `82,89,90,320` | `?? 0` fallbacks on the KPI strip's numbers and captions | false zero (dead today, kept alive by the type) |
| 10 | Tasks `/tasks` | `webui/src/routes/tasks.tsx:96` | `query.data?.total ?? 0` | false zero |
| 11 | Projects `/projects` | `webui/src/routes/projects.tsx:87` | `query.data?.total ?? 0` | false zero |
| 12 | Journal `/journal` | `webui/src/routes/journal.tsx:148` | `query.data?.total ?? 0` | false zero |
| 13 | Contacts `/contacts` | `webui/src/routes/contacts.tsx:87` | `query.data?.total ?? 0` | false zero |
| 14 | Series `/series` | `webui/src/routes/series.tsx:108` | `query.data?.total ?? 0` | false zero |
| 15 | Project detail `/projects/:uid` | `webui/src/routes/project-detail.tsx:94` | `tasksQuery.data?.total ?? 0` | false zero |
| 16 | Every list page | `webui/src/components/table/TablePagination.tsx:45` and `:58` | "0 of 0" and "Page 1 of 1" | false zero |
| 17 | Every list page, card view | `webui/src/components/table/DataTable.tsx:1258-1277` | an empty grid where the cards are coming (the projects page's default view) | false empty |
| 18 | Profile `/profile`, Life story `/life-story` | `webui/src/components/ProfileDocument.tsx:195` | "History (0)" | false zero |
| 19 | Setup `/setup` | `webui/src/routes/onboarding.tsx:337` | "No projects yet." | false empty |
| 20 | Setup `/setup` | `webui/src/routes/onboarding.tsx:362` | "No tasks yet." | false empty |
| 21 | Setup `/setup` | `webui/src/routes/onboarding.tsx:395` | "No journal entries yet." | false empty |
| 22 | Setup `/setup` | `webui/src/routes/onboarding.tsx:422` | "No contacts yet." | false empty |
| 23 | Setup `/setup` | `webui/src/routes/onboarding.tsx:316` | "Your profile is still empty." | false empty |
| 24 | Character `/character` | `webui/src/routes/character.tsx:34` | `status.data?.enabled ?? true`: the layer reads as on before it is known | false state |
| 25 | Character `/character` | `webui/src/routes/character.tsx:82` | the XP curve arrives after the character, and an empty curve makes every band read as full: the meter says 100% | false zero |
| 26 | Task detail `/tasks/:uid` | `webui/src/components/tasks/TaskDetailPanel.tsx:157` | "Loading the entries..." (words) | placeholder, no skeleton |

Already right, and left alone: the data table's row skeletons
(`webui/src/components/table/DataTable.tsx:1068-1077`), the detail
pages' shared pending state
(`webui/src/components/detail/EntityDetailStates.tsx:10-17`), the
calendar (`webui/src/routes/calendar.tsx:150`), the settings
(`webui/src/routes/settings.tsx:136-139`), the task edit
(`webui/src/routes/task-edit.tsx:29-30`), the profile document's body
(`webui/src/components/ProfileDocument.tsx:113-114`) and the top bar's
health pill ("Checking API").

## The approach

Three rules, from the ADR:

1. A figure, a count, a caption that carries a count and a pager's
   total are drawn as a skeleton while the query that carries them is
   pending.
2. A list that has not arrived is not an empty list. The list draws
   the placeholders of the rows or the cards it is about to draw.
3. A placeholder is a skeleton and nothing else. No zero, no em dash,
   no "Loading..." text, no empty-state box.

### The shared pieces

**New: `webui/src/components/LoadingStates.tsx`** (the `components`
bucket, ADR-037 section 4). It composes the vendored `Skeleton`
primitive into the named shapes. The names are about the shape, not
about the screen:

- `StatValueSkeleton()` - the value block of a figure (`h-7 w-16`, the
  size of the `text-figure` line box).
- `CountSkeleton()` - an inline count, for a heading's count and a
  caption's count (`h-4 w-10`).
- `TextSkeleton({ lines })` - a paragraph placeholder, one `h-4 w-full`
  per line.
- `CardSkeleton()` - one card: a list's card view, a glance card
  (`h-28 w-full`).
- `PanelSkeleton()` - a block of a page: a chart (`h-32 w-full`).

Each placeholder carries `aria-busy="true"` and an `aria-label` of
"Loading", so a screen reader announces that the region is loading
rather than nothing at all.

**Changed: `webui/src/components/StatStrip.tsx`.** `StatFigure` gets a
`loading?: boolean`. A figure that is loading draws `StatValueSkeleton`
in its value slot and keeps its label and its caption. The flag is per
figure, because the dashboard's four figures are four queries and one
can arrive before the others.

**Changed: the list chain's `total`.** `total` becomes
`number | undefined` on `ListTable`, `DataTable`, `TablePagination` and
the five list tables that wrap them. `undefined` means "not known yet":
the pager draws a skeleton instead of "0 of 0", its buttons are
disabled, and the card view draws card placeholders.

The flag is the *absence of the data* (`query.data?.total`), not
`isPending`: a refetch knows the total and keeps it on screen, and only
a first load says "not known yet".

### The steps, sequenced

#### Round 1 - the anchor: the dashboard's stats

1. Create `webui/src/components/LoadingStates.tsx` with the five named
   placeholders.
2. Edit `webui/src/components/StatStrip.tsx`: add `loading?: boolean`
   to `StatFigure`; `Figure` draws `StatValueSkeleton` when it is set.
3. Edit `webui/src/routes/dashboard.tsx`:
   - `useDashboardSection` returns `total: number | undefined`
     (line 199), so the section knows the difference between "no
     tasks" and "no answer yet".
   - the strip's four figures get `loading: assignments.loading`,
     `deadlines.loading`, `appointments.loading` and
     `projectsQuery.isPending` (line 458).
   - the section heading (line 247) draws `CountSkeleton` while the
     section is loading.
   - the daily briefing's date (line 310) and its body (line 313) get
     placeholders while `period.isPending`.

#### Round 1b - the shared list chain (one change, six pages)

4. Edit `webui/src/components/table/TablePagination.tsx`: `total` is
   `number | undefined`; while it is undefined the "x of y" text and
   the "Page 1 of 1" text are `CountSkeleton`, and the buttons are
   disabled.
5. Edit `webui/src/components/table/DataTable.tsx`: `total` is
   `number | undefined` (line 319); the card view (line 1258) draws
   `CardSkeleton`s while loading instead of an empty grid. The table
   view's row skeletons stay.
6. Edit `webui/src/components/table/ListTable.tsx`: `total` is
   `number | undefined` (line 53) and passes through.
7. Edit the five list tables: `webui/src/components/tasks/TaskTable.tsx:116`,
   `webui/src/components/projects/ProjectTable.tsx:30`,
   `webui/src/components/journal/JournalTable.tsx:20`,
   `webui/src/components/contacts/ContactsTable.tsx:22`,
   `webui/src/components/series/SeriesTable.tsx:32`.
8. Edit the six list pages: `webui/src/routes/tasks.tsx:96`,
   `webui/src/routes/projects.tsx:87`, `webui/src/routes/journal.tsx:148`,
   `webui/src/routes/contacts.tsx:87`, `webui/src/routes/series.tsx:108`,
   `webui/src/routes/project-detail.tsx:94`. The `?? 0` goes; the
   count goes up as `query.data?.total`.

#### Round 2 - the remaining screens, one by one

9. Edit `webui/src/routes/focus.tsx`: the strip's four figures get
   `loading: today.isPending` (line 181); the "Active sessions" text
   placeholder (line 208) becomes `TextSkeleton`.
10. Edit `webui/src/routes/statistics.tsx`: the loading state
    (lines 120-121) becomes the page's own shape as placeholders (four
    `CardSkeleton`s for the glance and a `PanelSkeleton` for the
    chart) instead of `EmptyState title="Loading your scorecard"`;
    the dead `?? 0` fallbacks (lines 82, 89, 90, 320, 414, 415, 419,
    424) are deleted and `kpis` becomes a required prop of
    `DetailsSection`, so the type says the numbers are there.
11. Edit `webui/src/components/ProfileDocument.tsx`: the history's
    count (line 195) draws `CountSkeleton` while the history is
    pending.
12. Edit `webui/src/routes/onboarding.tsx`: the four steps' false empty
    states (lines 337, 362, 395, 422) and the profile step's line
    (line 316) are only said once the query has answered; while it is
    pending the step draws `TextSkeleton`.
13. Edit `webui/src/routes/character.tsx`: while `status.isPending` the
    page does not decide the game layer is on (line 34) and draws a
    placeholder instead; while `curve.isPending` the stat's meter
    (line 82) is a placeholder instead of a full bar.
14. Edit `webui/src/components/tasks/TaskDetailPanel.tsx`: the journal
    section's "Loading the entries..." (line 157) becomes
    `TextSkeleton`.

#### Round 3 - the optional bits (flagged, the developer may drop them)

15. `webui/src/components/FocusClock.tsx:80` and
    `webui/src/components/MobileFocusPill.tsx:47`: the running session
    is unknown on the first load, and the pill says "nothing is
    running" by showing the start button. It is a false *state*, not a
    false value, and the pill is in the shell rather than on a screen.
16. The existing inline skeletons move to the shared names, so the
    vocabulary is one: `webui/src/routes/calendar.tsx:150`,
    `webui/src/routes/character.tsx:51-52`,
    `webui/src/routes/settings.tsx:138-139`,
    `webui/src/routes/task-edit.tsx:29-30`,
    `webui/src/components/ProfileDocument.tsx:113-114`,
    `webui/src/components/detail/EntityDetailStates.tsx:10-17`,
    `webui/src/components/table/DataTable.tsx:1075`.
17. `webui/src/routes/settings.tsx:117`: "Signed in as ..." is honest
    but not animated. Leave it, or make it a placeholder.

## Files touched

New:

- `webui/src/components/LoadingStates.tsx`
- `webui/src/components/StatStrip.test.tsx`
- `webui/src/components/table/TablePagination.test.tsx`
- `docs/adr/adr-046-loading-is-a-skeleton.md` (this plan's decision)
- `docs/plans/adr-046-loading-is-a-skeleton.md` (this file)

Changed:

- `webui/src/components/StatStrip.tsx`
- `webui/src/components/table/TablePagination.tsx`
- `webui/src/components/table/DataTable.tsx`
- `webui/src/components/table/ListTable.tsx`
- `webui/src/components/tasks/TaskTable.tsx`
- `webui/src/components/projects/ProjectTable.tsx`
- `webui/src/components/journal/JournalTable.tsx`
- `webui/src/components/contacts/ContactsTable.tsx`
- `webui/src/components/series/SeriesTable.tsx`
- `webui/src/components/ProfileDocument.tsx`
- `webui/src/components/tasks/TaskDetailPanel.tsx`
- `webui/src/routes/dashboard.tsx`
- `webui/src/routes/tasks.tsx`
- `webui/src/routes/projects.tsx`
- `webui/src/routes/journal.tsx`
- `webui/src/routes/contacts.tsx`
- `webui/src/routes/series.tsx`
- `webui/src/routes/project-detail.tsx`
- `webui/src/routes/focus.tsx`
- `webui/src/routes/statistics.tsx`
- `webui/src/routes/character.tsx`
- `webui/src/routes/onboarding.tsx`
- `webui/src/routes/dashboard.test.tsx` (the regression)
- `webui/src/components/table/DataTable.test.tsx` (the card view)

Possibly changed (round 3):

- `webui/src/components/FocusClock.tsx`
- `webui/src/components/MobileFocusPill.tsx`
- `webui/src/components/detail/EntityDetailStates.tsx`
- `webui/src/routes/calendar.tsx`
- `webui/src/routes/settings.tsx`
- `webui/src/routes/task-edit.tsx`

Untouched: everything under `webui/src/components/ui/` (the vendored
layer is not hand-edited, `docs/webui-shadcn.md`), the Python side,
the API and the Streamlit surface (frozen, `AGENTS.md`).

## The tests

The rule from `AGENTS.md`: test public contracts only, follow the
regression model, keep the suite small.

- **The regression (the anchor case).**
  `webui/src/routes/dashboard.test.tsx`: while the strip's queries are
  pending the strip draws a placeholder and not "0"; the numbers
  arrive afterwards. The stub needs a variant whose promise stays
  pending. The existing test "reads the numbers from the envelope's
  total" stays as it is: it is the loaded state.
- **The stat strip's contract.**
  `webui/src/components/StatStrip.test.tsx` (new): a figure with
  `loading` draws a skeleton and no number; a loaded figure draws the
  number.
- **The pager's contract.**
  `webui/src/components/table/TablePagination.test.tsx` (new): an
  unknown `total` draws a skeleton and no "0 of 0"; a known `total`
  draws the count.
- **The card view's contract.**
  `webui/src/components/table/DataTable.test.tsx` (extend): the card
  view while loading draws the card placeholders and not an empty
  grid.

The other screens need no test of their own: they use the shared
components, and the shared components carry the contract.

## QA plan

The in-repo checks that must pass, in the order `make check` runs
them:

1. `make webui-typecheck` (`npm run typecheck`). The `total` type
   change is the reason this gate matters: every arithmetic on a total
   must handle `undefined`.
2. `make webui-lint` (`npm run lint`).
3. `make webui-test` (`npm run test`). The baseline on this branch is
   68 test files and 592 tests, all passing.
4. `make webui-build` (`npm run build`): the bundle must build, and
   the CSP rule of ADR-037 means no inline script sneaks in.
5. `make test-webui`: the SPA gate, which runs 1 to 4 together.
6. `make check`: the Python gate and the SPA gate. The change is
   frontend-only, but `make check` is what the repo calls done.

The browser checks, from `docs/webui-dev-workflow.md`:

7. `make dev-up` before touching the frontend, and take the baseline
   picture first: `make webui-shot ROUTE=/ WIDTHS=390,1440`. Seeing it
   broken first is how you know it was already broken.
8. The loading state is transient, so the harness needs a way to hold
   a response: `tools/browser.mjs`'s `openApp` gains a `slowApiMs`
   option that delays the `**/api/**` responses, and the screenshot
   harness takes it. That is a committed harness change, not a
   throwaway script.
9. After the change: `make webui-shot ROUTE=/ WIDTHS=390,768,1024,1280,1440`
   for every touched screen (`/`, `/focus`, `/statistics`, `/tasks`,
   `/projects`, `/journal`, `/contacts`, `/series`, `/profile`,
   `/setup`, `/character`, `/tasks/<uid>`), and look at the pictures.
   The widths are the ones `docs/webui-mobile-first.md` names.
10. `make webui-probe`: the table is touched (the card view and the
    pager), so the frame, table and scroll probes run.
11. Drive the behaviour: the skeleton's job is to be replaced by the
    number, and the number must not move the layout. Assert it in the
    test, and look at the picture before and after.
12. `make dev-down` when it is done. Leave no dev instance running.

## Risks

1. **The layout jumps.** A skeleton has a different size from the
   number it replaces. The strip, the heading and the pager must keep
   their size so nothing moves when the value lands. Fix the heights
   of the placeholder blocks and check the pictures at 390 and 1440.
2. **The `total` type change touches eight files.** `number` becomes
   `number | undefined` on the list chain and the five tables. Every
   place that does arithmetic on a total must handle the missing one.
   The compiler finds them all; `make webui-typecheck` is the gate.
3. **Refetch against first load.** A refetch knows the total; only a
   first load says "not known yet". If the flag is taken from
   `isPending` alone, a page change blanks the pager's count and the
   count jumps when it lands. The flag is the absence of the data
   (`query.data?.total`), never `isPending`.
4. **The pending state is hard to see.** Without a slow API the change
   looks like nothing happened, and the agent declares victory without
   looking. The harness option and the unit tests are the answer: the
   test holds the fetch pending and asserts the placeholder.
5. **A screen reader hears nothing.** A skeleton has no text. The
   placeholders carry `aria-busy` and a "Loading" label so the region
   announces itself.
6. **Reduced motion.** The pulse lives in the vendored `Skeleton`
   (`webui/src/components/ui/skeleton.tsx`), and the vendored layer is
   not hand-edited (`docs/webui-shadcn.md`). The app honours
   `prefers-reduced-motion` for its own transitions; the skeleton's
   pulse is the vendored file's business. Known limit, not fixed here.
7. **The rule covers "not arrived", not "arrived wrong".** An error
   still shows the error state, and the list chain has no error state
   today. Named here so it is not forgotten; out of scope.
8. **The empty states must survive.** "No tasks yet" is still the
   truth about data that has arrived and is empty. The change is about
   when the sentence is allowed to be said, not about the sentence.
9. **Scope.** The survey found 26 spots. The rounds above name every
   one of them, and the plan sequences them so the anchor case can be
   reviewed on its own. Round 3 is flagged as droppable.

## Not in scope

- The API and the Python side: nothing here changes what the server
  answers.
- The Streamlit surface: frozen and deprecated (`AGENTS.md`).
- The vendored layer `webui/src/components/ui/`: not hand-edited.
- An error state for the list chain.
- New npm dependencies: none. The skeleton is already vendored.
