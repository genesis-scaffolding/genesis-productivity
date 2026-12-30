"""Statistics rollup logic.

Pure aggregation over completed time log entries and task completion
timestamps. Used by the Streamlit Statistics page and the FastAPI
``/api/v1/productivity/statistics`` endpoint. No imports from the UI or the
API package — those modules are callers, not dependencies.

Period scope
------------
``period`` filters every section of the rollup: KPIs, the daily
activity series, the by-task table, and the recent-sessions list.
There is no "always show the last N regardless of period" mode; pick
``all-time`` to see the longest recent-sessions window.

Duration convention
-------------------
The recorded duration for a completed session is ``due - start``
(ADR-014): countdown auto-stopped at the target keeps the target;
manually stopped countdowns and count-ups reflect actual elapsed.
None on either side contributes zero.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from datetime import time as _time
from enum import StrEnum

from ..category.enums import TimeLogCategory
from ..entities import Task, TaskStatus, TimeLogEntry
from ..tz import to_local, to_utc


class Period(StrEnum):
    """Period selector for the rollup. Values match the wire enum."""

    TODAY = "today"
    THIS_WEEK = "this-week"
    THIS_MONTH = "this-month"
    LAST_30_DAYS = "last-30-days"
    ALL_TIME = "all-time"


PERIOD_DEFAULT = Period.THIS_WEEK


@dataclass(frozen=True)
class PeriodBounds:
    """UTC ``(start, end)`` for a period. ``end=None`` means open-ended.

    For non-all-time periods ``end`` is the start of *tomorrow* in the
    system's local zone, expressed in UTC. Comparison against
    ``entry.start`` uses ``>=`` so an entry exactly on the boundary is
    excluded (the boundary is the start of the next day, not the end
    of today).
    """

    start: datetime
    end: datetime | None


def period_bounds(period: Period, today: date) -> PeriodBounds:
    """Return UTC bounds for ``period`` relative to ``today``.

    Local midnight is converted to UTC via :func:`genesis.tz.to_utc`,
    so the boundary tracks the system's local timezone (which is what
    the UI does).
    """
    today_start = to_utc(_time_combine(today, _time.min))
    if period == Period.TODAY:
        tomorrow_start = to_utc(_time_combine(today + timedelta(days=1), _time.min))
        return PeriodBounds(start=today_start, end=tomorrow_start)
    if period == Period.THIS_WEEK:
        week_start_date = today - timedelta(days=today.weekday())
        start = to_utc(_time_combine(week_start_date, _time.min))
        return PeriodBounds(start=start, end=today_start + timedelta(days=1))
    if period == Period.THIS_MONTH:
        month_start_date = today.replace(day=1)
        start = to_utc(_time_combine(month_start_date, _time.min))
        return PeriodBounds(start=start, end=today_start + timedelta(days=1))
    if period == Period.LAST_30_DAYS:
        start = today_start - timedelta(days=29)
        return PeriodBounds(start=start, end=today_start + timedelta(days=1))
    if period == Period.ALL_TIME:
        return PeriodBounds(start=datetime(1970, 1, 1, tzinfo=UTC), end=None)
    raise ValueError(f"Unknown period: {period}")


@dataclass(frozen=True)
class Window:
    """A calendar window the statistics page asks for, by local day.

    ``kind`` is ``"day"`` for a single local day, ``"week"`` for a
    Monday-start week, ``"month"`` for a calendar month, and ``"span"``
    for any other inclusive ``[start, end]`` range. Unlike
    :func:`period_bounds`, a window always covers its full span: a week
    is Monday to Sunday and a month is the 1st to the last day, even
    when the window runs past today.
    """

    kind: str
    start: date
    end: date


def window_for(
    period: Period,
    today: date,
    *,
    week: date | None = None,
    month: tuple[int, int] | None = None,
) -> Window:
    """Return the :class:`Window` for ``period`` relative to ``today``.

    ``week`` anchors a ``this-week`` window: any day of the week is
    moved to its Monday. ``month`` is a ``(year, month)`` pair that
    anchors a ``this-month`` window. An anchor that does not belong to
    the period is ignored, and a period without an anchor is the
    current week or the current month, so the old links keep working.
    """
    if period == Period.TODAY:
        return Window(kind="day", start=today, end=today)
    if period == Period.THIS_WEEK:
        anchor = week if week is not None else today
        monday = anchor - timedelta(days=anchor.weekday())
        return Window(kind="week", start=monday, end=monday + timedelta(days=6))
    if period == Period.THIS_MONTH:
        year, month_number = month if month is not None else (today.year, today.month)
        if not 1 <= month_number <= 12:
            raise ValueError(f"Unknown month: {month_number}")
        start = date(year, month_number, 1)
        if month_number == 12:
            end = date(year, 12, 31)
        else:
            end = date(year, month_number + 1, 1) - timedelta(days=1)
        return Window(kind="month", start=start, end=end)
    if period == Period.LAST_30_DAYS:
        return Window(kind="span", start=today - timedelta(days=29), end=today)
    if period == Period.ALL_TIME:
        return Window(kind="span", start=date(1970, 1, 1), end=today)
    raise ValueError(f"Unknown period: {period}")


def previous_window(window: Window) -> Window:
    """Return the window immediately before ``window``, of the same kind.

    A day steps back one day, a week back seven, a month back one
    calendar month, and a span back by its own length. The window's
    readings use it for the delta against the previous window.
    """
    if window.kind == "day":
        return Window(kind="day", start=window.start - timedelta(days=1), end=window.end - timedelta(days=1))
    if window.kind == "week":
        return Window(
            kind="week",
            start=window.start - timedelta(days=7),
            end=window.end - timedelta(days=7),
        )
    if window.kind == "month":
        if window.start.month == 1:
            previous = Window(
                kind="month", start=date(window.start.year - 1, 12, 1), end=date(window.start.year - 1, 12, 31)
            )
        else:
            previous_start = date(window.start.year, window.start.month - 1, 1)
            previous = Window(kind="month", start=previous_start, end=window.start - timedelta(days=1))
        return previous
    length = (window.end - window.start).days
    return Window(
        kind="span", start=window.start - timedelta(days=length + 1), end=window.end - timedelta(days=length + 1)
    )


def bounds_for(window: Window) -> PeriodBounds:
    """Return the UTC bounds of a :class:`Window`.

    The start is local midnight of ``window.start`` and the end is
    local midnight of the day after ``window.end``, so an entry on
    the boundary day is included and the next day is not. This is
    the one place the local-to-UTC conversion of a window happens.
    """
    start = to_utc(_time_combine(window.start, _time.min))
    end = to_utc(_time_combine(window.end + timedelta(days=1), _time.min))
    return PeriodBounds(start=start, end=end)


def _time_combine(d: date, t: _time) -> datetime:
    return datetime.combine(d, t)


def duration_seconds(entry: TimeLogEntry) -> float:
    """Recorded duration of a completed session in seconds.

    Returns ``due - start`` when both are set, ``0`` when either is
    ``None``. Per ADR-014: countdown auto-stopped at the target keeps
    the target (``due = start + duration``); manually stopped
    countdowns and count-ups reflect actual elapsed.
    """
    if entry.due is None or entry.start is None:
        return 0.0
    return (entry.due - entry.start).total_seconds()


@dataclass(frozen=True)
class Kpis:
    total_minutes: float
    session_count: int
    avg_minutes: float
    tasks_touched: int
    minutes_by_category: dict[TimeLogCategory, float]


def count_completed_tasks(tasks: list[Task], period: Period, today: date) -> int:
    """Count tasks completed within ``period``.

    A task counts when its status is ``COMPLETED``, its
    ``completed_at`` timestamp is set, and that timestamp falls in the
    half-open window ``[bounds.start, bounds.end)``. The window comes
    from :func:`period_bounds`, so the count uses the same local
    calendar boundaries as the rest of the statistics page.

    Args:
        tasks: Tasks to inspect, typically ``caldav.list_tasks()``.
        period: Which window to count over.
        today: Reference date for the period bounds. Pass
            ``date.today()`` at the call site.

    Returns:
        The number of matching tasks. Tasks that are not completed,
        or that carry no completion timestamp, are never counted.
    """
    bounds = period_bounds(period, today)
    return sum(
        1
        for task in tasks
        if task.status == TaskStatus.COMPLETED
        and task.completed_at is not None
        and _in_bounds(task.completed_at, bounds)
    )


@dataclass(frozen=True)
class DailyPoint:
    """Minutes of focus for a single local day.

    ``minutes_by_category`` always carries an entry for every
    :class:`TimeLogCategory` value (zero included), so the UI can
    stack columns without checking for missing keys.
    """

    day: date
    minutes: float
    minutes_by_category: dict[TimeLogCategory, float]


@dataclass(frozen=True)
class TaskBucket:
    """Aligned sessions grouped by task title (UI's groupby semantics)."""

    title: str
    count: int
    total_seconds: float
    avg_seconds: float


@dataclass(frozen=True)
class ByCategory:
    """Per-category aggregate. Total time and count for one category."""

    category: TimeLogCategory
    total_seconds: float
    count: int


@dataclass(frozen=True)
class RecentSession:
    """One row in the recent-sessions list."""

    uid: str
    start: datetime
    label: str
    task_title: str
    mode: str
    duration_seconds: float
    category: TimeLogCategory


@dataclass(frozen=True)
class Rollup:
    """Aggregated statistics for a single period.

    All sections are filtered to the period; there is no
    period-independent section. To widen the recent-sessions window,
    use ``Period.ALL_TIME``.

    Attributes:
        period: Echo of the input period so the wire response carries
            what was asked for.
        kpis: Top-line totals, including a per-category seconds
            breakdown.
        daily: One :class:`DailyPoint` per local day in the period
            span, including zero days. For ``all-time`` the span runs
            from the earliest entry's local day to the latest entry's
            local day (empty when there are no entries).
        by_task: Top-N buckets by ``total_seconds`` descending. Only
            aligned sessions (with a ``task_id``) appear here.
        by_category: One :class:`ByCategory` per category in the
            enum, sorted by ``total_seconds`` descending. Categories
            with zero time still appear (with ``total_seconds=0``)
            so the UI list never grows or shrinks unexpectedly.
        recent: Most-recent N sessions **within the period**, newest
            first. Switch to ``Period.ALL_TIME`` to see the longest
            recent-sessions window.
    """

    period: Period
    kpis: Kpis
    daily: list[DailyPoint]
    by_task: list[TaskBucket]
    by_category: list[ByCategory]
    recent: list[RecentSession]


def _in_bounds(moment: datetime, bounds: PeriodBounds) -> bool:
    """Return True iff ``moment`` falls in the half-open window."""
    if moment < bounds.start:
        return False
    if bounds.end is not None and moment >= bounds.end:
        return False
    return True


def _in_period(entry: TimeLogEntry, bounds: PeriodBounds) -> bool:
    return _in_bounds(entry.start, bounds)


def compute_rollup(
    entries: list[TimeLogEntry],
    period: Period,
    today: date,
    task_titles: dict[str, str],
    *,
    top_n: int = 10,
    recent_n: int = 20,
) -> Rollup:
    """Compute KPIs, daily, by-task, and recent sessions for ``period``.

    ``period`` filters every section of the returned rollup; there is
    no period-independent section.

    Args:
        entries: Completed-history time log entries. The caller is
            responsible for passing the right set (typically
            ``caldav.list_time_log()`` which defaults to COMPLETED).
        period: Which window to roll up. Affects KPIs, daily, by-task,
            and recent sessions.
        today: Reference date for the period bounds. Pass
            ``date.today()`` at the call site.
        task_titles: ``task_id`` -> ``title``. The UI/API caller
            resolves these via ``caldav.get_task()``. Missing UIDs
            render as ``"(deleted)"`` to match the UI; sessions with no
            ``task_id`` are excluded from ``by_task`` and use an empty
            title in ``recent``.
        top_n: Cap on the ``by_task`` list (default 10 to match UI).
        recent_n: Cap on the ``recent`` list (default 20 to match UI).
    """
    bounds = period_bounds(period, today)
    in_period = [e for e in entries if _in_period(e, bounds)]

    seconds_by_category: dict[TimeLogCategory, float] = dict.fromkeys(TimeLogCategory, 0.0)
    for e in in_period:
        seconds_by_category[e.category] += duration_seconds(e)
    total_seconds = sum(seconds_by_category.values())
    minutes_by_category = {cat: round(secs / 60.0, 1) for cat, secs in seconds_by_category.items()}
    total_minutes = round(total_seconds / 60.0, 1)
    count = len(in_period)
    avg_minutes = round(total_minutes / count, 1) if count else 0.0
    task_ids = {e.task_id for e in in_period if e.task_id is not None}
    kpis = Kpis(
        total_minutes=total_minutes,
        session_count=count,
        avg_minutes=avg_minutes,
        tasks_touched=len(task_ids),
        minutes_by_category=minutes_by_category,
    )

    by_day_minutes: dict[date, dict[TimeLogCategory, float]] = defaultdict(lambda: dict.fromkeys(TimeLogCategory, 0.0))
    for e in in_period:
        local_day = to_local(e.start).date()
        by_day_minutes[local_day][e.category] += duration_seconds(e) / 60.0
    if bounds.end is not None:
        # Fixed-window period: always span the full window (zero days
        # included) so the UI bar chart shows the empty range.
        end_day = to_local(bounds.end - timedelta(microseconds=1)).date()
        start_day = to_local(bounds.start).date()
        cursor = start_day
        daily = []
        while cursor <= end_day:
            mins = by_day_minutes.get(cursor, dict.fromkeys(TimeLogCategory, 0.0))
            daily.append(
                DailyPoint(
                    day=cursor,
                    minutes=round(sum(mins.values()), 1),
                    minutes_by_category={c: round(mins.get(c, 0.0), 1) for c in TimeLogCategory},
                )
            )
            cursor += timedelta(days=1)
    elif by_day_minutes:
        # All-time: bound by the data span only. With no data, return
        # an empty list (the UI shows the "no sessions yet" info).
        start_day = min(by_day_minutes.keys())
        end_day = max(by_day_minutes.keys())
        daily = []
        cursor = start_day
        while cursor <= end_day:
            mins = by_day_minutes.get(cursor, dict.fromkeys(TimeLogCategory, 0.0))
            daily.append(
                DailyPoint(
                    day=cursor,
                    minutes=round(sum(mins.values()), 1),
                    minutes_by_category={c: round(mins.get(c, 0.0), 1) for c in TimeLogCategory},
                )
            )
            cursor += timedelta(days=1)
    else:
        daily = []

    by_task: dict[str, TaskBucket] = {}
    for e in in_period:
        if e.task_id is None:
            continue
        title = task_titles.get(e.task_id, "(deleted)")
        secs = duration_seconds(e)
        existing = by_task.get(title)
        if existing is None:
            by_task[title] = TaskBucket(
                title=title,
                count=1,
                total_seconds=secs,
                avg_seconds=secs,
            )
        else:
            new_count = existing.count + 1
            new_total = existing.total_seconds + secs
            by_task[title] = TaskBucket(
                title=title,
                count=new_count,
                total_seconds=new_total,
                avg_seconds=new_total / new_count,
            )
    ranked = sorted(by_task.values(), key=lambda b: b.total_seconds, reverse=True)[:top_n]

    recent_sorted = sorted(in_period, key=lambda e: e.start, reverse=True)[:recent_n]
    recent = [
        RecentSession(
            uid=e.uid,
            start=e.start,
            label=e.label,
            task_title=(task_titles.get(e.task_id, "(deleted)") if e.task_id is not None else ""),
            mode=e.mode.value,
            duration_seconds=duration_seconds(e),
            category=e.category,
        )
        for e in recent_sorted
    ]

    by_category = sorted(
        (
            ByCategory(
                category=cat,
                total_seconds=round(seconds_by_category[cat], 1),
                count=sum(1 for e in in_period if e.category == cat),
            )
            for cat in TimeLogCategory
        ),
        key=lambda b: b.total_seconds,
        reverse=True,
    )

    return Rollup(
        period=period,
        kpis=kpis,
        daily=daily,
        by_task=ranked,
        by_category=by_category,
        recent=recent,
    )
