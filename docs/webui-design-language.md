# The design language

> The app as it stands after the redesign, in pictures:
> [the phone](screenshots/ux-redesign/tasks-phone.png),
> [the tablet](screenshots/ux-redesign/tasks-ipad.png),
> [the desktop](screenshots/ux-redesign/tasks-desktop.png),
> [the dashboard on a phone](screenshots/ux-redesign/dashboard-phone.png) and
> [on a desktop](screenshots/ux-redesign/dashboard-desktop.png).

How the SPA looks, and why. It is written **as the pieces land**, not
before them: a language written by someone who has not seen the
result is a wish list, and this one has to survive contact with a
human looking at a phone.

Every rule here is a decision that was made and then seen. If a rule
is wrong, change it here and in the code in the same commit, and say
why.

## The type scale

Six steps, named by the job the text does. The name says what the text
IS, not how big it happens to be, so a size can change later without
the role moving.

| Class | Size | The job |
|---|---|---|
| `text-display` | 28px | the page title. The largest thing on the page, by a wide margin. |
| `text-figure` | 24px | the number that is the point of a card. |
| `text-title` | 20px | the subject of a detail page (the task, the contact, the entry). |
| `text-lead` | 16px | a card's title, a section's heading. |
| `text-body` | 14px | body copy, a table cell, a form value. |
| `text-label` | 12px | an uppercase field label, a button, a meta line. |
| `text-micro` | 11px | a badge, a timestamp, a chart label. |

The rules:

- **One page title, at `text-display`.** Every page has exactly one,
  and it is the page's own title, not the app's name. The app's name
  lives in the top bar and is not a title.
- **A card's title is `text-lead`, never `text-display` or `text-title`.**
  A card is one of many on the page; a card that shouts makes the
  page unreadable.
- **A section heading is `text-lead` and sentence case.** The old
  uppercase-micro heading (`ACTIVE ASSIGNMENTS (11)`) is the badge of
  a dashboard and it is gone.
- **Uppercase is for field labels only.** A label names a field
  (`STATUS`, `ASSIGNED`). A heading names a section, and a section
  has a reader, not a form.
- **A label is `text-label` and a value is `text-body`.** The pair
  must be two steps apart or the reader cannot tell them apart.

Tailwind's own `text-sm`, `text-xs` and the rest still exist and mean
the same sizes; the vendored primitives use them. They are the legacy
vocabulary. **New code uses the named scale.**

### The font

One family: Geist Variable, bundled with the app (`@fontsource-variable/geist`).
No third-party font request, so the app works offline and behind a
firewall.

`--font-display` is the slot for a second, display face. It points at
the body family for now: a second family is a font package and a
bundle, and the app does not take a dependency without the human's
word. Because it is a token, a second family is one line of CSS when
he says yes.

**The display settings are the family's own.** The upper steps of the
scale are set differently from the body: a little tighter, a little
heavier, a little tighter in the leading. A page title set like body
copy is a page title that does not read as a title, and the only
difference between 16px body copy and a 28px title is then size.
The figures are tabular, so a number that changes from 9 to 10 does
not move the thing next to it.

## The colour

Ten semantic tokens, defined in `webui/src/styles/index.css`:

| Token | What it is |
|---|---|
| `--canvas` | the page behind everything |
| `--panel` | a card, a bar, a raised surface |
| `--panel-muted` | a recessed surface, a chip |
| `--line` | a border |
| `--ink` | the text |
| `--ink-muted` | secondary text |
| `--brand` | the one accent: the primary action, the active state |
| `--brand-ink` | the text on the accent |
| `--danger` | something is wrong |
| `--success` | something is done |

The rule: **a component names a token, never a colour.** `text-ink`,
`bg-panel`, `border-line`. A raw palette colour (`slate-500`,
`blue-600`) is a finding, not a style: there are nine in the app and
all nine are chart fills.

The dark theme is the same ten tokens with different values. It is not
a second theme; it is the same theme in a different room.

## The card

A card is a row, seen on a phone. It is not a narrower table.

```
The overdue one                       ⋯      the title, and a link to it
                                            the row's menu, in the corner
[Needs action] [● High] [For Nov 29]         the facts, as pills
[Overdue] [genesis Genesis Productivity]
Assigned in the past and already late.        a line about it, last
```

The rules:

- **The card carries the row's identity, the facts and a line about
  it.** Not the whole row. A card that lists every field is the form
  the card replaced.
- **The order is what, when, why.** The title says what the thing
  is, the facts say when it matters, and the description says what it
  is about. The description comes last because it is the part a
  reader reads once the card has caught them, and the facts are the
  part the eye scans for.
- **The facts are pills, not label and value pairs.** "STATUS Needs
  action" is a form. "Needs action" is a fact. The label is what the
  form had; the card does not need it.
- **A fact that is not there is not shown.** A dash is noise, and so
  is a pill that says "(none)", "No deadline" or "No day". A fact
  about the absence of a fact is not a fact.
- **One chip per fact.** A badge inside a pill is two chips where
  there should be one: on the card the status is the words, in the
  status's colour.
- **The deadline is in words**: "Due today", "Due Fri", "Overdue". A
  date is read as a date, and a card is read as a question.
- **The assigned date is in words too, and it says which date it
  is**: "For today", "For Fri", "For Dec 14". The card carries two
  dates and they must not be confused: "For" is the day the human
  chose, "Due" is the day somebody else did.
- **The priority is a band, not a number.** The priority is 1 to 9,
  9 the most urgent, 5 the default. A number between 1 and 9 is a
  ranking, and a ranking means nothing to read: the card says High,
  Medium or Low, with a dot that carries the colour.
- **The row's menu is the card's corner.** A menu is not a fact
  about the row, so it is not one of the facts: it is the button in
  the top corner, where a finger expects it.
- **The title's touch target does not leave a hole.** The title is a
  link with a 44px target, and the target is centred on the text, so
  a one-line title does not push the facts down the card.
- **What is not on the card is on the row's own page.** The scheduled
  start and the recurrence are details.

One card anatomy, for every list. A card that belongs to one page is
a second design language. The project card is a card too: its facts
are pills, its description comes last, and its prefix is a tag and
not part of the name.

## The table

A table is a table. It is dense, and it is the reason the table
exists: nine facts side by side, one row each.

```
Title              Status  Priority  Assigned  Deadline  Project  Scheduled  Recurrence
The overdue one    Needs…  ● High     Nov 29    Dec 5     genesis  —         —
```

The rules:

- **The table says dates one way.** "Nov 29", "Dec 5", and "Jan 7,
  2027" when the day is in another year. One format, so a reader
  learns it once. The year is dropped when it is the year the reader
  is standing in.
- **The table says the priority the way the card says it**: a band
  and a dot. A number in a column means nothing to read. The exact
  number is in the cell's title, and the inline editor still takes
  it.
- **The columns have the width their content needs, and the title
  takes what is left.** A share of the width squeezes a column until
  its header is painted as an ellipsis. The title is the one flexible
  column: a task title is the one thing in a row a reader has to
  read.
- **The table appears when it fits.** Nine columns need about
  1,040px of table width, and the table is as wide as the content
  column: with the 240px sidebar open and the gutters on each side,
  that is 400px less than the viewport. So the table is a table from
  1360px up. Below that the rows are cards.
- **The table never scrolls sideways off the page.** Past the width
  it needs, the table scrolls inside its own strip (ADR-039), and the
  selection and the title stay pinned to the left and the row's
  actions stay pinned to the right.
- **A rule that does not fit is in the title.** The recurrence cell
  says "Monthly"; the whole rule - the frequency, how many copies
  are ahead and the role - is the cell's title.

## The strip

A strip is the numbers of a page, in one panel.

```
┌────────────────────────────────────────────────────────┐
│  11          4           1           0                 │
│  ASSIGNMENTS DEADLINES  APPOINTMENTS PROJECTS          │
│  today or    next 7      next 7      in progress        │
│  earlier     days, or                                 │
│              overdue                                   │
└────────────────────────────────────────────────────────┘
```

The rules:

- **The numbers are a glance, not a destination.** Four KPI cards
  took two thirds of a phone's screen before the first task. The
  figures share one panel and one row of the grid: two across on a
  phone, four across on a desktop.
- **The strip says less than the sections below it.** The sections
  say their window in full ("Active assignments (11). Assigned today
  or earlier."), so the figure says the shortest honest window and
  no more.
- **A figure is a number, a name and a window.** The number is the
  headline, the name says what it counts, and the caption says the
  window it counts over.

## The tablet and the laptop

The band between the phone and the desktop is its own case, not the
phone stretched.

- **Below 1360px the rows are cards, in two columns from the tablet
  up.** A card stretched across a laptop is a card with a field of
  empty space beside it, and the eye reads the space as part of the
  card. Two columns fill the width.
- **From 1360px the rows are a table.** The table needs the room, and
  a table that does not fit is a table with half its columns hidden
  behind a scrollbar.
- **The top bar arrives with the sidebar.** Between the phone and the
  sidebar the bottom bar carries the navigation, the capture button
  and the menu, and a second bar on top of it says the same thing
  twice.

## The form

A form is a page. It has a title, a URL, a back link and room to
group the fields.

```
Add a task

┌ The task ─────────────────────┐
│ Title                          │
│ Description                    │
│ Status                         │
│ Priority  [High][Medium][Low]  │
└────────────────────────────────┘
┌ The dates ─────────────────────┐
│ Assigned        Deadline        │
└────────────────────────────────┘
┌ The project ───────────────────┐
└────────────────────────────────┘
```

The rules:

- **The fields are grouped.** A person reads a group, not nine
  inputs. The groups are: the task, the dates, the project, the
  repetition.
- **The priority is three bands, not a number.** The priority is 1 to
  9 and 5 is the default; the form asks "High, Medium or Low" and
  sets the number the band means. A task that already has a number
  keeps it until the control is touched, so editing never silently
  reorders it.
- **The form does not stretch.** A form is a column of fields, and a
  field that is 900px wide is a field nobody reads to the end.
- **The way back is at the top, above the title, and it says where it
  goes**: "Back to the tasks", "Back to Today". A link that says
  "Back" says where the button is; the person is deciding where to
  land, and the name of the place is the decision.
- **The form remembers where it was opened from**, so the way back
  goes back. Every entry point passes it: the page's button, the
  capture button, the row's menu.

## The detail page

A detail page is a page about one thing. It has a way back, a title,
**an identity line**, the thing's own words, and then its content.

```
‹ Back to the projects

[genesis]  Genesis Productivity
[Needs action] [5 of 7 open] [14% done] [Due Mar 8, 2027]
The productivity system itself: the SPA, the API, the CLI.

The tasks
```

The rules:

- **The identity line is one row of chips.** The facts about the
  thing, and nothing else. Four cards, each with a label and a
  number, is a dashboard; a detail page is not a dashboard.
- **The name is said once.** The breadcrumb does not repeat the
  title, and the table on a project's page does not have a project
  column: every row of it would say the same thing.
- **A prefix in the name is a tag.** "[genesis] Genesis Productivity"
  is a name with a category marker on it, and the marker is shown as
  a tag, not as part of the words.

## The calendar

A calendar answers two questions: what is **scheduled** (an event with
a time) and what is **planned** (a task assigned to a day). They are
different kinds of thing and they are shown apart.

```
[‹]  7–13 Dec  [›]  [This week]

 M   T   W   T   F   S   S
 7   8   9  10  11  12  13      ← the strip of days

Tuesday  Dec 8  TODAY
─────────────────────────
SCHEDULED
  9:30 AM–11:00 AM  A task with a scheduled start
PLANNED
  Pay the rent
```

The rules:

- **The phone gets the strip and one day.** The desktop gets the
  week, as seven columns. They are different structures, not the same
  markup in a narrower box.
- **The strip of days is the week.** The day on screen is filled, and
  today is marked. A calendar you have to read is a table.
- **The week is in the URL, and the day is too.** Both are
  shareable, and the browser's back button walks them.
- **The day's caption is a date, not a URL.** "7–13 Dec", not
  "2026-12-07 to 2026-12-13".
- **A day says what is on it.** "Nothing on this day", not seven
  dashes.
- **The groups are named for what they are, not for the field they
  come from.** "Today's tasks" are the tasks you assigned to the day
  (your intention for it) and "Appointments" are the meetings you
  booked. The deadline is not on the calendar: a deadline is somebody
  else's date.
- **A task with a scheduled start is an appointment**, and it is not
  also listed as a task for the day. One thing, one place.
- **The week on the desktop is a stack of day-cards**, not seven
  columns: seven columns at this width leave 160px a column, and a
  task title does not fit in 160px.
- **The arrows are bare icons.** A button with a border around an
  arrow says "press this"; an arrow says "the week goes this way".
- **The two groups are cards of their own.** A list of tasks and then
  a heading under it is one list with a line in it, and the eye slides
  past the line. A card is a thing you can see the edge of. From `md`
  up the two sit side by side, so a day is one row.

## The spacing and the radius

Tailwind's scale, used as it is. The radius is one value (`--radius`,
0.625rem) with four steps derived from it. A page invents no sizes.

## The phone's shell

**The phone has a bottom bar and the desktop has a rail.** One
navigation, two shapes, one registry: `webui/src/nav.ts` marks the
items that are `primary`, and they are the ones in the bar.

The bar is a floating pill with **Today, Focus and Journal**, the
menu button, and the capture button beside them. The rules:

- **The bar floats; the content ends above it.** The content column
  has a bottom inset on the phone, so the last row of a list is
  reachable by scrolling and is never hidden behind the bar.
- **The capture button is the round one.** It is the only round thing
  in the app, so it is the one thing that is always in the same place
  under the thumb. It opens the task form, and it is the way to add a
  task on a phone: the page does not carry a second "Add task" button.
- **The bar's items carry a label.** Four icons with no labels is a
  row of guesses.
- **The menu shows the whole navigation**, the bar's own items
  included. A menu that shows half the navigation is a menu that has
  to be checked twice. It is a sheet from the bottom: a sheet comes up
  from the thumb, and it is the shape the phone's other surfaces
  already use.
- **A sheet has no close button.** It is dismissed by tapping outside
  it, which is what a finger expects. A button in the corner of a
  sheet is a thing to look at rather than a thing to press.
- **The phone has no top bar.** The bottom bar carries the navigation
  and the capture button, and the page's own title is the heading.
  What was left in the top bar either duplicated what was below it
  (the app's name) or belongs in the menu (the theme, the way out,
  the running focus session).
- **A selection takes the bottom of the phone.** The bulk bar and
  the navigation bar are both fixed to the bottom of the phone, and
  two bars in the same place is one bar on top of the other: the
  bulk bar's own row was behind the navigation pill. While a
  selection is up the navigation goes away, the capture button with
  it, and the selection bar owns the bottom. In a selection the job
  is the selection, and "Clear" is one tap away.
- **The bottom of the phone belongs to the work.** Every bar that
  lives there - the navigation, the bulk bar, the sheet - is a thing
  the thumb reaches for, and the content column has a bottom inset
  that clears whichever one is up.

The desktop is untouched by any of this. The rail is the rail, and
the bulk bar sits over the content column rather than over the rail:
the rail is the navigation and the bar is the work.

## What is not decided yet

- The card's composition. The anatomy is settled - a title, a line
  about it, the facts as pills - but the card still reads as a list
  of facts rather than a composed thing. The human could not say what
  was wrong with it, which is a sign that the problem is the
  composition and not any one part of it.
- The display face. `--font-display` points at the body font today.
- The dark theme's art direction. The tokens are a complete swap, but
  nothing in the app has been looked at in the dark theme since the
  type scale changed.
- The dashboard's KPI strip.
