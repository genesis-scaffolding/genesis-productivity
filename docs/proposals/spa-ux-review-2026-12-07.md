# A design and UX review of the Genesis Productivity SPA

**7 December 2026.** A review of the released SPA at
`https://genesis.cluster.nk-tran.com/`, done by driving the real app
in a real browser (Playwright, an authenticated session, screenshots at
390 / 768 / 1024 / 1280 / 1440) and looking at every page at every
width.

This is a **proposal, not a plan**. Nothing here is decided. It is
written to be argued with.

---

## 0. What I think the product is

Reading your message, the product you are describing is not "a task
app with some extras". It is:

> **The place where a person's commitments live, and where their agent
> works on them with them.**

That framing changes almost every design decision, so it is worth
stating it first, because most of what follows is an attempt to make
the UI match that sentence.

The current UI is a **filing cabinet with nine drawers**. The future
you describe is a **working surface with one list and a live agent**.
Those are different products. The good news is that the foundation is
right: the task list is already server-driven, the API is already the
single source of truth, the CLI is already an agent's client, and the
data is already multi-user.

What is missing is everything that makes a shared human+agent backlog
*legible*: who did what, what the agent is working on, what changed
while you were away.

---

## 1. The information architecture

### Today

```
PRODUCTIVITY          USER              ACCOUNT
  Dashboard             Character          Settings
  Focus                 Profile
  Projects              Life Story
  Tasks
  Calendar
  Journal
  Contacts
  Statistics
```

Thirteen destinations in three groups. The problems:

- **Tasks, the centre of the product, is the fourth item.** The thing
  the app is for is buried behind a dashboard and a mode.
- **Focus is a mode, not a place.** It is in the same list as Tasks, so
  it reads as a peer of a list of commitments. It is a *state* you are
  in, not a page you visit.
- **Character (the XP game) sits above Profile and Life Story.** The
  gamification is a reward loop; it should be a reward, not a
  destination competing with your work.
- **Profile and Life Story are two pages doing one job** (they are the
  same markdown document with two targets).
- **Statistics is a report.** Reports belong at the end of a flow, not
  in the primary navigation.

### What I would do

```
TODAY            ← the daily surface; absorbs the Dashboard
TASKS            ← the backlog: the shared human+agent queue
PROJECTS         ← outcomes
PLAN             ← Calendar + Journal (time and reflection)
PEOPLE           ← Contacts
REFLECT          ← Statistics + Life Story + Profile
──────────────────────────────
AGENT            ← the chat / dispatch surface (phase 2 of the vision)
SETTINGS
```

Six destinations plus the agent, with **Today first** and **Tasks
second**. Two concrete moves:

- **Fold Focus out of the navigation.** A running session should be
  visible from everywhere — it already is, in the shell clock. The
  *page* can stay, reached by clicking the clock, and it becomes the
  session's detail view rather than a top-level tab.
- **Fold Character into the account group**, or into Reflect. It is a
  reward, and rewards live at the end.

### A "Today" surface that earns its name

The current Dashboard is four KPI cards (two of which are usually
zero) above a task list. It is a report about a list, not a surface.

A **Today** page should be the answer to "what does my day look like?"
in one screen:

- A **single line of numbers**, not four cards: `17 assigned · 2 due
  today · 1 running · 45 min focused`.
- **The list**, immediately, with the assignments already filtered.
- **A "while you were away" block** — see §6. This is the one that
  makes it a home base rather than a dashboard: it tells you what
  changed since you last looked, including what your agent did.

On a phone, the current dashboard puts four cards (~480px) before the
first task. That is the wrong order: **the list should be first, the
numbers a compact strip above it.**

---

## 2. The mobile shell

### Today

A top bar with a hamburger, and a drawer that contains everything.
The first thing a phone user wants — capture a task — is three taps
away in a page they must open, fill, and save.

### What I would do

**A bottom tab bar** on phones, with a **centre capture button**:

```
┌──────────────────────────────────┐
│  Today   Tasks    (+)   Journal  More
└──────────────────────────────────┘
```

- **Today** — the daily surface.
- **Tasks** — the backlog.
- **(+) — capture**, the primary action, opening a small sheet with
  just a title field (and an optional detail). Capture should take
  two seconds; everything else can wait.
- **Journal** — the reflection habit.
- **More** — Projects, Plan, People, Reflect, Settings, and the
  session controls.

This is the Todoist / Things pattern and it is the right one: the
capture action and the two most-used destinations are always one
thumb-reach away.

The drawer is still there for the full list; the bottom bar is for the
four things you touch fifty times a day.

---

## 3. Density, rhythm, and the look

The app is **well-made but loose**. The desktop table rows are ~47px
tall, the KPI cards are ~120px of mostly whitespace, the settings page
spends six lines of metadata on one value, and the whole content column
is capped at 1280px with generous margins.

For an app you live in, that is too airy. The target should be
**Things / Linear / Superhuman density**: information-dense where it is
a list, spacious where it is a document.

Concretely:

| Today | Suggested |
|---|---|
| table row ~47px | 36–40px |
| table body text `text-sm` (14px) | 13–14px with tighter cell padding |
| four KPI cards | one numeric strip |
| settings: 6 lines of metadata per field | the effective value, and the rest behind a disclosure |
| the content column capped at 1280px | keep the cap, but use the width |

**The settings page is the clearest example of the problem.** Each field
shows its label twice (once as the card title, once as the input's
label), plus "Effective value", "Stored value", "Layer", "Path" and a
sentence about the environment variable. Six lines to show one URL.

The metadata is genuinely valuable — it is the answer to "why is this
value what it is?" — but it should be **one disclosure line**, opened
on demand, and the environment-variable note should only appear when
that variable is actually set.

**Colour.** The app is monochrome with a single indigo accent, which
is disciplined and calm. Two suggestions, both small:

- **Give the status badge a semantic hue.** "Needs action",
  "In progress", "Completed" and "Blocked" are four different states
  and they all look the same. A muted amber for blocked, a muted green
  for completed, and leave the two active ones in the accent would make
  a scannable list readable at a glance.
- **One more accent for "due soon" / "overdue".** The deadline column
  is plain text. A task due today should be visually distinct from
  one due in March, without being red — amber, not alarm.

---

## 4. The tables

The task table is the surface you will spend your life in. It is
already in good shape after the column rework (fixed widths, no
overlap, the title takes the slack). What is still missing:

- **A keyboard-first flow.** Today the table is a mouse surface. A
  task list you use daily should be drivable from the keyboard: `j`/`k`
  to move, `e` to edit inline, `x` to select, `Enter` to open, `/` to
  search, `c` to capture. This is the single highest-leverage change
  for speed, and it is what makes the app feel like a tool rather than
  a form.
- **Row density as a setting.** Compact / comfortable, per user. The
  `density` prop already exists in the generic table and is never
  exposed.
- **Sticky first column.** On a wide table the title scrolls out of
  view. Not urgent at this column count; essential when the table grows.
- **A saved view.** "Needs action, assigned to me, due this week,
  sorted by deadline" is a view you would want every morning. Today it
  is a URL you can bookmark, but there is no way to name it and put it
  in the UI. A "Saved views" list on the Tasks page would be a
  meaningful addition.

---

## 5. The filter header

This is the worst screen in the app, on both widths, and it is the one
you flagged.

On the desktop it is: a row of status pills, a search field, a
project dropdown, two date fields, a "Clear" link and a sort control —
seven controls in a band that has no visual hierarchy and no grouping.
On the phone it is 380px of vertical space before the first task.

**What I would do on the desktop:**

```
[ Search tasks…                    ] [ Needs action ▾ ] [ Project ▾ ] [ Filters ] [ ⇅ ]
```

- The **search field grows** to fill the row.
- **Status and project become dropdowns** that show the current
  selection as a chip on the trigger, so an active filter is visible
  without reading the list.
- **Everything else** (the date window, the sort, the column set)
  lives behind one **"Filters"** button that opens a popover with the
  controls grouped and labelled.
- **Active filters become chips** in a row under the controls, each
  individually removable. That is the pattern that makes "17 of 231
  tasks" legible: you can see what you filtered by and click one away.

**What I would do on the phone:** one row — the search field and a
**"Filters (2)"** button — and a bottom sheet for the rest, with the
same chips.

This is also the change that makes the app **fast** at scale: a
narrower, more deliberate filter bar means fewer accidental filter
combinations and fewer empty result pages.

---

## 6. The agent, and the shared backlog

This is the part I think matters most for your vision, and it is
mostly a **data-model** question rather than a UI question. The UI
will follow the model.

Today a task has: title, description, status, priority, project,
assigned date, deadline, scheduled start, recurrence. The task list
is a shared queue for you and your agent in the sense that the CLI
writes to the same records — but there is no way to see *who* did what,
and no way to hand a task to an agent with any context.

### 6.1 An activity trail (the highest-value change)

**Every mutation should record who made it.** A row per change: the
entity, the field, the old value, the new value, the actor ("you",
"the CLI", "agent:<name>"), the time.

This buys you four things at once:

1. **The "while you were away" surface.** You open the app after two
   hours and see what changed, including what your agent did. This is
   what makes a shared backlog trustworthy. Without it, an agent
   editing your tasks is indistinguishable from you editing them, and
   that is a trust problem, not a features problem.
2. **Undo.** "Revert this batch of changes" becomes possible, which
   is what makes it safe to let an agent touch ten tasks.
3. **Multi-user.** An organisation edition needs an audit log anyway.
   Building it now, for yourself, is the cheapest possible time.
4. **Debugging.** When an agent does something surprising, the trail
   says exactly what it changed.

The UI that goes with it: a **"Activity" feed** on the Today page
("while you were away"), and a **history tab on the task detail**.

### 6.2 A task should be able to carry an agent brief

For an agent to pick up a task it needs context and a definition of
done. Right now it has to infer both from the title.

Add an optional field to a task: **"Agent brief"** — a few lines, in
your words, of what you want done and what "done" means. The agent
reads it; you write it once. Optionally, a task can point at the
context the agent should read: the project, the linked journal entries,
the profile.

This is cheap to add now and very hard to retrofit, because every
agent workflow will have grown around it.

### 6.3 An "assignee" that can be an agent

Today the only actor is you. Suggest a `assignee` on a task: a user or
an agent. Then:

- the task list can show "claimed by agent:research".
- an agent can take work from a queue and you can see what it holds.
- later, an organisation edition has members and roles for free.

### 6.4 The agent surface itself

When it comes, I would not make it another page. I would make it a
**right-hand panel on the desktop and a bottom sheet on the phone**,
persistent, that you can open over any page. Chat about a task, with
the task in context; "dispatch this" from a task row; the agent's
proposals come back as **a diff you accept**, not as silent edits.

The "accept a diff" pattern is the important one. If the agent's
writes go through a proposal queue, then §6.1's audit trail becomes
optional rather than load-bearing, and you can be much more relaxed
about what the agent is allowed to touch.

### 6.5 The one thing to design now

If I were picking one thing to build first for the agent future, it is
**§6.1, the activity trail**, because every other agent feature wants
it and none of them can be built on top of a schema that lacks it.

---

## 7. The multi-user / organisation future

The foundation is better than you might think:

- the data model is already per-user (each user has their own
  `configs.yaml`, their own Radicale collection, their own entry in
  `users.yaml`);
- the auth is already multi-user (ADR-019), and the session cookie
  carries a username;
- the API is already per-subject.

What an organisation edition needs on top:

1. **A shared space.** Tasks and projects that belong to an
   organisation rather than to one person, with members and roles.
   The cheapest way to make this possible is to add a **space id** to
   the task and project records now, even if only one space exists
   and it is implicit. Retrofitting a tenant key into every table
   later is a migration; adding it now is a default value.
2. **An organisation admin surface**: who is in, what role, what they
   can see.
3. **The audit log** (§6.1) and **per-batch undo**.
4. **A licensing story**: self-hosted licence per organisation. That
   is a deployment and packaging question, not an app question, and it
   should not block any of the above.

None of this needs to be built now. The point is that **§6.1 and the
space id are cheap now and expensive later**, so they belong in the
roadmap even though the features do not.

---

## 8. Speed

The app is not slow, but it is not fast either, and on a phone on a
bad connection it will feel it.

- **One dashboard query, not four.** The dashboard fires four
  requests (one per KPI). A single `GET /api/v1/today` that answers
  the whole surface in one round trip would halve the time to first
  paint on the dashboard, which is the app's front door. The API is
  local (CalDAV), so this is cheap to build and cheap to run.
- **Split the bundle.** It is 861 kB (246 kB gzipped) in one chunk.
  Route-level `React.lazy` would cut the first load to roughly the
  size of the shell plus one page. On a phone on 3G that is the
  difference between "instant" and "wait".
- **Prefetch on hover.** When the pointer goes over a nav item, fetch
  that route's data. The perceived speed of a local-first app comes
  from prefetching, not from being fast.

---

## 9. Maintainability

The codebase is in better shape than most things I have seen come out
of a port. Some things that would keep it that way:

- **One surface registry.** The route table and the nav are two places
  to touch. A single `surfaces.ts` that declares each page's path,
  label, icon, group and order, and generates both the router and the
  nav, would make "add a page" one entry. The plan already said this;
  it is not done.
- **One card renderer.** `DataTable` has a card layout; `ContactTable`
  has its own. They are the same idea twice. If the card layout became
  a shared component, the contacts and the statistics tables would get
  the phone treatment for free.
- **Bring the other tables under the generic one.** The contacts table
  and the recent-sessions table do not use `DataTable`, so they miss
  the selection, the density, the fixed widths and the card layout.
  The generic table is good; more of the app should use it.
- **The screenshot harness is now in the repo** (`tools/screenshot.mjs`).
  It should become part of the definition of done for any UI change:
  a change that alters a layout ships with a before-and-after picture
  at 390 and 1440. That is the cheapest possible defence against the
  class of bug you have been finding by hand.

---

## 10. What I would do first, in order

1. **The filter header rework** (§5). It is the worst screen in the
   app, it is on every task list, and it is the change that makes the
   app scale.
2. **The activity trail + the "while you were away" surface**
   (§6.1, §1). It is the foundation for the agent future and for the
   organisation future, and it is a good use of a quiet week.
3. **The mobile bottom bar and the quick capture** (§2). The capture
   action is the product's front door on a phone.
4. **The density pass** (§3): the table rows, the settings metadata,
   the status colours, the due-soon emphasis.
5. **`/api/v1/today` and the route-level code splitting** (§8).
6. **The Today page rebuild** (§1) once the activity trail exists.
7. **The agent panel** (§6.4), when the agent brief and the assignee
   are in.

---

## 11. Things I considered and am not suggesting

- **A command palette.** Linear and Raycast have one, and it is
  lovely. But it is a power-user affordance, and the app's users are
  one person. The keyboard shortcuts (§4) buy the same speed for far
  less work, and they work on a phone with a keyboard attached.
- **Drag and drop everywhere.** It is expensive to build, it is
  awkward on a phone, and it fights a server-driven list. The bulk bar
  is the right shape for bulk work.
- **A separate "Today" and "Inbox"**. They would be the same list with
  a different filter, and two lists is one too many.
- **Themes beyond light and dark.** The design is disciplined and calm.
  More themes would dilute it.

---

## 12. What I did not check

Honesty about the edges of this review:

- **I looked at static screenshots**, not live interaction. I did not
  use the app with real data entry, did not test the drag, did not
  test the keyboard, and did not test the offline behaviour.
- **I did not check accessibility** beyond what the screenshots show:
  the contrast of the muted text, the focus rings, the screen-reader
  labels, the reduced-motion behaviour. The focus rings in particular
  are visible in the code and I did not verify them in the browser.
- **I did not measure the performance**, I reasoned about it. The
  bundle size is real (861 kB); the perceived speed is an inference.
- **I looked at your data**, which is why some screens look emptier
  than they would with a fuller life in them. A calendar with no
  events is a different page from a calendar with a full week, and
  the layouts may behave differently when there is more to show.
