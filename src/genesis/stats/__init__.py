"""Statistics rollup facade.

Pure aggregation over completed time log entries and task completion
timestamps. No I/O, no UI, no network. Both the Streamlit Statistics
page and the FastAPI ``/api/v1/productivity/statistics`` endpoint call
:func:`compute_rollup` to get a :class:`Rollup`. The UI formats the
result for display; the API serialises it as JSON.

Period labels match the UI segmented control exactly so a caller can
ask "what does this-week look like?" without knowing the underlying
window math:

    - ``today``         local midnight today through local midnight tomorrow
    - ``this-week``     Monday of the current week through end of today
    - ``this-month``    1st of the current month through end of today
    - ``last-30-days``  29 days ago through end of today
    - ``all-time``      epoch onwards; upper bound is the latest entry's day

All datetimes on :class:`~genesis.entities.TimeLogEntry` are tz-aware
UTC per the project tz convention. Local-day bucketing uses
:func:`genesis.tz.to_local`.
"""

from .facade import (
    ByCategory,
    DailyPoint,
    Kpis,
    Period,
    PeriodBounds,
    RecentSession,
    Rollup,
    TaskBucket,
    Window,
    bounds_for,
    compute_rollup,
    count_completed_tasks,
    duration_seconds,
    period_bounds,
    previous_window,
    window_for,
)
from .scorecard import Scorecard, ScorecardWindow, compute_scorecard, compute_window
from .store import (
    DayRow,
    all_time_start_day,
    backfill,
    days_for_window,
    earliest_activity_day,
    fetch_collections,
    load_row,
    load_rows,
    mark_dirty,
    roll_day,
    save_row,
    snapshot_etag,
)

__all__ = [
    "Period",
    "PeriodBounds",
    "Window",
    "ScorecardWindow",
    "bounds_for",
    "previous_window",
    "window_for",
    "compute_window",
    "Kpis",
    "DailyPoint",
    "TaskBucket",
    "ByCategory",
    "RecentSession",
    "Rollup",
    "compute_rollup",
    "count_completed_tasks",
    "duration_seconds",
    "period_bounds",
    "DayRow",
    "load_row",
    "save_row",
    "load_rows",
    "roll_day",
    "mark_dirty",
    "days_for_window",
    "fetch_collections",
    "backfill",
    "snapshot_etag",
    "all_time_start_day",
    "earliest_activity_day",
    "Scorecard",
    "compute_scorecard",
]
