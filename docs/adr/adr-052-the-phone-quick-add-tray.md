# 052. The phone's quick add tray, and one list of quick starts

## Context

The phone's capture button does one thing: it navigates to
`/tasks/new`. It is the phone's only add task affordance (ADR-042
decides that below `lg` every add task affordance navigates to the
page), and it is the only floating button in the app.

The phone cannot start a focus session at all. The focus page owns a
"Start session" menu with six entries: "Work" opens the start dialog,
and the other five start a session straight away - a five minute short
break, a fifteen minute long break, and count-up sessions for a
workout, for play and for sleep (`webui/src/routes/focus.tsx`). The
only way to reach any of them on the phone is to walk to the focus
page first, which is two taps and a page change away from wherever the
reader is standing.

A tray of quick actions above the capture button would give the phone
the same six actions plus the task form. That puts the same catalogue
in two places: the focus page's menu and the phone's tray. The
catalogue is not decoration. It is a decision about what a session
is - its label, its mode, its duration and its category - and a short
break that is five minutes on the focus page and ten minutes in the
tray is a bug that only shows when the two are compared.

The tray's "Work" action has to point at the focus page's start
dialog, and the dialog is opened today by a `useState` in the page
(`starting`, `webui/src/routes/focus.tsx`). A surface in another part
of the tree cannot open it: the dialog's open state is not linkable.

Forces at play:

- The app is mobile first (ADR-037, section 6). The base layout is the
  phone layout, every `sm:`/`md:`/`lg:` rule only enhances it, and a
  breakpoint never removes a capability: the desktop has to reach every
  action the phone reaches.
- The frame never scrolls (ADR-039). The tray is a fixed overlay above
  the bottom bar; it adds no scrollbar to the frame and it may not
  push the content column sideways.
- The conventions (`docs/webui-frontend-conventions.md`) put linkable
  state in the query string and open/closed state in the owning
  component. The start dialog is the one dialog whose open state has
  to be linkable, and it is the only one that would be.
- The import direction is a test (`webui/src/boundaries.test.ts`): a
  component may not import a route. A catalogue that lives in
  `routes/focus.tsx` therefore cannot be shared with a component, so
  the catalogue has to move down a layer or be written twice.
- The quick starts are server writes. A tray that starts a session
  sends one request, through the same mutation the focus page uses
  (`useStartFocusSession`, `webui/src/api/mutations.ts`), so the
  running-session poll and the statistics invalidation are the ones
  the app already has.

## Decision

We will turn the phone's capture button into a tray of quick actions,
and we will share one list of quick starts between the phone and the
focus page.

### 1. The capture button opens a tray

Tapping the `+` opens a column of pills above it and the button turns
into an `x`: the icon rotates 45 degrees, and the tray rolls out from
the button. Tapping the `x` rotates it back and the tray collapses.

The tray itself is transparent. Each pill carries its own surface, so
the pills read as hovering over the content rather than as a panel
that covers it.

The closed tray is out of the tab order and out of the accessibility
tree: it is `inert`, so a reader who never opens it never walks into
a hidden column of buttons. The button and the Escape are the two
ways out of an open tray; a press outside the tray does not close it.

The pills, from the button upwards:

| Pill | What it does |
|---|---|
| Add a task | Navigates to `/tasks/new?returnTo=...`, as the capture button does today (ADR-042). |
| Work | Navigates to the focus page with the start dialog open. |
| Short break | Starts a five minute countdown, category `break`. |
| Long break | Starts a fifteen minute countdown, category `break`. |
| Workout | Starts a count-up session, category `workout`. |
| Play | Starts a count-up session, category `play`. |
| Sleep | Starts a count-up session, category `sleep`. |

The order is the one the brief names: the action nearest the button
is the one the button does today. The column is drawn bottom to top
(`flex-col-reverse`), so the DOM order and the focus order are that
same order, and the roll-out runs from the button upwards: the pill
nearest the button comes first.

**The tray has two modes, and the running session decides which.** While
no session is running, the pills are the ones in the table above. While
a session is running, the start pills are gone: a tray that offered to
start a session while one was running would be offering to start a
second one. The tray then holds two pills, from the button upwards:
**Add a task** and **Stop <label>** ("Stop Sleep", "Stop Short break").
The stop pill names the session it stops, so the reader does not have to
look up which one is running before the tap.

**The stop pill stops the running session and nothing else.** It sends
`POST /productivity/time_log/{uid}/stop` with the session's category,
the request the overlay and the clock pill send, and it toasts
`Stopped: <label>`. Its accessible name is the label on the pill
("Stop <label>"), so the name and the text agree and the "+1" badge of
the other running sessions stays out of the name. It does not navigate: a
stop ends the thing the reader was looking at, and the reader stays on
the page they were on.
It carries the phone's danger skin (`border-danger/50`, `bg-danger/15`,
`text-danger`), the same red the clock pill uses, so it reads as
destructive and still reads as one of the tray's pills.

**"Add a task" is in both modes.** It is not a starting pill, and it is
what the capture button did before the tray existed, so it stays the
pill nearest the button either way.

**The mode is poll-driven.** The tray reads the running sessions from
the poll the shell already runs, so a session that starts elsewhere
shows up in the tray within one poll interval, and a session that ends
elsewhere frees the start pills within one poll interval. The tray
does not run a second request stream of its own.

**More than one session may be running.** The server allows it. The
stop pill stops the most recent session, the rule the clock pill and
the overlay follow, and it carries the count of the other sessions
(`+1`), so the tray never pretends there is only one.

The pills' labels do not wrap. The tray is shrink-to-fit inside the
button's wrapper, so a label that may wrap wraps inside a narrow
pill; the widest pill is about 132px, which fits on a 360px phone.

**A session pill starts the session and then opens it.** The five
session pills send the request and navigate to `/focus?fullscreen=1`,
which is what the focus page's own menu does when it starts a session:
the reader ends up looking at the session they just started, in the
fullscreen overlay (ADR-044). The tray is the phone's copy of that
menu, and a copy that behaved differently would be a second thing to
learn. The `Work` pill navigates to `/focus?start=1`, which is the
same dialog the menu opens, reached by a link instead of by a click.

### 2. The tray's open state is local; the actions are the linkable things

The tray's open and closed state is `useState` in the component that
draws it. It is a transient affordance on the bottom bar, not a
destination, and a link that opens a tray is not a link anybody wants
to send.

What is linkable is what the pills do: the task form is a page, and
the start dialog is a URL. A surface that another surface can point at
is URL state; a transient affordance is local state. The tray is the
first, the dialog is the second, and the distinction is the rule.

### 3. One list of quick starts

The catalogue moves out of the route and into the leaf layer, as
`webui/src/lib/focus-quick-starts.ts`: the id, the label, the mode,
the duration and the category of each quick start, and the request body
a quick start sends. It has no React in it, so it is unit tested
without a browser.

The focus page's menu and the phone's tray both read that list. The
icons stay with the surface that draws them: they are decorative
(`aria-hidden`), and the behaviour they belong to is the list.

### 4. The focus page's start dialog is URL state

The focus page's `?start` parameter opens the start dialog, and the
parameter's presence is the whole contract: any value opens it, and a
hand-edited value must not break the page, the way the `?fullscreen`
parameter treats one (ADR-044).

Opening pushes the parameter, so the browser back button closes the
dialog. Closing removes it with a replace, so the page behind the
dialog is still this page. This is the overlay's own rule, and the
dialog follows it.

The dialog's open state is therefore the one exception to "open and
closed is local state" in the conventions. It is an exception with a
reason: another surface in the app has to be able to point at it.

**A change that touches the query string is one update.** The query
string a render hands out is the string of that render, not the string
of the last update, so two updates in one handler both start from the
string before the first one. Starting a session from the dialog is
therefore one update and not two: it takes `?start` out and puts
`?fullscreen=1` in. Two updates would have ended on a URL without
`?fullscreen`, and the overlay would not have opened. The update
replaces the entry the dialog pushed, so the browser back button closes
the overlay, the way it closes the overlay the page opened by itself
(ADR-044).

### 5. The add task action does not change

The tray's first pill navigates to `/tasks/new?returnTo=...`, exactly
as the capture button does today. ADR-042 is unchanged: the page
stays the deep link, the phone's surface, and the way back.

### 6. The tray is a phone surface

The tray lives inside the bottom bar, which is `lg:hidden`, and the
desktop keeps the focus page's "Start session" menu. Every action the
phone offers, the desktop offers too: the task form, the start dialog
and the five quick starts. A breakpoint never removes a capability.

The tray adds no scrollbar to the frame (ADR-039): it is a fixed
overlay, and the pills are inside it. The tray has no height cap and no
scroller of its own. Seven pills are about 430 pixels, which every
phone in portrait has room for; a phone in landscape may clip the
topmost pill, and that is accepted rather than designed around.

## Status

Proposed

## Consequences

Positive:

- The phone can start a session without walking to the focus page. The
  focus catalogue is where it belongs, next to the clock and the
  overlay, instead of behind a menu on another page.
- A session started from the tray ends up in the same place a session
  started from the focus page's menu ends up: the fullscreen overlay,
  showing the session that was just started. The two surfaces behave
  the same way, so there is one thing to learn.
- One list of quick starts. The label, the mode, the duration and the
  category of a quick start are decided once, and the two surfaces
  cannot drift.
- The start dialog is linkable. `/focus?start=1` is a deep link, and
  the phone's tray uses it the way the phone's capture button uses
  `/tasks/new`.
- The tray is a phone surface and the desktop is untouched, so the
  change is one component, one shared module and one URL parameter.

Negative:

- The focus page's URL now carries `?start=1` when the dialog is
  open, on the desktop too. The browser back button closes the dialog
  where it used to leave the page. It is the overlay's own behaviour
  (ADR-044), applied to the second surface on the page.
- The tray's seven pills are a tall column. A phone in landscape may
  clip the topmost pill, and there is no height cap and no scroller to
  work around it. Accepted: the portrait case is the case.
- A session pill leaves the page the reader was on. The reader asked
  for a session, and the session is shown to them in the overlay, the
  way the focus page's menu shows it. The way back is the browser's
  back button.
- The overlay may arrive a moment after the page does. The overlay
  draws the running session, and the running list is refetched after
  the write, so the focus page can be on screen for a moment before
  there is a session for the overlay to draw.
- The phone's capture button does two jobs now: it opens a task and it
  opens a tray. The first tap is the same as before, and the tray is
  one tap deeper.
- A quick start from the tray is a write from a floating surface. A
  mis-tap starts a session, and the session is stopped from the clock
  pill or the focus page.

Neutral:

- The tray's open state is not in the URL. It is transient, and it
  closes on the way to any of its actions.
- The tray's mode is the running session, and it arrives with the poll.
  A session started on another device shows up in the tray within one
  poll interval, and the start pills come back within one poll interval
  after the session ends. In the window before the poll lands, the tray
  still offers the start pills: closing that window would mean a second
  request stream for one surface.
- A press outside the tray does not close it. The `x` and Escape do. A
  backdrop would have to lie over the content, and it would fight the
  frame's scroll (ADR-039).
- The API is unchanged. A quick start is one `POST
  /productivity/time_log`, the same request the focus page's menu
  sends, and the server still allows more than one active session.
- The desktop keeps the "Start session" menu. The tray is not a second
  way to do the same thing on the desktop; it is the phone's way.
- The stop pill does not navigate, and it does not ask for a
  confirmation. Stopping is immediate everywhere else in the app (the
  overlay, the card, the clock pill), and the reader stays on the page
  they were on. The stop pill is the phone's destructive surface: it
  is the only red pill in the tray, and it is the only pill that
  writes.
- The tray's icons are duplicated between the two surfaces. They are
  decorative, and the behaviour they stand for is the shared list.

## References

- ADR-037: the Vite and React SPA. The buckets, the import direction
  and the mobile first rule.
- ADR-039: the app frame never scrolls. The tray is an overlay and
  adds no scrollbar.
- ADR-042: the add task form is a side panel on the desktop and the
  page is the deep link. The phone's capture button navigates to the
  page, and the tray's first pill does the same.
- ADR-044: the fullscreen focus overlay. The `?fullscreen` parameter
  is the rule the `?start` parameter follows.
- `docs/webui-frontend-conventions.md`: linkable state in the query
  string, open and closed state in the owning component, the leaf
  layer for pure helpers.
- `docs/webui-mobile-first.md`: the shell, the tap targets and the
  checklist.
- `webui/src/routes/focus.tsx`: the page that owns the menu and the
  start dialog.
- `webui/src/components/MobileBar.tsx`: the bottom bar that carries
  the capture button.
