# Plan: Extend the filters for tasks (t-nb3gcy)

Task: add a "no project" filter and a "recurrence series" filter to the
task list. Repo: `genesis-productivity`, worktree branch
`se/t-nb3gcy-task-filters`, synced with `origin/master` at `cccabc5`
(fast-forward, no conflicts).

Status: implemented on the branch above, with the review round folded
in. The two filters are `has_project` and `has_series`, in the API and
in the URL alike. The last section ("What was NOT done") describes the
state at planning time, before the work.

The review round changed three things this plan did not say:

1. The desktop popover had no height budget, so the taller panel
   pushed its last rows (and the "Clear all the filters" button)
   below the fold. The popover now carries the height Radix gives it
   and scrolls.
2. The project list grew a "With project" row as well: the chip of
   that state was otherwise unreachable from the UI.
3. The probe `tools/filter-panel-probe.mjs` was added: it opens the
   panel at 1440x900 and 1280x720 and says in a real browser that
   every filter is reachable and that the clear button lands.

## Goal

Two new filters on the global Tasks list, both server-driven per
ADR-038 convention Q (the API owns the domain rules; the SPA only
encodes them into the URL and the query string):

1. **No project.** Find tasks that are not linked to any project
   (`task.project_id is None`). The existing `project_id` filter can
   only match one project or none-at-all (absent); there is no way to
   ask for the absence of a link.
2. **Recurrence.** Find tasks by their membership in a recurrence
   series: only occurrences, or only ordinary tasks that are not part
   of any series (`task.recurrence_series_uid`). The existing
   `series_uid` filter matches one series exactly; there is no way to
   ask "is / is not in any series".

## Current state (investigation findings)

- API filter surface: `GET /api/v1/productivity/tasks` in
  `src/genesis/api/routers/productivity.py` (`list_tasks`, line 533).
  Equality filters are plain `Query` params (`project_id`,
  `series_uid`, `status`); date windows are `_start`/`_end` pairs.
  Precedent for a boolean query param exists (`active_only` on the
  time-log list, line 1454).
- Facade: `CalDAVFacade.list_tasks` (`src/genesis/caldav/facade.py`
  line 143) delegates to `src/genesis/caldav/tasks.py:list_tasks`.
  Positive equality filters are pushed server-side via
  `searcher.add_property_filter("X-PROJECT-ID", ..., operator="==")`
  and the same for `X-RECURRENCE-SERIES-ID`. Negation cannot be
  expressed with `==`; there is no `is-not-defined` push in this code
  path, so negative filters must be applied client-side, exactly like
  the completed_at window and the per-field date windows already are
  (the router documents this pattern).
- Mock backend: `tests/mock_caldav.py:MockCalDAVFacade.list_tasks`
  (line 188) mirrors the real facade's signature and applies filters
  in memory. It must learn the new params, or unit tests through the
  `api_server` fixture break.
- Recurrence model: `Task.recurrence_series_uid` (entity
  `src/genesis/entities/task.py`, stored as `x-recurrence-series-id`,
  ADR-033). The wire `TaskOut.recurrence` block is built from the
  loaded series record (`_task_recurrence_to_wire`); `recurrence: null`
  means ordinary task or a gone series. For filtering, the raw
  `recurrence_series_uid` on the entity is the right predicate; the
  series existence check is already what `_task_recurrence_to_wire`
  does for display.
- Frontend filter chain:
  - URL codec: `webui/src/lib/filters.ts` (`TaskFilters`,
    `taskFiltersFromSearchParams` / `taskFiltersToSearchParams`).
    Unknown params are ignored by design.
  - Page: `webui/src/routes/tasks.tsx` reads the URL, writes defaults,
    passes `project_id`/`q`/`from`/`to` into `useTaskList`.
  - Query builder: `webui/src/api/queries.ts` (`TaskListQuery`,
    `useTaskList`) builds the query string via
    `webui/src/lib/query-params.ts:buildCollectionQuery` (equality
    filters as repeated params).
  - UI: `webui/src/components/tasks/TaskFilterPanel.tsx` (panel +
    condition chips + `clearTaskFilters`) and
    `webui/src/components/tasks/task-filter-controls.tsx` (the
    control pieces: `TaskProjectList` has an "Every project" row that
    can gain a "No project" row). `TaskTable.tsx` wires the panel,
    the chips and the clear button.
  - `TaskTable` is reused by `project-detail.tsx` (project filter
    hidden via `hiddenFilters`), `dashboard.tsx` (all filters hidden)
    and the onboarding flow. New controls must respect the same
    `hiddenFilters` mechanism; on the project detail page both new
    filters are meaningless (a task there always has the page's
    project) so they should be hidden there too.
- Dev fixture `docs/dev-fixture.json` already covers both cases: a
  `no-project` task (no project, no series) and two `recurrent` tasks
  (series, no project). The other 11 tasks all have projects, so the
  "no project" filter has a visible result set on the dev instance.
- Tests: API integration tests live in `tests/test_api.py` (mock
  fixture `api_server`, real-Radicale `api_server_real`); convention
  tests in `tests/test_api_conventions.py`; SPA tests in vitest
  (`webui/src/lib/filters.test.ts`,
  `webui/src/components/tasks/TaskFilterPanel.test.tsx`,
  `webui/src/routes/tasks.test.tsx`). QA gates: `make check`
  (Python gate + SPA gate), `make dev-up`/`dev-down` +
  `make webui-shot` for the visual loop per `docs/webui-dev-workflow.md`.
- ADR check: this adds query parameters and a UI control inside the
  existing conventions. No module boundary change, no new pattern, no
  hard-to-reverse commitment. **No ADR needed** (per AGENTS.md: "a new
  field ... do not need an ADR"). No plan file in `docs/plans/` either:
  this plan is the deliverable; if the developer wants it committed,
  it would go in as `docs/plans/t-nb3gcy-task-filters.md` at
  implementation time.

## Approach

### 1. API: two new query params on `GET /productivity/tasks`

Add to `list_tasks` in `src/genesis/api/routers/productivity.py`:

- `has_project: Annotated[bool | None, Query()] = None`
  - `has_project=true` -> keep tasks with `project_id` set.
  - `has_project=false` -> keep tasks with `project_id is None`.
  - absent -> no change.
- `has_series: Annotated[bool | None, Query()] = None`
  - `has_series=true` -> keep tasks with `recurrence_series_uid` set.
  - `has_series=false` -> keep tasks with `recurrence_series_uid is None`.
  - absent -> no change.

Naming follows the existing vocabulary (`project_id`, `series_uid`,
`active_only`): a boolean presence filter spelled `has_*`, tri-state
(`true`/`false`/absent), consistent with `active_only` being a bool
Query param. Alternative considered: `project_id=none` sentinel value
- rejected: overloads a string param, breaks the `==` push, and is
  harder to type on the client. Alternative: `is_null=project_id`
  generic mechanism - rejected: speculative generalisation, two
  filters do not justify it.

Application: both filters are applied client-side in the router, after
the facade call, next to the existing per-field window filtering,
because absence cannot be pushed with `add_property_filter("==")`.
(Optionally the `has_project=true` half could be left to the caller,
but applying both in one place keeps the semantics in one block.)
The facade signature stays untouched: the filters are properties of
the collection query, and the router is where every other
client-side filter already lives. This keeps `CalDAVFacade.list_tasks`
and `MockCalDAVFacade.list_tasks` unchanged, which shrinks the blast
radius. (If the developer prefers facade-level support for symmetry
with `project_id`/`series_uid`, the same params can be threaded
through `facade.py`, `tasks.py` and `mock_caldav.py` instead; the
plan's tests do not change either way.)

Update the endpoint docstring/OpenAPI description so the new params
are documented (the conventions test only pins the shared text and
the core params, so no convention test breaks).

### 2. SPA: URL codec, query builder, panel, chips

- `webui/src/lib/filters.ts`:
  - Extend `TaskFilters` with `project: "any" | "none" | string`
    semantics *without* breaking the existing string: keep
    `project: string` and add a separate tri-state field, e.g.
    `projectPresence: "any" | "has" | "none"` (default `"any"`), and
    `seriesPresence: "any" | "has" | "none"` (default `"any"`).
    URL spelling: `project=none` is ambiguous with a uid, so use
    dedicated params: `no_project=true` is ugly; better
    `project=none` reserved? No: a project uid always matches
    `p-xxxxxx` (ADR-016 typed uids), but reserving a magic value is
    fragile. Chosen spelling: `has_project=true|false` and
    `has_series=true|false` in the URL, mirroring the API names
    (the URL is the user's state; one spelling across URL and API is
    the simplest convention and the codec translates 1:1).
  - `taskFiltersFromSearchParams` / `taskFiltersToSearchParams`:
    read/write the two params; unknown params still ignored.
- `webui/src/api/queries.ts`: `TaskListQuery` gains
  `has_project?: boolean` and `has_series?: boolean`; `useTaskList`
  passes them through `filters:` of `buildCollectionQuery` (booleans
  serialise as `true`/`false` - check `buildCollectionQuery` handles
  `boolean`; it currently types `EqualityFilters` as
  `string | string[] | undefined`, so widen it to include `boolean`
  or coerce with `String(value)`; prefer widening the type, it is a
  one-line change in `query-params.ts` plus a unit test case).
- `webui/src/routes/tasks.tsx`: pass the two new fields from the
  filter set into `useTaskList`; `setFilters` writes/deletes the new
  params.
- `webui/src/routes/project-detail.tsx`: add both keys to
  `hiddenFilters` (a task on a project page always has that project;
  "no project" and "in a series" are not the page's question). Also
  pass nothing new to `useTaskList` there.
- `webui/src/components/tasks/task-filter-controls.tsx`:
  - `TaskProjectList`: add a "With project" and a "No project" row
    next to "Every project" (selection model: exactly one of Every
    project / With project / No project / a named project). The
    "With project" row is there because the chip of that state has to
    be reachable from the UI, not only from a hand-edited URL.
  - New small control `TaskSeriesList` (or a two-row toggle):
    "Any", "In a series", "Not in a series". Follow the existing
    row-with-Check pattern.
- `webui/src/components/table/FilterButton.tsx`: the desktop popover
  gets a budget (`max-h-(--radix-popover-content-available-height)`)
  and a scroll (`overflow-y-auto`), so the panel never reaches below
  the fold and every row of it stays reachable.
- `webui/src/components/tasks/TaskFilterPanel.tsx`:
  - Add the two sections (respect `hiddenFilters` keys
    `has_project` / `has_series` - the `hiddenFilters` prop type is
    `Array<keyof TaskFilters>`, so the new fields must be keys of
    `TaskFilters`; name the fields `project_presence`-style in camel:
    `hasProject`, `hasSeries`, and use those as the hiddenFilters
    keys).
  - `buildTaskConditions`: chips "No project" / "In a series" /
    "Not in a series", removable back to "any".
  - `clearTaskFilters`: reset the two new fields to "any" (it already
    resets via `EMPTY_TASK_FILTERS`, so updating the empty constant
    covers it).

### 3. Tests

Per the repo's regression-model convention (test the public
contracts this change introduces):

- `tests/test_api.py` (mock `api_server` fixture):
  - `has_project=false` returns only tasks without `project_id`;
    `has_project=true` returns only linked ones; absent returns all.
  - `has_series=false` returns only ordinary tasks; `has_series=true`
    returns only occurrences.
  - Combined with an existing filter (e.g. `status`) to pin AND
    semantics.
  Use `api_server_with_mock` to seed tasks with and without
  project/series (the mock's `create_task` already accepts
  `project_id`; series membership can be seeded by creating a task
  with `recurrence_series_uid` set directly in the mock store, or via
  the recurrence fixtures used in `test_api_recurrence.py` - prefer
  the simplest seeding that the mock supports).
- `webui/src/lib/filters.test.ts`: round-trip of the new params,
  unknown-param tolerance, equality.
- `webui/src/lib/query-params.test.ts`: boolean equality filter
  serialises as `has_project=false`.
- `webui/src/components/tasks/TaskFilterPanel.test.tsx`: the new
  controls render, selection changes the filter set, chips appear and
  are removable, `hiddenFilters` hides them.
- `webui/src/routes/tasks.test.tsx`: the URL params reach the mocked
  fetch as query params.

No new integration (real Radicale) test: the filters are applied
client-side in the router, so the mock-backed API tests cover the
contract; a real-server test would only re-test Radicale.

### 4. Manual / visual QA (per `docs/webui-dev-workflow.md`)

1. `make dev-up`, `make dev-info`, open `/tasks` at the dev URL.
2. `make webui-shot ROUTE=/tasks WIDTHS=390,1440` before and after;
   look at the pictures.
3. Interact: open the filter popover, pick "No project" - the table
   must show the `no-project` fixture task (and the two recurrent
   ones, which also lack a project); pick "In a series" - the two
   `recurrent` fixtures; combine with a status.
4. `make webui-probe` (frame/table/scroll probes still pass) and
   `make webui-filter-panel-probe`: the open panel at 1440x900 and at
   1280x720, with the pictures of it in `.dev/screens`.
5. `make dev-reset` (the filters write nothing to data, but reset is
   the rule), `make dev-down`.
6. Give the user the dev URL.

## Files touched (implementation)

Backend:
- `src/genesis/api/routers/productivity.py` (two params + client-side
  filter block + docstring)

Frontend:
- `webui/src/lib/filters.ts` (+ `filters.test.ts`)
- `webui/src/lib/query-params.ts` (+ `query-params.test.ts`) if the
  boolean widening goes there
- `webui/src/api/queries.ts`
- `webui/src/routes/tasks.tsx` (+ `tasks.test.tsx`)
- `webui/src/routes/project-detail.tsx` (hiddenFilters only)
- `webui/src/components/tasks/task-filter-controls.tsx`
- `webui/src/components/tasks/TaskFilterPanel.tsx`
  (+ `TaskFilterPanel.test.tsx`)
- `webui/src/components/table/FilterButton.tsx`
  (+ `FilterButton.test.tsx`): the popover's budget

Tests:
- `tests/test_api.py`

Probes:
- `tools/filter-panel-probe.mjs` (new), wired into `make webui-probe`
  through `make webui-filter-panel-probe`

Not touched: `src/genesis/caldav/*`, `tests/mock_caldav.py` (unless
the developer chooses the facade-threading variant), the Streamlit
legacy UI (frozen), `docs/dev-fixture.json` (already covers both
cases).

## QA plan (gates that must pass)

- `make lint` (ruff), `make typecheck` (pyright), `make test`
  (unit tests; the new API tests run on the mock fixture).
- `make test-webui` (npm ci already done via lockfile; tsc, eslint,
  vitest, vite build).
- `make check` (both gates) before handing control back.
- The dev-instance visual loop above.
- `make test-integration` is optional here (no real-server behaviour
  added); run it only if the developer wants the full belt.

## Risks

- **URL spelling clash.** `project=none`-style magic values would
  clash with real uids; the plan avoids this with dedicated
  `has_project`/`has_series` params. Residual risk: none known; the
  codec ignores unknown params, so old URLs keep working.
- **`buildCollectionQuery` boolean typing.** `EqualityFilters` is
  typed `string | string[] | undefined`; passing booleans needs the
  one-line widening (or string coercion). Small, tested.
- **Series semantics edge.** A task whose `recurrence_series_uid` is
  set but whose series record was deleted shows `recurrence: null` on
  the wire today. The new filter keys on the raw entity field, so
  such an orphan occurrence counts as "in a series" while the table
  shows no recurrence badge. This matches the stored data (the task
  is linked to a series) and is the defensible semantics; note it in
  the PR description. Alternative (key on series existence) would
  need a series lookup per row and changes nothing for the user's
  stated need.
- **Project detail page.** If the new controls accidentally appear
  there, "No project" would always return an empty list on a project
  page. Mitigated by adding both to `hiddenFilters` there and by the
  panel test.
- **Scope creep.** The task names exactly two filters. No other
  filter changes (priority, status extras, etc.) are in scope.

## What was NOT done (honest report)

- Nothing implemented, nothing committed, nothing pushed.
- No ADR written (decision: not architecturally significant; see
  above). No file added to `docs/plans/` either, since the repo
  convention is that plans are committed with the change; this file
  lives in /tmp as instructed.
- Sync performed: `git fetch origin && git merge origin/master`
  fast-forwarded the branch from `004e2be` to `cccabc5`
  (2 commits: the calendar-invalidation merge and its fix). No
  conflicts. Working tree clean before and after.
- The `make check` gates were not run (planning-only task; no code
  changed).
