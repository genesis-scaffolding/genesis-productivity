# 058. The statistics page is a set of period tabs, and the API answers one window at a time

## Context

The statistics page is one page with everything on it: the glance,
the this-week scan, the sustainability section, the this-month boxes,
the effectiveness section and the details section. The period
dropdown at the top says which period it controls, and the honest
answer is "the details section at the bottom". A reader who wants to
know how the week went scrolls past the day to get there.

The settings page solved the same shape of problem with category tabs
(ADR-047). The statistics page needs the same answer, with one
difference: the settings page's tabs are categories, and the
statistics page's tabs are periods. A period is not a filter of the
page's content. It is the window the page is about.

The page also has to navigate a window, not only choose one. The
calendar page already navigates weeks: the `week` URL parameter, the
two arrow buttons, the Monday of the week. The statistics page needs
the same for a week and for a month.

The data behind the page is shaped in two different ways today, and
the two have been mixed into one response:

- The rollup (the KPIs, the by-category table, the daily chart, the
  by-task table, the recent sessions) is scoped to a period.
- The scorecard (the day's readings, the current week, the current
  month, the streak, the trailing seven nights) is scoped to today
  and to the trailing windows.

The scorecard cannot answer "how was the week of the 8th of
December", because it only ever reads the current week and the
current month. The API cannot ask the question at all: its period
enum has no anchor.

Two shapes of data are needed and neither exists:

- The accumulation of the session types through the day (the hours of
  today) and through the month (the days of the month).
- The achievement levels of each day of a month (the rows of the
  heatmap).

Forces at play:

- **The API owns the domain rules.** The bands, the levels and the
  window boundaries are the server's. The browser draws what the API
  reported and never re-decides a band.
- **The day-row cache is the cheap way to read history** (ADR-041).
  A week or a month of readings is a set of day rows, so a window is
  a set of rows the cache already holds.
- **The tab is URL state** (ADR-047, the frontend conventions). The
  tab of the statistics page is linkable, and so is the window the
  tab is about.
- **The metrics design's work week is Monday to Friday.** The
  readings are defined over work days. The charts are not: a reader
  wants to see Saturday and Sunday on the chart.
- **The Streamlit surface is frozen** (AGENTS.md). It reads
  `genesis.stats` directly, so that module's public functions keep
  their signatures.
- **No new npm dependency.** Recharts is already in the tree for the
  bar charts, and the heatmap is a grid.

## Decision

We will split the statistics page into three period tabs, and we will
make the API answer one window at a time.

### 1. The page is three tabs

The page has three tabs: Today, This week and This month. The tab is
the period. The period dropdown is gone.

The tab list is the settings page's mobile strip at every width: one
horizontal list of tabs at the top, scrolling sideways on a phone, a
vertical rail nowhere. ADR-047's rail belongs to the settings page's
categories; a period tab is a row of three.

The tab is URL state (`?tab=`), the first tab is the default and
drops the parameter, and a tab that is not in the registry falls back
to the first one, the way ADR-047's registry falls back.

### 2. The week and the month are navigable, and they are URL state

The week tab shows one week at a time and the month tab shows one
month at a time. The week is the Monday of the week
(`?week=YYYY-MM-DD`), the month is the calendar month
(`?month=YYYY-MM`), and both are in the URL, so a window is a link.

The navigation is the calendar page's pattern: the caption of the
window on screen and two arrow buttons, with a reset button to the
current week or month. The week is Monday-start; the month is the
calendar month.

The API takes the same anchors: `?period=this-week&week=2026-12-28`
and `?period=this-month&month=2026-12`. An anchor that is not a
Monday is moved to its Monday; a month that is not `YYYY-MM` is a
422.

### 3. The API answers one window at a time

The statistics response carries two scorecard parts:

- **the now**: today's readings, the streak and the current work
  week. These ignore the window, because a streak and today's work
  are readings of the present.
- **the window**: the readings of the window the request asked about:
  the work minutes, the work days, the days at the floor, the gym and
  learning days, the family minutes, the tasks completed, the
  composition over the window, the cycle time over the window, the
  days of the window and the buckets of the accumulation.

The rollup stays window-scoped: the KPIs, the by-category table, the
daily chart, the by-task table and the recent sessions are the
window's.

The response's `scorecard` block therefore changes shape: `day`,
`rolling` and `current_week` stay as the now part, and `month`,
`cycle_time`, `life_balance`, `minutes_by_category`, `week_days` and
`sleep_nights` move into the window part (or into the now part, where
they are readings of the present). The SPA is the only consumer of
this route; the Streamlit surface reads `genesis.stats` directly and
is unaffected.

### 4. The bands stay the server's

The heatmap's rows are the existing band and level definitions, read
per day: the work floor (missed / floor / good), the sleep band
(short / good / long), the workout and learning days (met / none) and
the tasks (none / floor / good). The browser does not decide a band.

The accumulation is a line per session type, and the browser computes
the running total from the buckets the API sends, the way the waffle
computes its shares.

### 5. What does not change

- The rollup's period enum keeps its five values. The page keeps its
  route and its place in the nav.
- `genesis.stats`'s public functions keep their signatures, so the
  Streamlit surface is untouched.
- The day-row cache is untouched: a window is a set of rows the cache
  already holds.
- No new npm dependency.

## Status

Proposed. The task is t-4ye26q-statistics-tabs; the plan is
`docs/plans/adr-058-statistics-page-period-tabs.md`.

## Consequences

Positive:

- The page stops being one pile. A reader opens on Today, which is
  the day, and the week and the month are one click away, each with
  its own header saying which week or month is on screen.
- The period dropdown's ambiguity is gone: the tab names the period
  and the URL says it.
- A week and a month are linkable, and the arrows walk them.
- The weekend is on the charts. The readings keep the metrics
  design's Monday-to-Friday work days, so the bands do not move.
- The heatmap and the accumulation are new readings of data the day
  rows already hold, so the history costs no extra CalDAV fetch.

Negative:

- The statistics response changes shape. The SPA is the only
  consumer, so the cost is one coordinated change in this repository.
- The scorecard now has two parts, the now and the window, and a
  reader of the code has to know which one a figure comes from.
- The hourly accumulation is the one reading the day-row cache does
  not hold. It is computed from the completed time log the request
  already fetched, so it costs a split, not a fetch.
- The month page's readings are computed for a month that may be
  years old, so the day rows of that month have to exist. A month
  before the first logged activity is an empty window, not an error.

Neutral:

- The API's period enum keeps the values the Streamlit page and the
  old links use. The SPA asks for `today`, `this-week` and
  `this-month`, and never for `last-30-days` or `all-time`; the two
  stay supported because the route is a contract.
- The waffle's coverage caption moves from "the last 30 days" to the
  window on screen, so the component takes the window's length.
- The effectiveness section is the cycle time of the window, so it is
  the month on the month tab instead of the trailing thirty days.

## References

- ADR-041: the day-row cache a window is read from.
- ADR-047: the settings page's tabs, the tab strip and the URL state
  the statistics page copies.
- ADR-046: loading is a skeleton, so a tab that is on its way draws
  the shape of the page that is coming.
- `docs/webui-frontend-conventions.md`: the tab is URL state; the
  vendored layer carries no application behaviour.
- `docs/webui-mobile-first.md`: the phone layout is the base layout.
- `src/genesis/stats/scorecard.py`: the scorecard the window part
  extends.
- `src/genesis/stats/store.py`: the day rows and the attribution
  rules the hourly buckets follow.
- `webui/src/routes/statistics.tsx`: the page this ADR organises.
- `webui/src/routes/settings.tsx`: the tab strip this ADR copies.
