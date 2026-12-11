# Scorecard day-row store: implementation spec

Build the per-user, per-day rollup cache that the life-system scorecard reads
from. This is a new, self-contained module plus an ADR. **Do not touch the
core facade** (`src/genesis/core/facade.py`) — the dirty-mark hooks there are a
separate, later step.

Read these first for context (do not modify them):

- `src/genesis/stats/facade.py` — the existing rollup. Your roll function must
  reproduce its session attribution and duration rules exactly.
- `src/genesis/category/enums.py` — the ten categories.
- `src/genesis/tz.py` — `to_local`, `to_utc`. All entity datetimes are UTC;
  day attribution is on the **local** day.
- `docs/adr/adr-040-the-facade-owns-the-side-effects-of-a-domain-event.md` —
  the pattern your ADR extends.

## 1. ADR

Add `docs/adr/adr-041-the-scorecard-rolls-the-day-not-the-request.md`.

It cites ADR-040 and extends its decision to a third consequence of a domain
event: the dirty mark on the day-row cache. It must record:

- The unit of cache is the **local day**, one JSON file per day, under the
  user's data directory. Past days are immutable except via a dirty flag; the
  current day is always computed fresh and never served from cache.
- A write that touches a past day sets that day's row `dirty`; the next read
  recomputes just that day from CalDAV. This is the "cache first, recompute
  after a successful calculation" rule with invalidation by fact instead of a
  TTL.
- A second, coarser tripwire: each rolled row stores a `collection_etag`
  snapshot (the etag of the task collection and the time-log collection at roll
  time). On the next roll, a drifted etag marks the day dirty, catching
  out-of-band edits (external CalDAV clients, hand-edited files) that the
  write hook cannot see.
- The facade is the only place that knows the cache exists. It calls a
  `stats` entry point with raw UTC datetimes; the local-day mapping and the
  file layout are the `stats` module's business. The session/caldav layers
  know nothing about statistics.
- Failure policy matches ADR-040: best-effort, wrapped, logged as a warning.
  A missed dirty mark is a stale day, not a data loss; the etag check repairs
  it. XP/notification are events the user experiences, the dirty mark is
  bookkeeping, so the mechanism is the same with a weaker promise.

Keep it in the house style of ADR-040 (Context / Decision / Status /
Consequences / References).

## 2. The module: `src/genesis/stats/store.py`

A pure, dependency-light module. It imports from `..category.enums`,
`..entities`, `..tz`, and the standard library. No imports from `..api`,
`..ui`, or `..core`. It takes an explicit data directory (`Path`) and an
explicit caldav facade as arguments; it does not construct its own facade.

### 2.1 The day row

A frozen dataclass `DayRow` with exactly these fields (JSON key in
parentheses). Times are integer seconds; times-of-day are `HH:MM` strings or
`None`; the category map always carries all ten keys.

- `day: date` (`"day"` as `YYYY-MM-DD`)
- `version: int` (`"version"`, current value `1`)
- `timezone: str` (`"timezone"`, the system zone name)
- `collection_etag: str` (`"collection_etag"`, see 2.4; empty string if
  unknown)
- `dirty: bool` (`"dirty"`)
- `session_count: int` (`"session_count"`) — sessions started on the day
- `countdown_session_count: int` (`"countdown_session_count"`)
- `countup_session_count: int` (`"countup_session_count"`)
- `minutes_by_category: dict[TimeLogCategory, float]`
  (`"minutes_by_category"`) — seconds, all ten categories, zero included
- `on_window_minutes: float` (`"on_window_minutes"`) — **work** seconds inside
  the 08:00–16:00 local race window
- `off_window_minutes: float` (`"off_window_minutes"`) — **work** seconds
  outside that window
- `first_work_session_start: str | None` (`"first_work_session_start"`, `HH:MM`)
- `last_work_session_end: str | None` (`"last_work_session_end"`, `HH:MM`)
- `unlinked_work_minutes: float` (`"unlinked_work_minutes"`) — work seconds
  with no `task_id`
- `tasks_completed: int` (`"tasks_completed"`) — local day of `completed_at`
- `tasks_created: int` (`"tasks_created"`) — local day of `created_at`
- `cycle_time_seconds_of_completed_tasks: list[int]`
  (`"cycle_time_seconds_of_completed_tasks"`) — sorted; one entry per task
  completed on the day, `completed_at - created_at` in whole seconds
- `open_task_count: int` (`"open_task_count"`) — open tasks as of end of day
- `open_task_age_days: list[int]` (`"open_task_age_days"`) — sorted; whole
  days, `day - created_at`, over those open tasks

There is **no** `tasks_cancelled` field (the metric was dropped by decision).

JSON is a flat object at the file root (not a list). Use the human-readable
keys above, no abbreviations.

### 2.2 File layout and serde

- One file per day at `<data_dir>/stats/days/YYYY-MM-DD.json`.
- `data_dir` is the user's per-user data directory (the same one that holds
  `profile/`). In dev it resolves under `.dev/home/share/genesis/<user>/`.
  Accept it as an argument; do not hard-code the XDG path.
- `load_row(data_dir, day) -> DayRow | None` and `save_row(data_dir, row)`.
  `save_row` creates parent dirs and writes atomically (write to a temp file in
  the same directory, then `os.replace`) so a crash never leaves a half row.
- `load_rows(data_dir, start, end) -> dict[date, DayRow]` for a half-open
  `[start, end)` range, by filename. A missing file is simply absent from the
  result (that is the "not rolled" signal, distinct from a rolled zero row).
- Serialize with `json`, `indent=2`, keys in the order listed above, a
  trailing newline. The file must be readable by a human at a glance.

### 2.3 The roll

`roll_day(data_dir, caldav, day, *, now=None) -> DayRow`

Roll one local day from CalDAV and save it. The roll must reproduce the
attribution and duration rules of `compute_rollup` in `stats/facade.py`:

- **Duration** of a completed session is `due - start` in seconds (`0` if
  either is missing). Only COMPLETED entries count.
- **Session counts** (`session_count`, `countdown_session_count`,
  `countup_session_count`) are attributed to the **start day**.
- **Non-sleep minutes** are **split by day**: for each local day the session
  overlaps, add the seconds of the overlap. A 15:30–17:00 session contributes
  30 min to day D and 60 min to D+1.
- **Sleep is the exception**: the whole sleep session is attributed to the
  **end day** (the day of `due`), and its count is attributed to the end day
  too. Its minutes go to `minutes_by_category["sleep"]` on the end day only.
- `on_window_minutes` / `off_window_minutes` are computed **over work
  sessions only**, per day fragment, against the 08:00–16:00 local race window.
  They sum to the day's `minutes_by_category["work"]`.
- `first_work_session_start` / `last_work_session_end` are the local `HH:MM`
  of the earliest work-session start and latest work-session end on the day
  (of the start-day attribution for the start, and the day's work end). `None`
  when the day has no work session.
- `unlinked_work_minutes` is work seconds on the day whose session has no
  `task_id`.
- **Tasks**: `tasks_completed` counts tasks whose local `completed_at` is the
  day (status COMPLETED, `completed_at` set). `tasks_created` counts tasks whose
  local `created_at` is the day. `cycle_time_seconds_of_completed_tasks` is the
  sorted list of `int((completed_at - created_at).total_seconds())` for tasks
  completed on the day.
- **Open task stock**: `open_task_count` and `open_task_age_days` are the tasks
  that are not COMPLETED and not CANCELED, as of end of the day, with age in
  whole days (`day - created_at.date()`). This is a per-day stock, so it is
  recomputed from the full task list at roll time (it is the one field that is
  not a pure sum over the day's own events).
- Fetch data with two calls: `caldav.list_time_log()` (completed) and
  `caldav.list_tasks()` (all). Do not add new caldav methods.
- The roll saves the row with `dirty=False` and a fresh `collection_etag`
  (see 2.4).

Because the open-task stock is a whole-list snapshot, rolling an old day
recomputes that field against the *current* task list, which is the best
available approximation and is documented as such in the module docstring.

### 2.4 Etag snapshot

`collection_etag` is a short string built from the etag of the two
collections the day depends on (the time-log collection and the task
collection). Provide `snapshot_etag(caldav) -> str` that returns something
stable like `"time-log:<etag>;tasks:<etag>"` (or `""` if either is
unavailable). The roll stores it; the dirty-detection helper compares it.

### 2.5 Dirty marking

`mark_dirty(data_dir, *moments: datetime) -> list[date]`

Given UTC moments, compute the set of **local days** they touch (a session
straddling midnight touches two), and for each day: if a row file exists, set
`dirty=True` and save it; if it does not exist, create a zero row (all
defaults, `dirty=True`, `version=1`, the timezone, empty etag) and save it, so
the next read knows the day must be rolled. Return the sorted list of touched
days. A moment with a missing/None is skipped.

`days_for_window(data_dir, start, end, *, now=None) -> dict[date, DayRow | None]`

The read path the endpoint uses: for a half-open local-day window, load the
rows; for each day whose row is `dirty` or whose `collection_etag` has drifted,
roll it (re-fetch from caldav); for the **current day** (the day containing
`now`), always roll fresh and do not trust the cached row. Return a map of
every day in the window to its `DayRow` (never `None`: a day with no data and
no row gets a rolled zero row so the caller can tell "not tracked" apart from
"rolled, nothing logged").

Pass `caldav` into `days_for_window` as well; keep the signature
`days_for_window(data_dir, caldav, start, end, *, now=None)`.

### 2.6 First-load backfill

`backfill(data_dir, caldav, *, up_to=None) -> list[date]`

For a user with existing history and no rows yet: list the completed time log
and tasks once, find the earliest and latest local day with any activity
(union of session start days, sleep end days, task event days), and roll every
day in that span. This is the one-shot path; normal operation after it is
per-day. If there is no activity, do nothing and return `[]`.

## 3. Tests: `tests/test_stats_store.py`

Use the existing test fixtures (`tests/conftest.py`, `tests/mock_caldav.py`).
Follow the style of `tests/test_stats.py`. Cover at least:

- **Schema round-trip**: `save_row` then `load_row` returns an equal row; the
  file's JSON keys are exactly the human-readable names, in order; all ten
  categories are present in `minutes_by_category` including zeros.
- **Roll attribution** (build a small caldav mock with known entries/tasks):
  a session straddling midnight splits its non-sleep minutes across two day
  files; a sleep session lands entirely on its end day; a countdown and a
  countup session increment the right counters on the start day.
- **Work window**: a work session inside 08:00–16:00 goes to `on_window`,
  outside to `off_window`, and on+off equals the work total; a non-work
  session off-window does not move `off_window_minutes`.
- **Task fields**: a task completed on the day increments `tasks_completed`
  and appends its cycle time; a task created on the day increments
  `tasks_created`; an open task appears in `open_task_age_days`.
- **mark_dirty**: a moment that straddles midnight marks two day files; a day
  with no existing row gets a zero row created with `dirty=True`.
- **days_for_window**: a dirty day is re-rolled; the current day is always
  re-rolled even when clean; a clean past day is served from cache (assert
  caldav was not called for it).
- **etag drift**: change the stored `collection_etag`, and the next
  `days_for_window` re-rolls the day.
- **backfill**: a user with history over several days gets one row per
  activity day, none for gaps.

Run the store's own tests with `uv run pytest tests/test_stats_store.py -q`
and iterate until green. Do **not** run the whole suite; the facade hooks are
not wired yet, so full-suite runs are a later step.

## 4. Definition of done

- `src/genesis/stats/store.py` exists and its docstring states the attribution
  rules and the open-stock approximation.
- `src/genesis/stats/__init__.py` exports the public names (`DayRow`,
  `load_row`, `save_row`, `load_rows`, `roll_day`, `mark_dirty`,
  `days_for_window`, `backfill`, `snapshot_etag`).
- `docs/adr/adr-041-...md` written in house style, citing ADR-040.
- `tests/test_stats_store.py` green in isolation.
- `python -m genesis.category.migration` and the rest of the repo are
  untouched. No edits to `src/genesis/core/facade.py`, the caldav layer, or
  the API.
- A one-paragraph summary of what you built, the exact public API, and any
  place you had to make a judgement call (list each judgement call
  explicitly).
