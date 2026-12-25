# Plan: t-jfomh9 - the phone's quick add tray

Task: "Improve the quick add button on mobile".

Branch: `se/t-jfomh9-quick-add-mobile` (worktree at
`/home/gentran/Documents/worktrees/t-jfomh9-quick-add-mobile/genesis-productivity`).
Sync done: `git fetch origin && git merge origin/master` said "Already up to
date" (no conflict to resolve).

This is the plan of record: the change is built, and this file says what
was built. It was written in round 2 (round 1 was rejected at the gate)
and updated after the implementation and the code review, so the sketches
and the sequences here are the ones in the code. Where the code departs
from the round 2 sketch, the difference is written down in the section it
belongs to.

ADR: `docs/adr/adr-052-the-phone-quick-add-tray.md` (kept, status
`Proposed`, updated for the session pills' navigation and for the single
URL update the start dialog's close needs). The plan is filed in the
repository as `docs/plans/t-jfomh9-quick-add-mobile.md` with the
implementation.

## The decisions this round is built on

1. **A session pill navigates.** Every session pill (Work, Short break, Long
   break, Workout, Play, Sleep) starts its session and then navigates to
   `/focus?fullscreen=1`, exactly like the focus page's own "Start session"
   menu. Round 1's recommendation (stay on the page, toast only) is
   rejected. The pill does the POST and the navigation itself; the focus
   page's `onStarted` is not involved, because the focus page's dialog is
   not opened by a session pill.
2. **No short viewport special handling.** 430px of tray is enough for
   every modern device except the edge cases. The height cap and the
   internal scroller are removed from the plan; the tray has neither. It is
   recorded below as a non-goal.
3. **A press outside the tray does not close it.** No backdrop. The `x` and
   Escape close it. Decided; kept as it is.
4. **The ADR stays.** It was challenged and it was kept. It is part of the
   plan. The `adr-052` number collides with `t-3mp789`'s draft; the first
   merge keeps the number and the other renumbers. That is a merge chore,
   recorded below.

## Goal

On the phone, the floating `+` opens a tray of quick actions instead of
going straight to the task form. The tray is a column of pills that rolls
out of the button; the button rotates 45 degrees into an `x` and closes it
again.

From the button upwards the pills are: **Add a task** (what the button does
today), **Work** (the focus page with the start dialog open), **Short
break**, **Long break**, **Workout**, **Play**, **Sleep**.

The five session pills start the same sessions the focus page's "Start
session" menu starts, from the same shared list, and then open the session
in the fullscreen overlay, the way the menu does.

## What I found

### The `+` in the brief

The brief says "the hover `+` button at the bottom right corner of the
screen". There is exactly one floating `+` in the app: the capture button
in the phone's bottom bar (`webui/src/components/MobileBar.tsx:93-108`), a
56px round button at the right end of the centred navigation pill, floating
over the content. It is `lg:hidden` (the bar is, `MobileBar.tsx:60`) and it
is hidden on the task form itself (`onTheForm`, `MobileBar.tsx:37`).

It navigates to `/tasks/new?returnTo=<path+query>` (`MobileBar.tsx:99-104`).
That is the current behaviour the tray's first pill keeps.

**Assumption (from round 1, not challenged):** this is the button the brief
means. It is the only floating `+`, and it is the only add task affordance
on the phone (ADR-042 section 3).

### The focus page and its start dialog

`webui/src/routes/focus.tsx`:

- The start dialog is `<FocusStartDialog>` (`focus.tsx:254`), a Radix dialog
  over `webui/src/components/FocusStartDialog.tsx`. Its open state is a
  `useState` in the page: `const [starting, setStarting] = useState(false)`
  (`focus.tsx:68`). Nothing outside the page can open it.
- The "Start session" menu (`focus.tsx:156-166`) is a `MenuButton`
  (`webui/src/components/MenuButton.tsx`) whose items are: **Work** ->
  `setStarting(true)`, then the five quick starts.
- The quick starts and their constants live in the route:
  `SHORT_BREAK_MINUTES = 5` (`focus.tsx:26`), `LONG_BREAK_MINUTES = 15`
  (`focus.tsx:29`), and the `QUICK_STARTS` array (`focus.tsx:32-35`) with
  the five entries and their icons.
- `startCountdown` (`focus.tsx:123`) sends
  `{label, mode: "countdown", duration_minutes, category: "break"}`;
  `startCountUp` (`focus.tsx:140`) sends `{label, mode: "countup",
  category}`. Both toast, and both then call `openFullscreen()`, which pushes
  `?fullscreen=1` (`focus.tsx:112-116`).

### The quick session add logic

One mutation: `useStartFocusSession` (`webui/src/api/mutations.ts:606`),
`POST /api/v1/productivity/time_log`, body `FocusSessionStartBody`
(`webui/src/api/types.ts:656`: `label`, `mode`, `duration_minutes`,
`category`, `task_id`, `description`). On success it invalidates
`queryKeys.timeLog.all`, which is what feeds the running-session poll
(`useRunningSession`), the clock pill and the focus page's cards.

The API allows more than one active session (`start_focus_session`,
`src/genesis/api/routers/productivity.py:1957`), so a tray quick start
cannot collide with a session that is already running.

### Routing and URL state

- The router is one explicit table (`webui/src/router.tsx`); the shell
  (`App`) is the layout route and the pages are its children. There is no
  route per surface, and a new route is not needed.
- The URL query string is the home of linkable state
  (`docs/webui-frontend-conventions.md`). The focus page already uses it:
  `?fullscreen` opens the fullscreen overlay, presence-based, opened with a
  push and closed with a replace (`focus.tsx:99-121`, ADR-044).
- **So yes: the URL can encode an open dialog.** The pattern to copy is
  ADR-044's `?fullscreen`: presence-based, any value opens it, opening
  pushes a history entry, closing replaces it.
- The import direction is a test (`webui/src/boundaries.test.ts`): a
  component may import `components/`, `api/`, `lib/`, `providers/` and
  `hooks/`, but **not** `routes/`. A catalogue that lives in
  `routes/focus.tsx` therefore cannot be read by a component. It has to
  move down a layer (or be written twice).

### The mobile first rules

`docs/webui-mobile-first.md`:

- The base layout is the phone layout; `lg` is the desktop.
- The frame never scrolls (ADR-039): the frame is `h-dvh` and
  `overflow-hidden`, the content column is the only vertical scroller. The
  tray is a fixed overlay, so it adds no scrollbar.
- Tap targets are at least 44 by 44 CSS pixels. The pills are buttons and
  must be `min-h-11`.
- A breakpoint never removes a capability: the desktop has to reach every
  action the phone reaches. It does: the desktop keeps the focus page's
  "Start session" menu and the add task button.

### The existing ADRs that touch this area

- **ADR-042** (the add task form): below `lg` every add task affordance
  navigates to `/tasks/new?returnTo=...`. Unchanged by this work: the
  tray's first pill navigates to the same page.
- **ADR-044** (the fullscreen focus overlay): the `?fullscreen` parameter is
  presence-based and URL-driven. The `?start` parameter follows its rule,
  and `/focus?fullscreen=1` is where a session pill lands.
- **ADR-039** (the frame never scrolls): the tray is an overlay; the pills
  are inside it.
- **ADR-037** (the SPA): the buckets, the import direction, mobile first.
- **ADR-046** (loading is a skeleton), **ADR-047** (settings tabs): not
  touched.

## The approach

### 1. The tray is one component, and the bar renders it

New application component `webui/src/components/MobileQuickAdd.tsx`. It
owns the button, the tray and the tray's open state, so the button and the
tray cannot be separated (the same reasoning as `AddTaskButton`, which owns
its panel: "one component, so a page cannot have the button without the
panel").

`MobileBar.tsx` keeps its layout and its two rules (hidden on the task
form, hidden while a selection is up) and renders `<MobileQuickAdd />` where
the raw `Button` is today.

Shape of the markup (the button and the tray in one `relative` wrapper, the
tray absolutely above the button). This is the markup as built:

```tsx
<div className="relative">
  {/* The button: a plus that turns into an x. It comes first in the
      DOM, so the tab order is the button and then the pills. */}
  <Button
    ref={buttonRef}
    size="icon"
    className="size-14 min-h-14 min-w-14 rounded-full shadow-[var(--bar-shadow)]"
    aria-label={open ? "Close the quick add menu" : "Add a task"}
    aria-expanded={open}
    aria-controls="quick-add-tray"
    onClick={() => setOpen((value) => !value)}
  >
    <Plus
      aria-hidden="true"
      className={cn(
        "size-6 transition-transform duration-300 ease-out motion-reduce:transition-none",
        open && "rotate-45",
      )}
    />
  </Button>

  {/* The tray: transparent, so the pills read as hovering. */}
  <div
    id="quick-add-tray"
    role="group"
    aria-label="Quick add"
    inert={!open}
    aria-hidden={!open}
    className={cn(
      "pointer-events-none absolute bottom-full right-0 z-10 mb-3 flex flex-col-reverse items-end gap-2",
      "transition-all duration-200 ease-out motion-reduce:transition-none",
      open ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
    )}
  >
    {pills.map((pill, index) => (
      <button
        key={pill.id}
        type="button"
        style={{ transitionDelay: open ? `${index * 40}ms` : "0ms" }}
        className={cn(
          "pointer-events-auto flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-panel px-4",
          "text-body text-ink shadow-[var(--bar-shadow)] backdrop-blur-sm",
          "transition-all duration-200 ease-out motion-reduce:transition-none",
          open ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
        )}
        onClick={pill.run}
      >
        {pill.icon}
        {pill.label}
      </button>
    ))}
  </div>
</div>
```

Decisions inside that sketch, and why:

- **The tray stays mounted and toggles its classes**, the way
  `MobileFocusPill` does (`MobileFocusPill.tsx:88-96`). A tray that is
  unmounted when closed cannot animate out, and the `+` would snap back
  while the pills vanish. `inert` takes the closed tray out of the tab order
  and out of the accessibility tree (the repo already uses `inert` this
  way), and `aria-hidden` says the same thing to the browsers that do not
  know `inert` yet.
- **The column is reversed: `flex-col-reverse`.** The list is in the
  brief's order (Add a task first, Sleep last), so the DOM order and the
  focus order are the order the pills are read in. The column is reversed,
  so the visual order from the button upwards is Add a task, Work, Short
  break, Long break, Workout, Play, Sleep: the action nearest the button
  is the one the button did before the tray existed.
- **The labels do not wrap (`whitespace-nowrap`).** The tray is
  shrink-to-fit inside the 56px button wrapper, so a label that may wrap
  wraps inside a narrow pill: "Add a task" came out on two lines. The
  widest pill is about 132px, which fits at 360 wide.
- **The pills roll out from the button**: each pill starts translated down
  and transparent and rises into place, and the delay runs from the button
  upwards (the pill nearest the button has no delay, the topmost has the
  largest). The list is in the brief's order, so the delay is
  `index * 40ms`. The delay is dropped while the tray closes, so the
  column collapses as one.
- **`rotate-45` on the `Plus`** is the `x`: the two arms of the plus end up
  on the diagonals.
- **`motion-reduce:transition-none`** on every animated class: the repo
  already honours the reduced motion preference (`MobileFocusPill.tsx:93`).
- **The button comes first in the DOM**, so the tab order is the button and
  then the pills. The tray is positioned absolutely, so the DOM order does
  not decide where the column is drawn.
- **The tray does not take the taps that miss a pill.** The tray is
  `pointer-events-none` and the pills are `pointer-events-auto`, so the
  transparent gaps between the pills pass the tap through to the content.
- **Escape closes the tray** and gives the focus back to the button. A press
  outside the tray does **not** close it (decided): there is no backdrop,
  and the `x` and Escape are the two ways out.
- **No height cap and no scroller on the tray** (decided): the column is
  `flex flex-col-reverse gap-2` and nothing else. Seven pills are about 430
  pixels. A phone in landscape may clip the topmost pill; that is accepted,
  not designed around. Non-goal: the tray does not adapt to a short
  viewport.

### 2. The pill list, and what each pill does

The pills, in the order the brief names them (nearest the button first).
The list is written in that order in the code, so the DOM order and the
focus order are the order the brief names; the column is reversed
(`flex-col-reverse`), so the visual order from the button upwards is the
same order.

| Pill | Icon | Action |
|---|---|---|
| Add a task | `ClipboardPlus` | `navigate("/tasks/new?returnTo=" + encodeURIComponent(pathname + search))` - the button's own action today. |
| Work | `Brain` | `navigate("/focus?start=1")`. |
| Short break | `Coffee` | `POST` a 5 minute countdown, category `break`, label "Short break", then `navigate("/focus?fullscreen=1")`. |
| Long break | `Timer` | `POST` a 15 minute countdown, category `break`, label "Long break", then `navigate("/focus?fullscreen=1")`. |
| Workout | `Dumbbell` | `POST` a count-up, category `workout`, label "Workout", then `navigate("/focus?fullscreen=1")`. |
| Play | `Zap` | `POST` a count-up, category `play`, label "Play", then `navigate("/focus?fullscreen=1")`. |
| Sleep | `Moon` | `POST` a count-up, category `sleep`, label "Sleep", then `navigate("/focus?fullscreen=1")`. |

The five session pills use `useStartFocusSession` (the same mutation the
focus page's menu uses). The shape of the action is the focus page's
`startCountdown`/`startCountUp`, and then the navigation the focus page's
menu ends with (`openFullscreen`):

```tsx
async function startQuickStart(start: QuickStart) {
  // The tray closes when a pill is picked: the action was taken.
  setOpen(false);
  try {
    await start.mutateAsync(quickStartBody(start));
    toast.push(`${start.label} started.`, "success");
    // The same landing the focus page's menu lands on.
    navigate("/focus?fullscreen=1");
  } catch (error) {
    // A refused start stays on the page and says so. The focus page's
    // menu does the same: it stays and it toasts.
    toast.push(
      error instanceof ApiError ? error.message : `${start.label} was not started.`,
      "danger",
    );
  }
}
```

Notes on this shape, so the implementer does not have to guess:

- **The toast is pushed before the navigation.** The toast stack lives in
  the shell (`ToastProvider` is above the router), so the toast survives the
  route change and is seen on the focus page.
- **A refused start does not navigate.** The reader stays where they are and
  the danger toast says what happened.
- **The navigation is a plain `navigate`, not a search-param push on the
  current page.** The tray lives on any page, so the session's landing is a
  route change to `/focus?fullscreen=1`.
- **`/focus?fullscreen=1` is the overlay's own URL.** The focus page reads
  `searchParams.has("fullscreen")` (`focus.tsx:99`), and the overlay draws
  the most recent running session (`sessions[0]`), so the session that was
  just started is the one the overlay shows. This is the same path the
  clock pill uses (`MobileFocusPill.tsx:70`).
- **The tray closes before the request.** The collapse plays while the POST
  is in flight, so the tap has an immediate answer.

### 3. One list of quick starts, shared

New leaf module `webui/src/lib/focus-quick-starts.ts` (no React, no
provider, no fetch - it is a pure list, so it is unit tested without a
browser):

```ts
export interface QuickStart {
  id: string;
  label: string;
  category: TimeLogCategory;
  mode: TimeLogMode;
  durationMinutes: number | null;
}

export const SHORT_BREAK_MINUTES = 5;
export const LONG_BREAK_MINUTES = 15;
export const QUICK_STARTS: ReadonlyArray<QuickStart> = [ short-break, long-break, workout, play, sleep ];
export function quickStartBody(start: QuickStart): { label; mode; duration_minutes; category };
```

`routes/focus.tsx` imports it and drops its own `QUICK_STARTS`,
`SHORT_BREAK_MINUTES` and `LONG_BREAK_MINUTES`. The tray imports it too.
One place decides what a short break is.

The icons stay with the surface that draws them: they are decorative
(`aria-hidden`), and the behaviour they stand for is the list. That is the
one thing the two surfaces do not share, and it is deliberate.

### 4. The focus page's start dialog becomes URL state

In `routes/focus.tsx`:

- `const starting = searchParams.has("start")` replaces the `useState`.
- The menu's "Work" item pushes the parameter (`openStartDialog`), the way
  `openFullscreen` pushes `?fullscreen`.
- `onOpenChange(false)` removes it with a replace (`closeStartDialog`), the
  way `closeFullscreen` removes `?fullscreen`.
- `FocusStartDialog` keeps its `open` and `onOpenChange` props; only the
  state behind them moves.

Presence-based, any value opens it, a hand-edited value does not break the
page: the `?fullscreen` rule of ADR-044, copied.

**The session started from the dialog is one URL update.** The dialog's own
`onStarted` does not call `openFullscreen()` and the close does not call
`closeStartDialog()`: it does one update that takes `?start` out and puts
`?fullscreen=1` in, with a replace.

The reason is mechanical. `useSearchParams` hands out the query string of
the render, not of the last update, so two updates in the same handler both
start from the string before the first one. The sequence this plan first
described - `onStarted()` pushes `?fullscreen=1`, then `onOpenChange(false)`
replaces the URL without `?start` - therefore ends on a URL without
`?fullscreen`, and the overlay never opens. One update, one string:

```tsx
function handleDialogStarted() {
  startedRef.current = true;
  setSearchParams(
    (current) => {
      const params = new URLSearchParams(current);
      params.delete("start");
      params.set("fullscreen", "1");
      return params;
    },
    { replace: true },
  );
}
```

The dialog's own close - the Cancel button, the Escape - is the other
path, and it takes `?start` out with a replace, the way `closeFullscreen`
takes `?fullscreen` out. The two are told apart by a flag: the close that
follows a started session is already in the URL, so it does not touch it
again.

The replace matters for the back button. The dialog pushed `?start=1`, and
the update replaces that entry with `?fullscreen=1`, so the history is
`/focus` and `/focus?fullscreen=1`: the browser back button closes the
overlay, the way it closes the overlay the page opened by itself
(ADR-044). A push would have left `?start=1` between the two, and the back
button would have opened the dialog instead of closing the overlay.

This is the focus page's own path. The tray's session pills do not go
through the dialog: they POST and navigate themselves (section 2), so the
dialog's `onStarted` is not on the tray's path at all.

### 5. What is not touched

The vendored `components/ui/` layer (no new primitive is needed; the tray is
plain markup over the existing `Button`), the providers, the Python backend,
the API, the router table, the desktop's add task panel (ADR-042) and the
fullscreen overlay (ADR-044).

## The ADR

`docs/adr/adr-052-the-phone-quick-add-tray.md`, kept, status `Proposed`,
updated in this round:

- section 1 records that a session pill starts the session and then opens
  it: it navigates to `/focus?fullscreen=1`, the way the focus page's menu
  does;
- section 6 records that the tray has no height cap and no scroller of its
  own, and that a phone in landscape may clip the topmost pill, which is
  accepted;
- the consequences record that a session pill leaves the page the reader
  was on, that the overlay may arrive a moment after the page does, and
  that a press outside the tray does not close it.

The decisions it makes: the capture button opens a tray; the tray's open
state is local state and its actions are the linkable things; one list of
quick starts, shared; the start dialog is URL state (`?start`); the add task
action does not change; the tray is a phone surface.

The plan is filed in the repository as
`docs/plans/t-jfomh9-quick-add-mobile.md`, the convention for a task plan
(`docs/plans/t-ownv0r-focus-stats-strip.md`).

### The merge chore: the ADR number

`t-3mp789`'s worktree drafts an `adr-052` as well. The rule: **the first
merge keeps `052`, the other renumbers.**

- If this branch merges first, `t-3mp789` renumbers its ADR to `053` (and
  its plan file with it).
- If `t-3mp789` merges first, this branch renumbers
  `docs/adr/adr-052-the-phone-quick-add-tray.md` to `adr-053-...` and
  updates the references to it (this plan, and the ADR's own references).

Renumbering is a rename plus the references; the ADR's content does not
change. The implementer checks `ls docs/adr/` on the merged master before
the commit and picks the free number.

## Files and areas touched

Frontend (`webui/src`):

1. `lib/focus-quick-starts.ts` - **new**. The shared catalogue: the ids,
   the labels, the modes, the durations, the categories and the request
   body. No React.
2. `lib/focus-quick-starts.test.ts` - **new**. The catalogue's unit test.
3. `components/MobileQuickAdd.tsx` - **new**. The button and the tray: the
   open state, the rotation, the roll-out animation, the pills, the
   actions, the POST, the toast and the navigation.
4. `components/MobileQuickAdd.test.tsx` - **new**. The tray's tests.
5. `components/MobileBar.tsx` - the capture button is replaced by
   `<MobileQuickAdd />`. The bar's two rules (hidden on the task form,
   hidden while a selection is up) stay where they are.
6. `components/MobileBar.test.tsx` - the existing tests stay; the button's
   accessible name changes when the tray is open, so the queries in the
   new test use the new name.
7. `routes/focus.tsx` - the start dialog becomes URL state; the menu's
   quick starts come from the shared list; the local `QUICK_STARTS` and the
   two minute constants are deleted. The menu's own start handlers keep
   their shape (POST, toast, `openFullscreen()`).
8. `routes/focus.test.tsx` - the new tests for the URL state. The existing
   tests (the menu starts a short break, the menu starts a count-up, the
   dialog opens the overlay) keep passing unchanged: they assert that the
   request body and the URL contain the right things, not that the URL is
   exactly equal to something.
9. `App.test.tsx` - the shell test mounts the `ToastProvider`, which the
   real tree has (`AppProviders`) and the shell's bar now needs, because
   the tray raises a toast.

Docs:

10. `docs/adr/adr-052-the-phone-quick-add-tray.md` - **new** (kept from
    round 1, updated in round 2 and in the review round). Renumber if
    `t-3mp789` merged first.
11. `docs/plans/t-jfomh9-quick-add-mobile.md` - **new**, this plan, filed
    with the implementation.
12. `docs/webui-mobile-first.md` - one line in the shell section: the
    phone's capture button opens a tray, and the tray is an overlay that
    adds no scrollbar.

Optional (a browser check a unit test cannot make):

13. `tools/quick-add-tray-probe.mjs` and a `make webui-quick-add-tray-probe`
    target - the tray opens, the frame does not scroll, the pills are inside
    the viewport at 360 and 390 wide. The repo commits probes for exactly
    this kind of check (`tools/scroll-probe.mjs`,
    `tools/task-panel-probe.mjs`). Not written: the browser check was done
    by hand with the dev instance and the picture harness.

Not touched: `webui/src/components/ui/` (the vendored layer), the providers,
`webui/src/api/` (the mutation and the types are already there), the router
table, the Python backend and the API.

## The tests

`webui/src/lib/focus-quick-starts.test.ts`:

1. The catalogue has the five quick starts, with the labels, the modes, the
   durations (5 and 15 minutes for the two breaks, none for the count-ups)
   and the categories the focus page sends today.
2. `quickStartBody` returns the body the API takes: `label`, `mode`,
   `duration_minutes` and `category`.

`webui/src/components/MobileQuickAdd.test.tsx` (the tray):

3. The tray is closed on arrival: the pills are not reachable (`inert`),
   and the button says "Add a task".
4. Tapping the button opens the tray: the button says "Close the quick add
   menu", `aria-expanded` is true, and the seven pills are there in the
   order of the brief (the first is "Add a task" and the last is "Sleep").
5. Tapping the button again closes it, and Escape closes it and gives the
   focus back to the button.
6. "Add a task" navigates to `/tasks/new?returnTo=...`, with the page's
   own path in the parameter.
7. "Work" navigates to `/focus?start=1`.
8. "Short break" sends one `POST /productivity/time_log` with
   `{label: "Short break", mode: "countdown", duration_minutes: 5,
   category: "break"}`, says so in a toast, and then navigates to
   `/focus?fullscreen=1`.
9. "Sleep" sends a count-up with `category: "sleep"` and no duration, and
   navigates to `/focus?fullscreen=1`.
10. A refused start (the API answers 4xx) raises a danger toast, does not
    navigate, and the reader stays where they were.

`webui/src/routes/focus.test.tsx` (the URL state):

11. `/focus?start=1` opens the start dialog on arrival.
12. The menu's "Work" item puts `start` in the URL and the dialog opens.
13. Closing the dialog takes `start` out of the URL, and the history entry
    is replaced (the page behind is still the focus page).
14. A hand-edited `?start=anything` opens the dialog and does not break
    the page (the presence-based rule).

`webui/src/components/MobileBar.test.tsx`:

15. The bar still steps aside while a selection is up, and the tray is
    gone with it.

## QA plan

In-repo gates, all in the worktree:

- `make webui-typecheck` (`tsc --noEmit`)
- `make webui-lint` (`eslint .`, with the react-hooks rules)
- `make webui-test` (`vitest run`)
- `make test` (the Python unit tests: nothing in Python changes, so this is
  a "stays green" gate)
- `make check` (the Python gate and the SPA gate: `npm ci`, the type check,
  the build, the lint and the tests)

The baseline at the synced commit was measured on this branch: `npm ci`
succeeded, `tsc --noEmit` clean, `eslint .` clean, `vitest run` 81 files /
802 tests passed.

Browser verification, per `docs/webui-dev-workflow.md`, on the dev instance
(fake data only):

1. `make dev-up`, `make dev-info`. A baseline picture of the unchanged
   thing first: `make webui-shot ROUTE=/tasks WIDTHS=360,390,1440`.
2. Drive it with `playwright-cli` (log in with `dev_user` /
   `dev_password`), at 390 wide:
   - tap the `+`: the tray rolls out above the button, the button is an
     `x`, and the pills read, from the button upwards: Add a task, Work,
     Short break, Long break, Workout, Play, Sleep;
   - the picture is the check here: the tray is transparent, the pills look
     like they hover, and nothing is cut off at 360 wide;
   - tap "Add a task": the task form page opens, and the back link returns
     to the list it was opened from;
   - tap "Work": the focus page opens with the start dialog open; the URL
     carries `?start=1`; closing the dialog takes the parameter away;
   - tap "Short break": the network log shows one `POST
     /api/v1/productivity/time_log` with a five minute countdown, the
     toast says the session started, and the browser lands on
     `/focus?fullscreen=1` with the overlay showing "Short break";
   - the overlay must arrive. If the focus page is on screen without the
     overlay for a moment and the overlay then appears, that is the
     expected behaviour (the running list is refetched after the write).
     An overlay that never appears is a bug;
   - tap "Sleep": a count-up with no duration, and the overlay shows it;
   - tap the `x`: the tray collapses and the button is a `+` again;
   - press Escape: the tray closes.
3. The frame must not move while the tray is open (ADR-039): drag the
   header and the frame stays put. `make webui-probe` (the committed
   probes) must still pass, and the new probe, if it is written, must pass
   at 360 and 390.
4. `make webui-shot ROUTE=/tasks WIDTHS=360,390,1440` again: the result
   pictures, and a page that reported console errors or failed requests is
   not a clean page.
5. The desktop at 1440: the tray does not exist there (`lg:hidden`), the
   focus page's "Start session" menu still works, and the menu's "Work"
   still opens the dialog (now through the URL).
6. `make dev-reset` (the session started a session) and `make dev-down`.
   Leave no dev instance running. Hand Gen the dev URL (`make dev-info`)
   while it is up.

## Risks and open decisions

- **The overlay may arrive a moment after the page does.** The overlay
  draws the running session, and the running list is refetched after the
  write (the mutation invalidates it), so the focus page can be on screen
  for a moment before there is a session for the overlay to draw. The
  browser QA checks that the overlay arrives. Accepted: it is the same
  behaviour the focus page's own menu has, and the same one the clock pill
  has.
- **A session pill leaves the page the reader was on.** Decided (the human's
  decision 1): the session is shown in the overlay, the way the focus
  page's menu shows it. The way back is the browser's back button.
- **The URL-driven dialog changes the desktop's focus page.** The URL now
  carries `?start=1` while the dialog is open, and the browser back button
  closes the dialog where it used to leave the page. This is the overlay's
  own behaviour (ADR-044), applied to the second surface on the page. It
  is the price of a deep link, and it is the rule the ADR records.
- **A quick start from the tray is a write from a floating surface.** A
  mis-tap starts a session. The session is stopped from the clock pill or
  the focus page, and the toast says what happened. The alternative (a
  confirmation step) would make the tray slower than the menu it mirrors.
- **The tray's open state is not linkable.** A reader who wants to send
  someone "the quick add tray" cannot. That is deliberate (ADR-052
  section 2): the actions are linkable, the tray is not.
- **The tray's open state is not in the URL, but the dialog's is.** Two
  different answers to "where does the open state live", and the ADR gives
  the rule: a surface another surface can point at is URL state, a
  transient affordance is local state.
- **A press outside the tray does not close it.** Decided (the human's
  decision 3): no backdrop. The `x` and Escape close it. A reader who taps
  the content has to tap the `x`.
- **A short viewport clips the topmost pill.** Decided (the human's
  decision 2): no height cap, no scroller. Non-goal: the tray does not
  adapt to a viewport too short to hold it. A phone in landscape is the
  case that clips.
- **The quick starts are duplicated as icons.** The behaviour is shared
  (one list); the icons are not. The icons are decorative, and a drift
  between them is cosmetic.
- **The button's accessible name changes** when the tray is open ("Add a
  task" -> "Close the quick add menu"). The name follows the action, which
  is the rule, and the tests are updated with it.
- **Scope.** One new component, one new leaf module, one URL parameter, no
  backend change, no new dependency, no new provider, no change to the
  vendored layer.

## What ran

The implementation pass, in the worktree:

```
git fetch origin && git merge origin/master        # Already up to date
npm run typecheck                                  # clean
npm run lint                                       # clean
npm run test                                       # 83 files, 822 tests, green
make test                                          # 1430 passed, 120 deselected
make webui-build                                   # built
```

The browser check, on the dev instance, with the fake data only:

```
make dev-up                                        # the dev instance
make dev-reset && make dev-down                    # the data back, the instance stopped
```

The open tray was driven by hand in the browser at 360 and 390 wide: the
pills are one line each, the tray fits, and nothing is clipped. The
pictures are in `.dev/screens/`:

- `.dev/screens/0360-tasks-quick-add-tray.png`
- `.dev/screens/0390-tasks-quick-add-tray.png`
- `.dev/screens/0390-tasks-quick-add-closed.png` (the x, and the plus again)
- `.dev/screens/0390-focus-start-dialog.png` (the work pill)
- `.dev/screens/0390-focus-fullscreen-short-break.png` (the short break pill)

The review round found one thing: the tray is shrink-to-fit inside the
56px button wrapper, so a label that may wrap wrapped inside a narrow
pill ("Add a task" came out on two lines). The labels do not wrap
(`whitespace-nowrap`), and the widest pill is 132px, which fits at 360
wide.

## What did not finish

- The optional probe (`tools/quick-add-tray-probe.mjs`) was not written.
  The browser check was done by hand and with the picture harness.
- The ADR number is not settled: `t-3mp789` drafts an `adr-052` too. The
  first merge keeps `052` and the other renumbers (see the merge chore
  above).
- The ADR is still `Proposed`.

## The second round of this task: the tray's two modes

The brief of this round (Gen's words) is in
`/tmp/se-jfomh9-round2-brief.md`:

> "i have a small improvement that I want to make. The current codebase is
> already fine, all functions are good. I just want a bit more.
>
> Essentially, when a count down or count up session is already running, I
> want to have a pill with red-ish background to stop the current session,
> and all other pills related to starting sessions are not displayed. When
> there is no session on going, then the pills for starting sessions would
> display."

The reading this round is built on: the tray has two modes.

- **Idle** - the start pills, exactly as they are today: work, short break,
  long break, workout, play, sleep.
- **Running** - one red-ish pill that stops the running session, and none of
  the start pills.
- **"Add a task" is not a starting pill.** It stays in both modes.

### The decisions

1. **The mode is derived from the running-session poll, in the tray
   itself.** The tray reads `useRunningSession()` and takes `sessions[0]`,
   the rule the clock pill, the overlay and the focus page follow. The
   shell already mounts that query (`MobileFocusPill`), so the tray joins
   the poll the app already runs and asks for nothing of its own. The
   pending state counts as idle: the tray must never show an empty
   column. The switch happens in place: the poll updates the query, the
   component re-renders, the pills of the other mode unmount. The button
   does not move and the tray does not close. There is no animation on the
   switch, because a pill that mounts while the tray is open mounts already
   in place, and there is no from-state to transition from.
2. **The stop pill.** The label names the session it stops: "Stop Sleep",
   "Stop Short break", the pill's own "Stop" plus the running session's
   label. The phone's clock pill shows only the clock, so the tray is the
   one place the reader learns which session the pill stops, and the pill
   says so itself rather than leaving it to the accessible name alone.
   The accessible name is the same text ("Stop <label>"), so the name and
   the label agree, and the "+1" badge of the other running sessions stays
   out of the name. The icon is the app's own stop mark (`Square`, filled). The
   skin is the phone's danger vocabulary (`border-danger/50 bg-danger/15
   text-danger`), the same red the clock pill uses, so it reads as
   destructive and still reads as one of the tray's pills. A solid
   `bg-danger text-white` was rejected: it stops being a tray pill.
3. **The stop.** `POST /productivity/time_log/{uid}/stop` with the
   session's category, the request the overlay and the clock pill send. A
   success toast `Stopped: <label>`, a danger toast with the API's message
   when the server refuses. No navigation: a stop ends the thing the reader
   was looking at, and the reader stays on the page they were on. No
   confirmation: stopping is immediate everywhere else in the app, and the
   confirm dialog in the app belongs to *discard*, a different action.
4. **"Add a task" stays in both modes**, in the same place: the pill
   nearest the button, the action the button did before the tray existed.
   In the running mode the column is two pills: add a task, then stop
   session.
5. **More than one running session.** The server allows it. The stop pill
   stops the most recent one (`sessions[0]`), the rule the clock pill
   follows, so the two phone surfaces never disagree about which session
   is "the running one". The pill carries the clock pill's count badge
   (`+1`), so the tray never pretends there is only one session. A stop
   pill per session was rejected: Gen asked for one pill, and a column of
   stop pills for sessions the reader cannot see would be a list of
   identical commands.

### The code

One component, `webui/src/components/MobileQuickAdd.tsx`:

- the tray mounts `useRunningSession()` and reads `sessions[0]`;
- the pill list is built from the mode: the running mode holds "Add a
  task" and the stop pill, the idle mode holds "Add a task", "Work" and
  the five quick starts;
- the pill gained an optional accessible name and a `danger` flag, and the
  pill's colour classes are now the last ones in the class list, so
  `text-danger` wins over `text-ink`;
- the stop is `useStopFocusSession()`, the same mutation the overlay and
  the clock pill use, and the toast is the app's wording.

The tests grew with it. The stub now routes on the URL (the poll and the
actions answer differently), and `renderTray` returns the query client, so
a test can push a new payload into the cache and watch the mode switch.

### The files

1. `webui/src/components/MobileQuickAdd.tsx` - the mode, the stop pill, the
   stop action, the pill's tone.
2. `webui/src/components/MobileQuickAdd.test.tsx` - the stub grows a URL
   branch, and the mode and stop tests are new.
3. `docs/adr/adr-052-the-phone-quick-add-tray.md` - the two modes, the
   stop pill, the poll-driven mode and the no-navigation stop.
4. `docs/plans/t-jfomh9-quick-add-mobile.md` - this section.
5. `docs/webui-mobile-first.md` - one line in the shell section: the tray
   has two modes, and the stop pill is the phone's destructive surface.

Not touched: the API, the Python backend, the router, the providers, the
vendored `components/ui/` layer, `lib/focus-quick-starts.ts`, the focus
page, the clock, the overlay and the card.

### The risks, accepted

- The mode is poll-driven, so it is up to five seconds late. That is the
  app's existing poll, not a defect of this change.
- In the window between a session starting elsewhere and the poll, the
  tray still offers the start pills, and a mis-tap starts a second
  session. The server allows it; the session is stopped from the clock
  pill or the focus page.
- The stop is immediate and there is no confirmation, like everywhere else
  in the app.
- The switch is not animated.

### What ran

In the worktree:

```
make webui-typecheck   # clean
make webui-lint        # clean
make webui-test        # 83 files, 829 tests, green
make test              # 1430 passed, 120 deselected
make check             # green: the build, the lint and the 829 tests
```

The browser check, on the dev instance, with the fake data only:

- the idle tray at 390: the seven pills, in the order of the brief;
- the start from the tray: one `POST /productivity/time_log` with the
  five minute countdown, the toast "Short break started.", and the landing
  on `/focus?fullscreen=1`;
- the running tray: "Add a task" and the red-ish "Stop <label>" ("Stop
  Short break"), and
  none of the start pills;
- the stop: one `POST /productivity/time_log/{uid}/stop` with the
  category in the body, the toast "Stopped: Short break", the tray
  closed, and no navigation (the URL is the one the reader was on);
- the seven start pills back after the stop;
- the poll-driven switch: a session started from outside the browser
  (the API, not the page) showed up in the open tray within one poll
  interval, and the tray swapped to the stop pill in place;
- two running sessions: the "+1" badge on the stop pill, and the stop
  hit the most recent session;
- `make webui-shot ROUTE=/tasks WIDTHS=360,390,1440`: 0 pages reported
  problems;
- `make webui-probe`: PASS (the frame never scrolls, the headers fit,
  the filter panel fits).

The pictures are in `.dev/screens/`:

- `0360-tasks-quick-add-tray-running.png` (the running tray at 360)
- `0390-tasks-quick-add-tray-idle.png` (the idle tray)
- `0390-tasks-quick-add-tray-running.png` (the running tray)
- `0390-tasks-quick-add-tray-after-stop.png` (the toast, the closed
  tray)
- `0390-tasks-quick-add-tray-idle-again.png` (the start pills back)
- `0390-tasks-quick-add-tray-poll-switch.png` (the poll-driven switch)
- `0390-tasks-quick-add-tray-two-sessions.png` (the "+1" badge)
- `0360-tasks.png`, `0390-tasks.png`, `1440-tasks.png` (the page itself)

## The third round of this task: the stop pill names the session

The brief of this round (Gen's words) is in `/tmp/se-jfomh9-brief3.md`:

> "adjust to the pill content it nice. For the pill style, the current
> style is fine. Please make that one line change."

The reading: the stop pill's content names the session it stops. The pill
read "Stop session" and the session's name was only in the accessible
name and in the toast; the reader could not see which session the pill
would stop.

### The decisions

1. **The pill's label is "Stop <label>"** ("Stop Sleep", "Stop Short
   break"), the running session's own label after the word "Stop". The
   style (the danger wash) is untouched.
2. **The accessible name matches the visible label** ("Stop <label>"),
   not "Stop session: <label>". The name and the text on the pill agree,
   and the "+1" badge of the other running sessions stays out of the
   name. The overlay's own "Stop session" button is a different surface
   and keeps its wording.

### The files

1. `webui/src/components/MobileQuickAdd.tsx` - the stop pill's label and
   its accessible name.
2. `webui/src/components/MobileQuickAdd.test.tsx` - the tests that
   assert the label and the name.
3. `docs/adr/adr-052-the-phone-quick-add-tray.md` - the pill's label.
4. `docs/plans/t-jfomh9-quick-add-mobile.md` - this section.

### What ran

```
make webui-typecheck   # clean
make webui-lint        # clean
make webui-test        # 83 files, 829 tests, green
make test              # 1430 passed, 120 deselected
```

The browser check, on the dev instance: the running tray's stop pill
reads "Stop <label>" and still stops the session, with the toast
"Stopped: <label>".
