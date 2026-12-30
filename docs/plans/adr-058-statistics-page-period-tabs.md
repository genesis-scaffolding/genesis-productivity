# Plan: the statistics page is a set of period tabs (ADR-058)

Task: `t-4ye26q-statistics-tabs`. Design brief: journal `j-4gsunj`
(Gen, 2026-12-30), materialised at
`/tmp/se-t-4ye26q-design-brief.md`.

Repo: `genesis-productivity`, worktree
`/home/gentran/Documents/worktrees/t-4ye26q-statistics-tabs/genesis-productivity`,
branch `se/t-4ye26q-statistics-tabs`, synced with `origin/master`
(already up to date, no conflicts).

Status: planning only. No source file is changed by this pass. The
ADR is written (`docs/adr/adr-058-statistics-page-period-tabs.md`);
this plan is the file that says what gets built and in what order.

---

## 1. Goal

Replace the one-page statistics screen with three period tabs, Today
(default), This week and This month. The tab replaces the period
dropdown: the tab *is* the period, and it says so in the URL.

The page keeps everything the old page had, but each piece moves to
the tab it belongs to, and two new pieces appear: the per-hour
accumulation line chart and the month heatmap.

Every point of the brief is addressed in section 3 (the content map)
and the open questions are listed in section 11.

## 2. What was investigated

**The page today.** `webui/src/routes/statistics.tsx` is one route
with, in order: the page header with the period `Select`, the
`Glance` (today / streak / this week / last night), the "This week"
section (`WeekWorkChart` plus a four-counter row), the "Sustainability"
section (`SleepTrendChart` for the last 7 nights, the inline "Rhythm,
today" block, and the `CompositionChart` waffle for the last 30
days), the "This month" section (four `Reading` boxes), the
"Effectiveness, last 30 days" section (three `Reading` boxes over the
cycle time), and the `DetailsSection` (KPI strip, by-category table,
`StatChart` daily activity, by-task table, recent sessions with the
"Log past session" button).

**The data.** One endpoint, `GET /api/v1/productivity/statistics`,
with `period` (`today`, `this-week`, `this-month`, `last-30-days`,
`all-time`), `top_n` and `recent_limit`. It returns the period-scoped
rollup (`kpis`, `daily`, `by_task`, `by_category`, `recent`,
`tasks_completed`) plus a `scorecard` block that is period-independent:
`day`, `week` (the current work week), `month` (the current calendar
month), `rolling` (the streak), `cycle_time` (trailing 30 days),
`life_balance` (trailing 30 days), `minutes_by_category` (trailing 30
days), `week_days` (Mon-Fri of this week) and `sleep_nights` (the
trailing seven nights).

**The backend.** `src/genesis/stats/facade.py` owns the rollup and
`period_bounds(period, today)`. `src/genesis/stats/scorecard.py` owns
the readings: `compute_scorecard(rows, today=today)` reads the *current*
day, the *current* work week (Mon-Fri) and the *current* calendar
month, plus the trailing windows. `src/genesis/stats/store.py` owns the
per-day row cache (ADR-041): a `DayRow` carries
`minutes_by_category` (all ten categories, seconds), the on/off
window seconds, the first work start, the tasks completed and the
cycle times. There is no per-hour detail anywhere.

**The band vocabulary.** The existing levels are in
`src/genesis/stats/scorecard.py` and mirrored as tick positions in
`webui/src/lib/scorecard.ts`: work maximise (`missed` / `floor` /
`good`, floor 100m, target 300m), sleep (`short` / `good` / `long`,
floor 420m, target 480m), window utilisation (`missed` / `floor` /
`good`, 0.40 / 0.62), break ratio (`low` / `good` / `high`, 0.15 /
0.25), off-window (`clean` / `minor` / `heavy`), counts (`none` /
`partial` / `full`), cycle (`fast` / `okay` / `slow`), family (`met`).
The house rule is in `lib/scorecard.ts`: the backend emits the level,
the browser only positions the ticks.

**The reference designs.** ADR-047 and `webui/src/routes/settings.tsx`
for the tab strip (`Tabs` + `TabsList` + `TabsTrigger`, the tab is
`?tab=` URL state, the first tab drops the parameter, an unknown tab
falls back, the mobile strip is `overflow-x-auto overflow-y-hidden
scrollbar-hidden` with a `w-max` list). The calendar page and
`webui/src/components/WeekNavigation.tsx` for the week navigation
(`?week=YYYY-MM-DD`, the Monday, two arrow buttons plus a reset
button, `lib/calendar.ts` for the date arithmetic).

**The existing charts.** `WeekWorkChart` (Recharts bars, floor and
target reference lines), `SleepTrendChart` (Recharts bars, coloured by
the sleep band), `StatChart` (plain SVG stacked bars per day),
`CompositionChart` (the 10x10 waffle, hardcoded to a 30-day window in
its coverage caption), `Glance`, `Reading` / `LevelBadge` /
`BandMeter`.

**The tests.** `webui/src/routes/statistics.test.tsx` (six tests over
the rollup, the period in the URL and the refetch on a session end),
`webui/src/routes/settings.test.tsx` (the tab-in-the-URL pattern),
`tests/test_api_statistics.py` (the wire shape and the period
selector), `tests/test_stats.py` and `tests/test_stats_scorecard.py`
(the aggregation).

## 3. The content map (the brief, point by point)

### Today tab (`?tab=today`, the default)

| Brief | Plan |
|---|---|
| The 4 glance boxes (today, streak, this week, last night) | The existing `Glance` component, unchanged, reading `scorecard.day`, `scorecard.rolling` and `scorecard.current_week`. |
| NEW: line chart of the per-hour accumulation of the session types, sleep excluded | New `AccumulationChart`, fed by the window's 24 hourly buckets. The running total is computed by the chart from the buckets, the way the waffle computes its shares. |
| Second section (sustainability): `Rhythm Today`, where the sleep chart sits | The inline "Rhythm, today" block is extracted to `components/scorecard/RhythmToday.tsx` and put in the left slot (where "Sleep, last 7 nights" sits today). |
| `Life Balance Today` (modified waffle, today only), where `Rhythm Today` sits | `CompositionChart` with `windowHours={24}` and sleep excluded, in the right slot (where "Rhythm, today" sits today). |
| Third section: recent sessions of today, with the log button | The `recent` list of the `period=today` rollup, in a `RecentSessionsTable`, with the "Log past session" button (the same `LogSessionDialog`, per-tab local state). |

The sleep chart leaves the Today tab: Gen put it on the week and the
month pages.

### This week tab (`?tab=week&week=YYYY-MM-DD`)

| Brief | Plan |
|---|---|
| The header says which week, with the prev/next arrows, Monday-start | `WeekNavigation` (the calendar's component, reused), the caption from `weekCaption`, the week from `?week=` (the Monday). The same `?week=` parameter the calendar uses. |
| First section: the current "This month" boxes, computed for the week | Four `Reading` boxes from the window's readings: per work day, days at floor, family time, tasks done. The delta line says "vs last week". |
| The this-week bar chart, showing Saturday and Sunday too | `WeekWorkChart`, fed with the window's **seven** days (Mon-Sun) instead of the current Mon-Fri list. The readings keep Monday-Friday as the work days (the metrics design); only the chart's day list widens. |
| The other half of the old "This week" section (gym days, learning days, late starts, tasks done) | The four-counter row moves with the chart, computed for the selected week. Nothing on the old page is dropped. |
| Second section: the entire existing Details section, scoped to the selected week | `DetailsSection` moves to `components/statistics/DetailsSection.tsx` and reads the rollup of the anchored week (KPIs, by-category, daily activity, by-task, recent sessions). |
| The life-balance waffle, recut to the week, right after the stacked bar chart | `CompositionChart` with `windowHours={168}` and the window's composition, placed directly after the "Daily activity" `StatChart` in the Details section. |
| Sleep trend | `SleepTrendChart` over the window's seven nights (Mon-Sun of the selected week). See open decision D1. |

### This month tab (`?tab=month&month=YYYY-MM`)

| Brief | Plan |
|---|---|
| The same skeleton: month navigation arrows, calendar-month boundaries, the header says which month | New `MonthNavigation`, the caption from a new `monthCaption`, the month from `?month=YYYY-MM`. |
| No bar charts. The same line chart as the Today tab, for the month | The same `AccumulationChart`, fed with the month's daily buckets. One component, two granularities: the component takes labelled points and the page labels them. |
| NEW heatmap: the columns are the days of the month, the rows are the achievement levels of the day | New `MonthHeatmap`, fed with the window's days. The row set is in section 5. |
| The "Effectiveness, last 30 days" section, recut to the selected month | The cycle time of the window, in the same three `Reading` boxes. |
| The same 4 glance-style boxes, already monthly | The same four `Reading` boxes as the week tab, computed for the month. The delta line says "vs last month". |
| Sleep trend | `SleepTrendChart`. See open decision D1. |

### What the old page has that the brief does not name

- The "This week" counter row (gym days, learning days, late starts,
  tasks done). It goes with the bar chart to the week tab.
- The "last 30 days" and "all time" periods. The page drops them
  (the brief says the tab replaces the period dropdown). The API keeps
  them.

## 4. The approach

1. The page becomes a tabbed route. The tab is `?tab=` URL state, the
   three tab panels are components, and only the active panel mounts
   (Radix unmounts the inactive content), so one tab costs one
   request.
2. The API answers one window at a time. The endpoint keeps its
   `period` and gains two anchors, `week` and `month`. The response's
   scorecard is split into the now (today, the streak, the current
   work week) and the window (everything about the window that was
   asked for).
3. The window's readings are a generalisation of the existing week
   and month readings: one function that reads a set of day rows and
   produces the same shape for a day, a week or a month.
4. Two new readings are computed from the day rows (and, for the
   hours, from the time log the request already fetched): the
   accumulation buckets and the per-day achievement levels.
5. The charts: one new `AccumulationChart` (Recharts multi-line), one
   new `MonthHeatmap` (a grid), the `CompositionChart` gains the
   window's length, and everything else is reused.

## 5. The component split

### Reused unchanged

| Component | Where it goes |
|---|---|
| `components/scorecard/Glance.tsx` | Today tab, first section. |
| `components/scorecard/Reading.tsx` (`Reading`, `LevelBadge`, `BandMeter`) | The glance-style boxes of the week and month tabs, and the effectiveness boxes. |
| `components/scorecard/WeekWorkChart.tsx` | Week tab, with seven days instead of five. |
| `components/scorecard/SleepTrendChart.tsx` | Week tab and month tab. |
| `components/StatChart.tsx` (the stacked daily activity chart) | Week tab, in the Details section. |
| `components/StatStrip.tsx` | Week tab, in the Details section. |
| `components/RecentSessionsTable.tsx` | Today tab and week tab. |
| `components/LogSessionDialog.tsx` | Today tab and week tab. |
| `components/WeekNavigation.tsx` | Week tab. |
| `components/EmptyState.tsx`, `LoadingStates.tsx`, the `ui/` primitives | Everywhere. |

### Modified

| Component | Change |
|---|---|
| `components/scorecard/CompositionChart.tsx` | Takes `windowHours` (the length of the window, for the coverage caption) and an optional `exclude` list (the Today tab excludes sleep). The empty state moves to the caller, which knows the window. |
| `components/scorecard/WeekWorkChart.tsx` (type only) | Its `weekDays` prop stays `{day, work_minutes}[]`; the window's day list satisfies it structurally. |
| `webui/src/api/types.ts` | The scorecard types change (section 6). |
| `webui/src/api/queries.ts`, `webui/src/api/keys.ts` | `useStatistics` takes the period and the anchors; the query key carries them, so two weeks are two cache entries. |
| `webui/src/routes/settings.tsx` | Only if the shared `TabStrip` is extracted (section 8). |

### Extracted from `routes/statistics.tsx`

| New file | What moves into it |
|---|---|
| `components/scorecard/RhythmToday.tsx` | The inline "Rhythm, today" block (break ratio, window utilisation, off-window minutes), taking `day: ScorecardDay`. |
| `components/statistics/DetailsSection.tsx` | The whole details section: the KPI strip, the by-category table, the daily activity chart, the by-task table, the recent sessions and the log button. It takes the rollup and the window's composition. |

### New

| New file | What it is |
|---|---|
| `webui/src/lib/statistics.ts` | The tab registry (the precedent is `lib/settings.ts`): the tab ids, the labels, `statisticsTabFromValue`, the API period each tab asks for, and the week/month URL helpers. Pure, no React, unit tested. |
| `webui/src/components/statistics/TodayTab.tsx` | The Today panel: the glance, the accumulation chart, the rhythm, the life balance, today's recent sessions. |
| `webui/src/components/statistics/WeekTab.tsx` | The week panel: the navigation, the week at a glance, the chart, the details, the waffle, the sleep trend. |
| `webui/src/components/statistics/MonthTab.tsx` | The month panel: the navigation, the month at a glance, the accumulation chart, the heatmap, the effectiveness, the sleep trend. |
| `webui/src/components/scorecard/AccumulationChart.tsx` | The multi-line chart of the cumulative minutes per session type. Recharts (`LineChart`), one `Line` per category that carries minutes, sleep excluded, a legend and a tooltip. |
| `webui/src/components/scorecard/MonthHeatmap.tsx` | The grid: the columns are the days of the month, the rows are the achievement levels. A CSS grid of small cells, coloured by the level's tone (`levelTone` in `lib/scorecard.ts`), with the row labels on the left and the grid in its own horizontal scroller on a phone. |
| `webui/src/components/MonthNavigation.tsx` | The month arrows and the caption, the twin of `WeekNavigation`. |
| `webui/src/components/TabStrip.tsx` | The settings page's horizontal tab strip, extracted so both pages share one markup. The classes stay exactly as they are, so the settings test that asserts them still passes. Optional: the statistics page can inline the same markup instead. |

### The heatmap's rows

The brief says the plan picks the row set from the existing band and
level definitions. The rows are:

| Row | The day's rule | The level |
|---|---|---|
| Work floor | The day's work minutes against the daily bands (100m floor, 300m target) | `missed` / `floor` / `good` |
| Sleep enough | The day's sleep minutes against the sleep bands (420m floor, 480m target) | `short` / `good` / `long` |
| Workout done | The day's workout minutes | `none` / `met` |
| Learning done | The day's learning minutes | `none` / `met` |
| Tasks done | The day's completed tasks | `none` / `floor` / `good` |

The two binary rows are new domain rules ("a workout day is a day with
workout minutes"), and they are the server's: the API emits the level
of every row for every day, and the browser draws.

## 6. The data and the API

### The endpoint

```
GET /api/v1/productivity/statistics
    ?period=today|this-week|this-month|last-30-days|all-time
    &week=YYYY-MM-DD      (optional; the week; only with period=this-week)
    &month=YYYY-MM        (optional; the month; only with period=this-month)
    &top_n=&recent_limit=
```

- `week` that is not a Monday is moved to its Monday (the same
  forgiving rule the calendar's `mondayIsoOf` uses). `month` that is
  not `YYYY-MM` is a 422.
- `period` without an anchor means the current week or the current
  month, so the old links keep working.
- The period enum keeps its five values. The SPA asks for three of
  them.

### The window

The backend grows a window concept, next to `period_bounds`:

```python
@dataclass(frozen=True)
class Window:
    kind: str          # "day" | "week" | "month" | "span"
    start: date        # inclusive, local
    end: date          # inclusive, local
```

`window_for(period, today, week=None, month=None) -> Window` and
`bounds_for(window) -> PeriodBounds` (the local-midnight-to-UTC
conversion stays in one place, `genesis.tz`).

### The scorecard's two parts

`compute_scorecard(rows, today=today)` keeps its shape for the now
part: `day`, `rolling`, and `current_week` (the current work week,
renamed from `week` so the two weeks cannot be confused). `month`,
`cycle_time`, `life_balance`, `minutes_by_category`, `week_days` and
`sleep_nights` leave the now part.

A new function computes the window part from a set of day rows:

```python
def compute_window(rows, window, previous=None) -> ScorecardWindow
```

and it produces:

- the readings: `work_minutes`, `work_level`,
  `work_minutes_per_work_day`, `active_days`, `active_days_level`,
  `floor_days`, `floor_days_level`, `gym_days`, `gym_days_level`,
  `learning_days`, `learning_days_level`, `late_start_days`,
  `median_start_lag_minutes`, `tasks_completed`,
  `tasks_completed_level`, `family_minutes`, `family_level`,
  `delta_minutes` (per work day against the previous window);
- the composition over the window: `minutes_by_category`,
  `work_minutes_total`, `non_work_minutes_total`,
  `work_to_life_ratio`;
- the cycle time over the window;
- `days`: one entry per calendar day of the window, with the day's
  work minutes and level, sleep minutes and level, workout and
  learning minutes and levels, family minutes and the tasks
  completed and their level;
- `nights`: the window's nights (seven for a week);
- `buckets`: the accumulation buckets (see below).

Two rules the window needs and the current readings do not have:

- **The work days.** The readings count Monday to Friday as the work
  days (the metrics design), while `days` lists every calendar day
  of the window, so the chart shows Saturday and Sunday. The week
  reading's work minutes therefore still come from the five work
  days. See open decision D3.
- **The family floor.** The family's floor is 120 minutes a month. A
  week's floor is the month's floor scaled by the window's length
  (120 x 7 / 30 = 28 minutes); a calendar month keeps 120 minutes
  exactly, so the month reading does not move.

### The accumulation buckets

The buckets are the minutes per category per point of the window, and
the browser computes the running total:

- a day window: 24 buckets, one per hour of the local day, each with
  the minutes of every category;
- a week or a month window: one bucket per day of the window.

The hours are the one reading the day-row cache does not hold. They
are computed from the completed time log the request already fetched
(`fetch_collections`), split at the local hour boundaries with the
same rules the day rows use (`due - start` for the duration, the
local day and hour for the attribution, sleep whole on its end day).
The split belongs next to `_day_fragments` in
`src/genesis/stats/store.py`, which is where the attribution rules
already live.

The buckets exclude nothing: the chart drops the sleep category, the
way the brief says.

### The wire shape

`ScorecardOut` becomes:

```
{
  as_of: date,
  day: ScorecardDayOut,             # unchanged: today's readings
  rolling: ScorecardRollingOut,     # unchanged: the streak
  current_week: ScorecardWeekOut,   # unchanged content, renamed
  sleep_nights: [ScorecardSleepNightOut],   # the trailing seven nights, unchanged
  window: ScorecardWindowOut        # new
}
```

`ScorecardWindowOut`:

```
{
  kind, start, end,
  work_minutes, work_level, work_minutes_per_work_day,
  active_days, active_days_level, floor_days, floor_days_level,
  gym_days, gym_days_level, learning_days, learning_days_level,
  late_start_days, median_start_lag_minutes,
  tasks_completed, tasks_completed_level,
  family_minutes, family_level, delta_minutes,
  minutes_by_category: {category: minutes},
  work_minutes_total, non_work_minutes_total, work_to_life_ratio,
  cycle_time: ScorecardCycleOut,
  days: [ScorecardWindowDayOut],
  nights: [ScorecardSleepNightOut],
  buckets: [ScorecardBucketOut]
}
```

`ScorecardWindowDayOut`: `day`, `work_minutes`, `work_level`,
`sleep_minutes`, `sleep_level`, `workout_minutes`, `workout_level`,
`learning_minutes`, `learning_level`, `family_minutes`,
`tasks_completed`, `tasks_level`.

`ScorecardBucketOut`: `day` (the ISO date), `hour` (the hour of the
day, or null for a day bucket), `minutes_by_category`.

The top level of the response keeps the rollup as it is. The two
duplicated cycle-time fields (`cycle_time_median_minutes`,
`cycle_time_p85_minutes`) stay, computed from the window's cycle
time, so no field disappears from the route.

### The frontend's API layer

- `useStatistics({ period, week, month })` builds
  `/productivity/statistics?period=...&week=...&month=...` and the
  query key carries all three, so a week and a month are separate
  cache entries. `useRefreshStatisticsOnSessionEnd` keeps
  invalidating `queryKeys.statistics.all`, which now covers every
  window.
- `webui/src/api/types.ts` gains the new interfaces and loses the
  ones that moved into the window.

## 7. The URL state

| State | Where | Default | Notes |
|---|---|---|---|
| The tab | `?tab=today\|week\|month` | `today` | The default tab drops the parameter (the settings page's rule). An unknown value falls back to `today`. |
| The week | `?week=YYYY-MM-DD` | the current Monday | The Monday of the week on screen. Written into the URL on the first render of the week tab, with `replace`, the way the calendar page does it. |
| The month | `?month=YYYY-MM` | the current month | The calendar month on screen. Same rule. |

- The tab and the anchors are independent: `?tab=month&month=2026-12`
  is a link to December; the `week` parameter is ignored on the month
  tab and the other way round.
- Switching tabs keeps the anchors, so a reader who walks back to
  the week tab finds the week they left on.
- The arrows push a history entry (the calendar page's `setWeek`
  does the same), so the browser's back button walks the weeks.

## 8. The files and the areas

### Backend

| File | Change |
|---|---|
| `src/genesis/stats/facade.py` | Add `Window`, `window_for`, `bounds_for`. Keep `period_bounds`, `compute_rollup` and `count_completed_tasks` as they are (the Streamlit surface uses them). |
| `src/genesis/stats/scorecard.py` | Add `compute_window` and the `ScorecardWindow` dataclasses. Rename the scorecard's `week` to `current_week`. Add the per-day level helpers (`workout`, `learning`). Keep the band constants. |
| `src/genesis/stats/store.py` | Add the hourly split next to `_day_fragments`: the minutes per category per hour of a local day, from the completed entries. |
| `src/genesis/api/schemas.py` | The new window models; the changed `ScorecardOut`. |
| `src/genesis/api/routers/productivity.py` | The `week` and `month` query parameters; the window computation; the new response assembly. |

### Frontend

| File | Change |
|---|---|
| `webui/src/routes/statistics.tsx` | Becomes the tabbed page: the header, the tab strip, the three panels. The page's own state is the tab. |
| `webui/src/components/statistics/TodayTab.tsx` | New. |
| `webui/src/components/statistics/WeekTab.tsx` | New. |
| `webui/src/components/statistics/MonthTab.tsx` | New. |
| `webui/src/components/statistics/DetailsSection.tsx` | New: the details section, moved out of the route. |
| `webui/src/components/scorecard/RhythmToday.tsx` | New: extracted from the route. |
| `webui/src/components/scorecard/AccumulationChart.tsx` | New. |
| `webui/src/components/scorecard/MonthHeatmap.tsx` | New. |
| `webui/src/components/scorecard/CompositionChart.tsx` | `windowHours` and `exclude`. |
| `webui/src/components/MonthNavigation.tsx` | New. |
| `webui/src/components/TabStrip.tsx` | New: the settings strip, shared. |
| `webui/src/lib/statistics.ts` | New: the tab registry and the URL helpers. |
| `webui/src/lib/calendar.ts` | The month arithmetic: `currentMonthIso`, `addMonthsIso`, `monthCaption`, `monthStartIso`. |
| `webui/src/api/types.ts`, `queries.ts`, `keys.ts` | The window types and the anchored query. |
| `webui/src/routes/settings.tsx` | Only the `TabStrip` extraction. |
| `webui/src/routes/statistics.test.tsx` | Rewritten for the tabs. |
| `webui/src/lib/statistics.test.ts` | New: the tab registry and the URL helpers. |
| `webui/src/components/scorecard/AccumulationChart.test.tsx` | New: the cumulative series and the empty state. |
| `webui/src/components/scorecard/MonthHeatmap.test.tsx` | New: the cells and the levels. |

### Tests (Python)

| File | Change |
|---|---|
| `tests/test_stats.py` | The anchored bounds: a week anchor is a Monday-to-Monday window, a month anchor is the calendar month. |
| `tests/test_stats_scorecard.py` | `compute_window`: the readings of a day, a week and a month; the delta against the previous window; the per-day levels; the family floor. |
| `tests/test_stats_store.py` | The hourly split: the attribution at the hour boundaries, sleep excluded from the hours. |
| `tests/test_api_statistics.py` | The wire shape: the window block, the `week` and `month` anchors, the hourly buckets, the heatmap's day levels. |

### Docs

- `docs/adr/adr-058-statistics-page-period-tabs.md` (written in this
  pass).
- `docs/plans/adr-058-statistics-page-period-tabs.md` (this file).

## 9. The steps

1. **The backend's window.** `Window`, `window_for`, `bounds_for` in
   `src/genesis/stats/facade.py`, with the tests in
   `tests/test_stats.py`.
2. **The window's readings.** `compute_window` and the new dataclasses
   in `src/genesis/stats/scorecard.py`, with the tests in
   `tests/test_stats_scorecard.py`. The per-day levels and the family
   floor come with it.
3. **The hourly buckets.** The split in `src/genesis/stats/store.py`,
   with the tests in `tests/test_stats_store.py`.
4. **The wire.** The schemas and the endpoint: the anchors, the
   window block, the response assembly, with the tests in
   `tests/test_api_statistics.py`.
5. **The frontend's types and query.** `webui/src/api/types.ts`,
   `queries.ts`, `keys.ts`.
6. **The pure helpers.** `webui/src/lib/statistics.ts` (the tab
   registry, the URL helpers) and the month arithmetic in
   `webui/src/lib/calendar.ts`, with their tests.
7. **The charts.** `AccumulationChart` and `MonthHeatmap`, with their
   tests. `CompositionChart` gains `windowHours` and `exclude`.
8. **The extracted pieces.** `RhythmToday` and `DetailsSection`.
9. **The panels.** `TodayTab`, `WeekTab`, `MonthTab`.
10. **The page.** `routes/statistics.tsx` becomes the tabbed page.
    The `TabStrip` extraction, if it is done, comes with it.
11. **The tests.** `routes/statistics.test.tsx` rewritten: the default
    tab, the tab in the URL, the arrows, the content of each tab, and
    the absence of the period dropdown.
12. **The gates.** `make check`, then the dev instance and the
    screenshots.

## 10. The QA plan

**In-repo gates** (all of them, from the repository root):

```
make test          # pytest, the unit tests
make typecheck     # pyright
make lint          # ruff
make format-check  # ruff format
make webui-typecheck
make webui-lint
make webui-test    # vitest
make webui-build
```

`make check` runs the Python gate and the SPA gate.

**The tests that must pass, by name:**

- Python: the new bounds tests, the new window tests, the new hourly
  split tests, and the new wire-shape tests in
  `tests/test_api_statistics.py`. The existing statistics tests stay
  green (the period selector, the top_n and recent_limit caps, the
  empty state, the auth).
- Frontend: the rewritten `statistics.test.tsx` (the tab in the URL,
  the default tab, the week and month navigation, the content of the
  three tabs), the new `lib/statistics.test.ts`, the new chart tests,
  and `settings.test.tsx` unchanged (the `TabStrip` extraction must
  not change the settings page's markup).

**The browser** (the dev instance, fake data only):

```
make dev-up
make webui-shot ROUTE=/statistics WIDTHS=390,1440
make webui-probe
make dev-down
```

Look at the screenshots at 390 and 1440: the tab strip is a
horizontal row at both widths, the week and the month show their
captions and their arrows, the charts fit, and the frame does not
scroll sideways.

Drive the interactions: switch the three tabs, walk a week back and
forward, walk a month back and forward, log a past session from the
Today tab, and check that the URL says what is on screen.

**The empty and the edge cases** (the fixture has the data; the edge
cases come from the tests): a week with nothing logged, a month
before the first logged activity, a day with no sleep, a category
with no minutes, and a month with 31 days.

## 11. The risks

| Risk | What it means | What the plan does about it |
|---|---|---|
| The response shape changes. The scorecard block loses `month`, `cycle_time`, `life_balance`, `minutes_by_category`, `week_days` and `sleep_nights`. | The SPA is the only consumer of this route, and the Streamlit surface reads `genesis.stats` directly, so the blast radius is this repository. | The change is one commit with the frontend and the backend together. The old names are gone in one step, not two. The ADR records it. |
| The window reads a month of day rows. A month before the first logged activity has no rows. | An empty window, not an error. | `compute_window` treats a missing day as a zero day, the way `compute_scorecard` already does. The page shows the empty state. |
| The hourly buckets are not in the day-row cache. | The one reading that is computed on every request. | It is computed from the time log the request already fetched, so it costs a split and not a fetch. It is only needed for a day window, so the week and the month requests do not pay it. |
| The window's readings and the now's readings sit in one response and can be confused. | A figure from the wrong part. | The two parts are named (`now` fields at the top of the scorecard, `window` inside one block), and the panels read one part each. |
| The weekend on the chart, but not in the readings. | The chart shows Saturday's work, the "per work day" figure does not count it. | Deliberate, and recorded: the metrics design defines the work week as Monday to Friday. Open decision D3 asks Gen whether the weekend should count towards the week's work minutes. |
| The month page's heatmap is 31 columns wide. | A cramped grid on a phone. | The grid sits in its own horizontal scroller (the mobile-first rule), the row labels stay on the left, and the cells are small squares. |
| The tab strip is a second copy of the settings page's markup. | Two copies drift. | The shared `TabStrip`, with the settings page's classes unchanged so its test still pins the markup. |
| The API's period enum keeps two values the page no longer uses. | Dead parameters. | They stay because the route is a contract and the Streamlit page has the same five periods. |

## 12. The open decisions

These are for Gen. Each has a recommendation, and none of them blocks
the start of the work.

**D1. The sleep trend's scope on the week and the month pages.**
The brief says "sleep trend (last 7 nights)" for both pages. The
component's data is the trailing seven nights, which is a reading of
the present, while the rest of the week page is about the selected
week. *Recommendation:* the week tab shows the selected week's seven
nights (Mon-Sun), because the page says which week it is about, and
the month tab shows the trailing seven nights, because a month of
nights is the "too many bars" the brief rejected for that page. The
API sends both (`window.nights` and `scorecard.sleep_nights`), so
flipping either tab is a one-line change.

**D2. Sleep in the "Life Balance Today" waffle.** A day's waffle
with sleep in it is a third sleep and two thirds of everything else.
*Recommendation:* the Today tab's waffle excludes sleep and says so
in its caption; the week tab's waffle keeps it (a week is 7 hours of
sleep in 168, which does not dominate).

**D3. Does the weekend count towards the week's work minutes?** The
readings count Monday to Friday as the work days, the metrics
design's rule. The chart shows all seven days, as the brief asks.
*Recommendation:* keep the readings on the work week (the bands do
not move), and show the weekend on the chart only.

**D4. The heatmap's rows.** The brief lets the plan pick. The plan
picks five: work floor, sleep enough, workout done, learning done,
tasks done. *Recommendation:* as listed; a sixth row (family time) is
easy to add if Gen wants it.

**D5. The month tab's sessions.** The brief puts the recent sessions
on the Today tab and the whole details section on the week tab. The
month tab therefore has no sessions table. *Recommendation:* as
briefed; the week's details section already carries the by-task and
by-category tables, and the month page stays short.

**D6. The old `?period=` links.** The page's parameter becomes
`?tab=`. A bookmark with `?period=last-30-days` lands on Today.
*Recommendation:* accept it. The page writes `?tab=` on the first
render, the way the calendar writes `?week=`.

## 13. The report

- Investigated: the current route and every section it renders, the
  statistics endpoint and its response, the scorecard and the day-row
  store, the band and level vocabulary, the settings tab strip
  (ADR-047), the calendar's week navigation, the existing charts, and
  the tests on both sides.
- The plan covers: the content map for the three tabs, the component
  split, the backend's window model and the wire shape, the URL
  state, the files, the ordered steps, the QA gates, the risks and
  the open decisions.
- The ADR is written because the statistics response changes shape
  and the page's unit of organisation changes: that is a commitment
  that is hard to reverse.
- Nothing is implemented and nothing is committed. The only files
  this pass touched are the ADR and this plan.
