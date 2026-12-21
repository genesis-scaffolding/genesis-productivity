# Plan: t-ownv0r - the focus page's stats strip must update when a focus session ends

Status: implemented on the branch `se/t-ownv0r-focus-stats-strip`, the
implementation commit 4a3792e, with the review round folded in (this
status paragraph, a test that pins the statistics-page call site, and
a fake-clock version of the "no wasteful polling" test). The browser
QA pass of the plan (the dev instance and the playwright countdown
check) has not been run; the unit tests are the gate. The text below
is the plan as it was written at planning time, before the work: it
describes the state of the repository then, and its "What did not
finish" section is a record of that moment, not of the state now.

Branch: `se/t-ownv0r-focus-stats-strip` (worktree at
`/home/gentran/Documents/worktrees/t-ownv0r-focus-stats-strip/genesis-productivity`).
Sync done: `git fetch origin && git merge origin/master` said "Already up to date".
No commit, no push; the developer signs off before commit.

## Goal

When a focus session ends, the stats strip at the top of the focus page
updates on its own. No manual page refresh, and no statistics refetch on
every poll tick: the statistics are refetched once, at the moment a
session ends, and not otherwise.

## What I found

The bug, and where it comes from:

- The focus page reads two things
  (`webui/src/routes/focus.tsx:53` and `:54`):
  `useRunningSession()` for the running sessions and
  `useStatistics("today")` for the strip (the strip is at
  `webui/src/routes/focus.tsx:194`). The strip's four figures are the
  completed sessions of the day, the completed tasks, and the focus and
  break minutes, all read from the one statistics query.
- `useStatistics` (`webui/src/api/queries.ts:592`) has a `staleTime` of
  30s and no `refetchInterval`. Nothing else ever invalidates it except
  the mutations that write the statistics themselves. So on a page that
  stays open, the strip shows whatever the query fetched when it
  mounted.
- `useRunningSession` (`webui/src/api/queries.ts:582`) is the 5s poll:
  `refetchInterval: 5_000`, `staleTime: 2_000`, one request per tick
  for `GET /api/v1/productivity/time_log/active`. The shell already
  mounts it (`FocusClock.tsx:77`, `MobileFocusPill.tsx:43`) and the focus
  page mounts the same query, so there is one request stream, not two
  (that is the stated design in the focus page's own docstring).
- A session ends in three ways, and only one of them is the browser's
  own write:
  1. The user presses Stop. `useStopFocusSession`
     (`webui/src/api/mutations.ts:589`) invalidates
     `queryKeys.statistics.all` on success, so the strip updates. This
     path is not broken.
  2. The countdown reaches its due time. The server's focus scheduler
     stops the session (`src/genesis/focus_scheduler/scheduler.py:275`,
     ADR-029), inside the API process. The browser never makes that
     write, so no mutation fires and nothing invalidates the
     statistics. This is the broken path, and it is the one the bug
     report is about.
  3. The session is stopped from the CLI or from another device. Same
     thing: the browser hears about it only through the poll.
- The poll is exactly the signal the browser needs. The active route
  (`src/genesis/api/routers/productivity.py:1714`) answers with the
  entries whose status is not `completed`
  (`src/genesis/caldav/time_log.py:104`), newest first. A session that
  ends leaves that list, so a session uid that was in the list and is
  gone in the next poll means "a session ended". The browser learns
  about the server-side stop within one poll interval, with no extra
  request.
- The statistics are not cheap to fetch, which is why a poll of them
  would be wasteful. `GET /productivity/statistics`
  (`src/genesis/api/routers/productivity.py:1952`) does two CalDAV
  REPORTs (the completed time log and the task list), rolls the day
  rows and rolls the scorecard window. Polling that every 5s is real
  server work per tick, so the strip must not be polled.

The same staleness exists on the statistics page
(`webui/src/routes/statistics.tsx:77` reads the same query), and one
more figure on the focus strip has its own trigger: the "Tasks
completed today" figure does not follow the focus page's own "mark the
task completed?" prompt, because `useUpdateTask`
(`webui/src/api/mutations.ts:238`) invalidates the task and event
queries but not the statistics.

## The approach

Detect the session end in the poll that already runs, and invalidate the
statistics once when it happens.

- **The signal.** The set of running session uids, compared before and
  after a poll. A uid that was there and is gone means a session
  ended. A poll that finds the same sessions, or a new session, changes
  nothing and fetches nothing.
- **The action.** One `queryClient.invalidateQueries({ queryKey:
  queryKeys.statistics.all })` at that moment. The statistics query is
  active on the focus page, so react-query refetches it right away
  (the 30s `staleTime` does not hold an invalidated query back). One
  request per session end, zero on the ticks where nothing happened.
  The key is the same one the stop mutation already invalidates
  (`queryKeys.statistics.all`), so the rule is the existing one, not a
  new one.
- **Where the rule lives.** A new exported hook in
  `webui/src/api/queries.ts`:

  ```ts
  export function useRefreshStatisticsOnSessionEnd(): void {
    const running = useRunningSession();
    const queryClient = useQueryClient();
    const uids = useMemo(
      () => (running.data?.sessions ?? []).map((session) => session.uid),
      [running.data],
    );
    const seen = useRef<Set<string> | null>(null);

    useEffect(() => {
      const current = new Set(uids);
      const before = seen.current;
      seen.current = current;
      // The first poll has no "before": the page just loaded and
      // nothing ended.
      if (!before) return;
      // A session that was running and is not running any more has
      // ended, and the statistics count the completed sessions.
      const ended = [...before].some((uid) => !current.has(uid));
      if (!ended) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.statistics.all });
    }, [uids, queryClient]);
  }
  ```

  The api layer is where the server state and its freshness live
  (`docs/webui-frontend-conventions.md`: "Data from the API -> TanStack
  Query, a hook in `webui/src/api/queries.ts`"). The rule is about the
  freshness of one query following another query's data, so it belongs
  with the queries. It subscribes to `useRunningSession` itself: that
  is the same query the shell already polls, so it adds an observer and
  no request.
- **The call site.** The focus page calls the hook once, next to its
  `useStatistics("today")`. The statistics page can call it too (one
  line plus its test stub); that is listed as an optional step, because
  the bug report is about the focus page.
- **No backend change.** The server already reports the truth; the
  browser was simply not listening for it.

### Alternatives considered

- **Poll the statistics every 5s (or every 30s).** Rejected: the
  statistics route does two CalDAV REPORTs and two rolls per call, so
  this trades a server-side cost for a fresher number the user rarely
  looks at. It is also the "wasteful re-fetching" the brief names.
- **A lighter statistics endpoint (focus figures only).** Rejected for
  this task: it is an API change, a second shape for the same data and
  a second contract to keep. One fetch per session end is cheap enough.
- **The server pushes the change (SSE or a websocket).** Rejected: a
  new transport, a new connection lifecycle, and the shell already
  polls every 5s. The poll is the channel.
- **The rule in the shell (`App.tsx`) instead of in the page.** This is
  the one real alternative, and it is a one-line move. In the shell the
  invalidation also happens when the user is on another page, so the
  statistics are marked stale for the next visit to the focus page. In
  the page the rule only runs while the page is open, and a visit to
  the focus page within 30s of the last fetch can still show the
  numbers from before the session ended (the query's own `staleTime`).
  The plan puts the rule in the page, because that is where the strip
  is and where the test can see it. If Gen wants the wider coverage,
  the hook moves to the shell and the focus page test mounts the rule
  itself.
- **Invalidate the statistics only, without watching the poll.** Not
  possible: the browser has no other signal that the server stopped a
  session.

### ADR

None. The change moves no module boundary (the hook is in the api
layer, which the routes already import), introduces no new tool and no
new pattern beyond the react-query invalidation the mutations already
use, and commits to nothing that is hard to reverse. It is a bug fix
with a local mechanism. If Gen wants the rule on the record, the ADR
number is 050 (`docs/adr/adr-050-...`); the plan can be filed as
`docs/plans/t-ownv0r-focus-stats-strip.md`, the convention for a task
plan without an ADR (`docs/plans/t-pycl35-...`, `t-nb3gcy-...`).

## Files and areas touched

Frontend (`webui/src`):

1. `api/queries.ts` - the new hook `useRefreshStatisticsOnSessionEnd()`,
   next to `useRunningSession` and `useStatistics`. It imports
   `useEffect`, `useMemo`, `useRef` from react and `useQueryClient`
   from react-query; nothing else changes in the file.
2. `routes/focus.tsx` - call the hook once. The strip itself does not
   change: it already reads `today.data`, and react-query swaps the
   data when the refetch lands. The figures keep their `loading`
   flags, so the strip shows the old numbers during the refetch and the
   new ones when it answers (ADR-046: a skeleton is for a value that is
   not known yet, not for one that is being refreshed).
3. `routes/focus.test.tsx` - the new tests (below). The existing
   `stubFetch` and its tests stay as they are; the new tests get their
   own stub, because they need a server whose running list and rollup
   the test can change.
4. `routes/statistics.tsx` (optional) - call the hook, so the
   statistics page follows the same rule. Its test stub
   (`routes/statistics.test.tsx`) answers the active route, which it
   does not today.

Backend: nothing. No Python file changes, no API change, no schema
change.

Optional, and a separate staleness path (flagged for Gen's decision):

5. `api/mutations.ts` - `useUpdateTask` invalidates
   `queryKeys.statistics.all` when the patch completes a task, so the
   strip's "Tasks completed today" figure follows the focus page's own
   "mark the task completed?" prompt. Today that prompt leaves the
   figure stale until the page is reloaded. This is the same class of
   bug (the strip does not follow the server) but a different trigger
   (a task completion, not a session end), and it touches the
   mutations, which every page shares.

Docs:

6. `docs/plans/t-ownv0r-focus-stats-strip.md` - this plan, copied into
   the repository with the implementation (the convention for a task
   plan). No ADR (see above).

Not touched: `webui/src/components/StatStrip.tsx` (it renders what it
is given), the vendored `components/ui/` layer, the providers, the
Streamlit surface (frozen, ADR-037), the Python backend.

## The tests

In `webui/src/routes/focus.test.tsx`:

1. "the strip follows a session that ends on the server". The stub's
   running list drops the session (the server stopped it) and its
   rollup then reports one more completed session. The test drives a
   poll with `client.invalidateQueries({ queryKey:
   queryKeys.timeLog.active })` (the same request the 5s interval
   makes) and asserts that the "Sessions today" figure of the strip
   changes from 1 to 2, and that the statistics endpoint was called
   twice.
2. "the statistics are not refetched while the session runs". The
   statistics endpoint is called once on mount; two more poll ticks
   with the same running session leave the count at 1. This is the
   "no wasteful polling" half of the bug, and it is the test that fails
   if someone reaches for a `refetchInterval` on the statistics.

The test needs the `QueryClient` that `renderFocus` builds, so
`renderFocus` returns it (or takes it as an argument). The new stub is
a small addition next to `stubFetch`: a mutable `{ sessions,
completed }` state plus a call log.

## QA plan

In-repo gates, all in the worktree:

- `make webui-typecheck` (tsc --noEmit)
- `make webui-lint` (eslint, with the react-hooks rules)
- `make webui-test` (vitest)
- `make test` (the Python unit tests; nothing in Python changes, so
  this is a "stays green" gate)
- `make check` (the Python gate and the SPA gate, the SPA gate includes
  `npm ci`, the type check, the build, the lint and the tests)

The baseline at the synced commit is green and was measured: 76 test
files, 708 tests pass, `tsc --noEmit` and `eslint .` clean.

Browser verification, per `docs/webui-dev-workflow.md`, on the dev
instance (fake data only):

1. `make dev-up`, `make dev-info`. A baseline picture of the unchanged
   thing first: `make webui-shot ROUTE=/focus WIDTHS=390,1440`.
2. Drive it with `playwright-cli` (log in with `dev_user` /
   `dev_password`):
   - open `/focus`, read the strip's numbers;
   - start a one minute countdown (Start session -> Work, duration 1,
     Start). The overlay opens on it;
   - wait for the countdown to reach zero. The server's scheduler
     stops it (ADR-029), within about 5s of the due time;
   - the strip's "Sessions today" (and the focus time) must go up by
     one within about 5s of that, without a reload. Assert the number,
     not the picture.
3. The other way round: with a session running and nothing ending, the
   strip must not flicker and the network log must show no repeat of
   `GET /api/v1/productivity/statistics` on the ticks (the unit test is
   the gate for this; the browser is the eyes on it).
4. `make webui-probe` (the committed probes) and a picture of the
   changed thing at the widths it changes at:
   `make webui-shot ROUTE=/focus WIDTHS=390,1440`. A page that
   reported console errors or failed requests is not a clean page.
5. `make dev-reset` (the countdown wrote to the instance) and
   `make dev-down`. Leave no dev instance running. Hand Gen the dev
   URL (`make dev-info`) while it is up.

## Risks and open decisions

- **A second fetch on a manual stop.** The stop mutation already
  invalidates the statistics, and the poll then sees the session leave
  the list and invalidates again: two requests, a few seconds apart,
  on a stop the user pressed. It is not a poll (it happens once per
  session end, not per tick), but it is a duplicate. The alternatives
  are worse: dropping the mutation's invalidation delays the strip by
  up to 5s after a manual stop. Accepted as is, unless Gen wants the
  rule to skip a session the browser itself stopped.
- **A session shorter than the poll interval is missed.** A session
  that starts and ends between two polls (under 5s) leaves no trace in
  the running list, so the strip does not learn about it until the
  next change or a reload. A focus session is never that short in
  practice (the shortest countdown the dialog allows is one minute),
  and the window is the poll interval, not the session length.
- **A background tab is throttled.** The browser throttles timers in a
  hidden tab, so the poll slows down and the strip updates later. The
  same is true of the clock today; nothing new.
- **The invalidation covers the whole statistics family.**
  `queryKeys.statistics.all` is the prefix `["statistics"]`, so the
  statistics page's query for its own period is marked stale too. It
  refetches only if it is mounted and active, which is the same thing
  the stop mutation already does. No behaviour change beyond the fix.
- **The strip shows the old numbers during the refetch.** There is no
  spinner and no flash: the figures keep their values until the new
  data lands. ADR-046 reserves the skeleton for a value that is not
  known yet.
- **The "Tasks completed today" figure is a separate trigger.** The
  completion prompt on the focus page completes a task and leaves that
  figure stale. Step 5 of the plan is optional and covers it; it is a
  different bug from the one in the brief, so it can also be a
  follow-up.
- **Where the rule lives.** Page (recommended) or shell (wider
  coverage, one line apart). The plan picks the page and says why.
- **Scope.** One hook, one call site, two tests, no backend change, no
  new dependency, no new endpoint, no new provider, no change to the
  StatStrip component.

## What ran

```
git fetch origin && git merge origin/master        # Already up to date
npm ci                                             # the SPA's dependencies
npm run typecheck                                  # clean
npm run lint                                       # clean
npm test                                           # 76 files, 708 tests, green
```

Two throwaway experiments, both deleted afterwards (the worktree is
clean, `git status` shows nothing):

- a scratch vitest file that mounted the rule and drove the poll by
  hand: an unchanged poll and a poll that finds a new session leave
  the statistics alone, and a poll that finds the session gone
  refetches them exactly once;
- a scratch copy of the planned hook, checked with `npx eslint` and
  `npx tsc --noEmit` (both clean), and a scratch test that rendered the
  real focus page with the rule installed: the strip's "Sessions today"
  went from 1 to 2 after the session left the active list, and the
  statistics endpoint was called twice, once per change.

## What did not finish

- Nothing is implemented. No repository file was changed, nothing was
  committed, no branch was pushed.
- No ADR was written (see above): the decision does not clear the
  bar in `AGENTS.md`. Say the word and the plan is filed as
  `docs/adr/adr-050-...` with `docs/plans/adr-050-...`.
- The browser verification was not run: this is an investigate and
  plan pass, and the dev instance was never started. The unit-level
  evidence for the mechanism is in "What ran"; the browser pass is in
  the QA plan.
- The Python gate (`make test`, `make typecheck`, `make lint`) was not
  run in this pass: nothing in Python changes, and the plan lists them
  as a "stays green" gate for the implementation.
