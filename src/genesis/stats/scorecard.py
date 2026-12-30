"""The scorecard: the life-system metrics computed from the day rows.

This is the *view* over :class:`~genesis.stats.store.DayRow`. It produces
the derived metrics from the metrics design (levels, windowed aggregates,
ratios, cycle time, life balance, data quality) by scanning a contiguous
span of day rows, so it costs a set of file reads, never a CalDAV REPORT.

It is period-shaped on three fixed windows at once: the current **day**,
the current **work week** (Mon-Fri), and the current **calendar month**,
plus the unbounded lookback that the streaks and rolling aggregates need.
That is why it is computed over the full rolled span (earliest row to
today), not over the UI's selected period: a streak and a rolling 30 are
definitions that ignore the selected window. The UI's period selector
still drives the existing KPI / daily / by-task / recent sections.

Convention: the work week is Monday to Friday (the metrics design). A
**work day** is a Monday-Friday local day. Durations are seconds on the
row, minutes (float) on the metric, to match the existing rollup's
minute-based KPIs.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass, field, replace
from datetime import date, timedelta

from ..category.enums import TimeLogCategory
from .facade import Window, previous_window
from .store import DayRow

# ---------------------------------------------------------------------------
# Constants (the metrics design's band edges and the race window)
# ---------------------------------------------------------------------------

#: Floor / target of work minutes per work day (the maximise band).
DAILY_FLOOR_MINUTES = 100.0
DAILY_TARGET_MINUTES = 300.0

#: Floor / target of work minutes per work week.
WEEKLY_FLOOR_MINUTES = 500.0
WEEKLY_TARGET_MINUTES = 1500.0

#: The race window, in local minutes of day (08:00-16:00 = 480 min).
RACE_WINDOW_MINUTES = 480.0

#: Floor of family minutes per week (floor-only band).
FAMILY_FLOOR_MINUTES = 120.0

#: Sleep band edges, in minutes (7h-8h).
SLEEP_FLOOR_MINUTES = 420.0
SLEEP_TARGET_MINUTES = 480.0


def _minute(day_minutes: float) -> float:
    """Round a minute value to one decimal, matching the rollup KPIs."""
    return round(day_minutes, 1)


def _parse_hm(value: str | None) -> int | None:
    """Parse ``HH:MM`` to minutes-of-day, or ``None`` when absent."""
    if value is None:
        return None
    hh, _, mm = value.partition(":")
    return int(hh) * 60 + int(mm)


def _band_maximise(value: float, floor: float, target: float) -> str:
    if value < floor:
        return "missed"
    if value < target:
        return "floor"
    return "good"


def _band_band(value: float, low: float, high: float) -> str:
    if value < low:
        return "low"
    if value <= high:
        return "good"
    return "high"


def _work_day(d: date) -> bool:
    return d.weekday() < 5  # Mon-Fri


def _week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _days_between(start: date, end: date) -> list[date]:
    """Inclusive list of local days from ``start`` to ``end``."""
    out = []
    cursor = start
    while cursor <= end:
        out.append(cursor)
        cursor += timedelta(days=1)
    return out


# ---------------------------------------------------------------------------
# Result dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ScorecardDay:
    """The current day's levelled readings."""

    work_minutes: float
    work_level: str
    sleep_minutes: float
    sleep_level: str
    break_ratio: float
    break_ratio_level: str
    window_utilisation: float
    window_utilisation_level: str
    off_window_minutes: float
    off_window_level: str
    tasks_completed: int
    tasks_completed_level: str


@dataclass(frozen=True)
class ScorecardWeek:
    """The current work week's readings (Mon-Fri)."""

    work_minutes: float
    work_level: str
    work_minutes_per_work_day: float
    active_days: int
    active_days_level: str
    floor_days: int
    floor_days_level: str
    gym_days: int
    gym_days_level: str
    learning_days: int
    learning_days_level: str
    late_start_days: int
    avg_start_lag_minutes: float
    tasks_completed: int
    week_over_week_delta: float


@dataclass(frozen=True)
class ScorecardRolling:
    """The unbounded / trailing lookback aggregates."""

    streak: int
    rolling_7_mean: float
    rolling_30_mean: float
    volatility_30d: float


@dataclass(frozen=True)
class ScorecardCycle:
    """The effectiveness axis: cycle time over the period's completions."""

    completed: int
    median_minutes: float
    p85_minutes: float
    level: str


@dataclass(frozen=True)
class ScorecardSleepNight:
    """One night of the trailing seven, for the sleep chart.

    ``night`` is the local day the sleep session ended on.
    """

    night: date
    minutes: float


@dataclass(frozen=True)
class ScorecardWindowDay:
    """One calendar day of a window, with each achievement levelled."""

    day: date
    work_minutes: float
    work_level: str
    sleep_minutes: float
    sleep_level: str
    workout_minutes: float
    workout_level: str
    learning_minutes: float
    learning_level: str
    family_minutes: float
    tasks_completed: int
    tasks_level: str


@dataclass(frozen=True)
class ScorecardBucket:
    """One point of the accumulation chart: the minutes per category.

    ``hour`` is the hour of the day for a day window, or ``None`` for
    a day bucket of a week or month window. Minutes are the raw
    minutes of the bucket; the chart computes the running total.
    """

    day: date
    hour: int | None
    minutes_by_category: dict[str, float]


@dataclass(frozen=True)
class ScorecardWindow:
    """The readings of one window: a day, a week, a month, or a span.

    The work readings count Monday to Friday as the work days (the
    metrics design), while ``days`` lists every calendar day of the
    window, so the charts show the weekend. The composition, the
    family minutes and the cycle time cover every calendar day.
    """

    kind: str
    start: date
    end: date
    work_minutes: float
    work_level: str
    work_minutes_per_work_day: float
    active_days: int
    active_days_level: str
    floor_days: int
    floor_days_level: str
    gym_days: int
    gym_days_level: str
    learning_days: int
    learning_days_level: str
    late_start_days: int
    median_start_lag_minutes: float
    tasks_completed: int
    tasks_completed_level: str
    family_minutes: float
    family_level: str
    delta_minutes: float
    #: Category composition over the window, in minutes.
    minutes_by_category: dict[str, float]
    work_minutes_total: float
    non_work_minutes_total: float
    work_to_life_ratio: float
    cycle_time: ScorecardCycle
    days: list[ScorecardWindowDay] = field(default_factory=list)
    #: The window's nights, one per calendar day, oldest first.
    nights: list[ScorecardSleepNight] = field(default_factory=list)
    buckets: list[ScorecardBucket] = field(default_factory=list)


@dataclass(frozen=True)
class Scorecard:
    """The now part of the scorecard: today, the current work week, and the streak.

    The window the page asked for is a separate :class:`ScorecardWindow`
    (:func:`compute_window`), so the two parts cannot be confused.
    """

    as_of: date
    day: ScorecardDay
    current_week: ScorecardWeek
    rolling: ScorecardRolling
    #: The trailing seven nights (oldest first), for the sleep chart.
    sleep_nights: list[ScorecardSleepNight] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Per-day helpers
# ---------------------------------------------------------------------------


def _cat_seconds(row: DayRow, name: str) -> float:
    """Seconds for a category by its string value, tolerant of the key type.

    ``DayRow`` keys its categories by :class:`TimeLogCategory`, but the
    lookup is by the wire string, so the string is resolved to the enum
    first. The loop over the raw keys stays as the fallback for a row
    whose keys are not the enum.
    """
    mbc = row.minutes_by_category
    try:
        cat = TimeLogCategory(name)
    except ValueError:
        return 0.0
    if cat in mbc:
        return float(mbc[cat])
    for k, v in mbc.items():
        if getattr(k, "value", k) == name:
            return float(v)
    return 0.0


def _break_ratio(row: DayRow) -> float:
    work = _cat_seconds(row, "work")
    break_ = _cat_seconds(row, "break")
    return (break_ / work) if work else 0.0


def _window_utilisation(row: DayRow) -> float:
    on = row.on_window_seconds
    return (on / (RACE_WINDOW_MINUTES * 60.0)) if RACE_WINDOW_MINUTES else 0.0


def _start_lag_minutes(row: DayRow) -> float | None:
    """Lag of the first work session past 08:00, or None when no work."""
    start = _parse_hm(row.first_work_session_start)
    if start is None:
        return None
    return max(0.0, start - 8 * 60)


# ---------------------------------------------------------------------------
# The scorecard
# ---------------------------------------------------------------------------


def compute_scorecard(rows: dict[date, DayRow], *, today: date) -> Scorecard:
    """Compute the now part of the scorecard from a map of local day -> :class:`DayRow`.

    ``rows`` should span the full rolled range (earliest row to today). A
    missing day is treated as a zero day (no work, no sleep), which is the
    correct reading for a gap that was never logged.
    """
    # ---- Day -----------------------------------------------------------
    d = rows.get(today) or _zero_row(today)
    work_day = _cat_seconds(d, "work")
    sleep_day = _cat_seconds(d, "sleep")
    off_window = d.off_window_seconds
    day = ScorecardDay(
        work_minutes=_minute(work_day / 60.0),
        work_level=_band_maximise(work_day / 60.0, DAILY_FLOOR_MINUTES, DAILY_TARGET_MINUTES),
        sleep_minutes=_minute(sleep_day / 60.0),
        sleep_level=_sleep_level(sleep_day / 60.0),
        break_ratio=round(_break_ratio(d), 3),
        break_ratio_level=_band_band(_break_ratio(d), 0.15, 0.25),
        window_utilisation=round(_window_utilisation(d), 3),
        window_utilisation_level=_band_maximise(_window_utilisation(d), 0.40, 0.62),
        off_window_minutes=_minute(off_window / 60.0),
        off_window_level=_off_window_level(off_window / 60.0),
        tasks_completed=d.tasks_completed,
        tasks_completed_level=_tasks_completed_level(d.tasks_completed),
    )

    # ---- The current work week -----------------------------------------
    current_week = _week_reading(rows, _week_start(today), today)
    # week-over-week needs the previous work week.
    prev_week_start = _week_start(today) - timedelta(days=7)
    prev_week_end = _week_start(today) - timedelta(days=1)
    current_week = _with_delta(current_week, _week_reading(rows, prev_week_start, prev_week_end))

    # ---- Rolling / streak ---------------------------------------------
    rolling = _rolling_reading(rows, today)

    # ---- The trailing seven nights -------------------------------------
    sleep_nights = [
        ScorecardSleepNight(night=d, minutes=_minute(_cat_seconds(rows.get(d) or _zero_row(d), "sleep") / 60.0))
        for d in _days_between(today - timedelta(days=6), today)
    ]

    return Scorecard(
        as_of=today,
        day=day,
        current_week=current_week,
        rolling=rolling,
        sleep_nights=sleep_nights,
    )


def compute_window(
    rows: dict[date, DayRow],
    window: Window,
    *,
    today: date | None = None,
    buckets: list[ScorecardBucket] | None = None,
) -> ScorecardWindow:
    """Compute the readings of one :class:`Window` from the day rows.

    The work readings count Monday to Friday as the work days (the
    metrics design), while ``days``, ``nights``, the composition, the
    family minutes and the cycle time cover every calendar day of the
    window. The delta is per work day against the previous window of
    the same kind. ``buckets`` carries the accumulation points the
    caller computed from the time log (24 hourly buckets for a day
    window, one per day otherwise); when omitted the window's day
    rows are bucketed by day.

    ``today`` caps the work-day divisor at the elapsed work days, so
    the current month reads as it did before (per work day so far),
    while a past month divides by all of its work days.
    """
    all_days = _days_between(window.start, window.end)
    work_days = [d for d in all_days if _work_day(d) and (today is None or d <= today)]

    work_minutes = _work_minutes_in(rows, work_days)
    active = _active_days_in(rows, work_days)
    floor = _floor_days_in(rows, work_days)
    gym = _cat_days_in(rows, work_days, "workout")
    learning = _cat_days_in(rows, work_days, "learning")
    late = _late_start_days_in(rows, work_days)
    lags = _start_lags_in(rows, work_days)
    n_work = len(work_days) or 1
    per_work_day = work_minutes / 60.0 / n_work
    work_level = _window_work_level(window, per_work_day, work_minutes / 60.0)

    family = sum(_cat_seconds(rows.get(d) or _zero_row(d), "family") for d in all_days)
    family_floor = FAMILY_FLOOR_MINUTES * len(all_days) / 30.0 if window.kind != "month" else FAMILY_FLOOR_MINUTES
    tasks = _completed_in(rows, work_days)

    composition = _composition_for_days(rows, all_days)
    work_total = sum(v for k, v in composition.items() if k == "work")
    total = sum(composition.values())
    non_work = total - work_total

    previous = previous_window(window)
    previous_per_work_day = _window_per_work_day(rows, previous, today)

    days = [_window_day(rows, d) for d in all_days]
    nights = [
        ScorecardSleepNight(night=d, minutes=_minute(_cat_seconds(rows.get(d) or _zero_row(d), "sleep") / 60.0))
        for d in all_days
    ]

    return ScorecardWindow(
        kind=window.kind,
        start=window.start,
        end=window.end,
        work_minutes=_minute(work_minutes / 60.0),
        work_level=work_level,
        work_minutes_per_work_day=_minute(per_work_day),
        active_days=active,
        active_days_level=_band_int(active, 2, 5),
        floor_days=floor,
        floor_days_level=_band_int(floor, 1, 5),
        gym_days=gym,
        gym_days_level=_band_int(gym, 1, 3),
        learning_days=learning,
        learning_days_level=_band_int(learning, 1, 3),
        late_start_days=late,
        median_start_lag_minutes=_minute(statistics.median(lags)) if lags else 0.0,
        tasks_completed=tasks,
        tasks_completed_level=_tasks_completed_level(tasks),
        family_minutes=_minute(family / 60.0),
        family_level="met" if family / 60.0 >= family_floor else "missed",
        delta_minutes=_minute(per_work_day - previous_per_work_day),
        minutes_by_category=composition,
        work_minutes_total=_minute(work_total),
        non_work_minutes_total=_minute(non_work),
        work_to_life_ratio=round(work_total / non_work, 3) if non_work else 0.0,
        cycle_time=_cycle_reading_for_days(rows, all_days),
        days=days,
        nights=nights,
        buckets=buckets if buckets is not None else _day_buckets(rows, all_days),
    )


def _window_work_level(window: Window, per_work_day: float, work_minutes: float) -> str:
    """The level of a window's work minutes.

    A week is read against the weekly bands (the total), a day or a
    month against the daily bands (the per-work-day normalisation).
    """
    if window.kind == "week":
        return _band_maximise(work_minutes, WEEKLY_FLOOR_MINUTES, WEEKLY_TARGET_MINUTES)
    return _band_maximise(per_work_day, DAILY_FLOOR_MINUTES, DAILY_TARGET_MINUTES)


def _window_per_work_day(rows: dict[date, DayRow], window: Window, today: date | None = None) -> float:
    work_days = [d for d in _days_between(window.start, window.end) if _work_day(d) and (today is None or d <= today)]
    if not work_days:
        return 0.0
    return _work_minutes_in(rows, work_days) / 60.0 / len(work_days)


def _window_day(rows: dict[date, DayRow], day: date) -> ScorecardWindowDay:
    row = rows.get(day) or _zero_row(day)
    work = _cat_seconds(row, "work") / 60.0
    sleep = _cat_seconds(row, "sleep") / 60.0
    workout = _cat_seconds(row, "workout") / 60.0
    learning = _cat_seconds(row, "learning") / 60.0
    return ScorecardWindowDay(
        day=day,
        work_minutes=_minute(work),
        work_level=_band_maximise(work, DAILY_FLOOR_MINUTES, DAILY_TARGET_MINUTES),
        sleep_minutes=_minute(sleep),
        sleep_level=_sleep_level(sleep),
        workout_minutes=_minute(workout),
        workout_level=_met_level(workout),
        learning_minutes=_minute(learning),
        learning_level=_met_level(learning),
        family_minutes=_minute(_cat_seconds(row, "family") / 60.0),
        tasks_completed=row.tasks_completed,
        tasks_level=_tasks_completed_level(row.tasks_completed),
    )


def _met_level(minutes: float) -> str:
    """A binary achievement: a day with minutes of the category is met."""
    return "met" if minutes > 0 else "none"


def _day_buckets(rows: dict[date, DayRow], days: list[date]) -> list[ScorecardBucket]:
    """One bucket per day, from the day rows (the day-window hours come
    from the hourly split in :mod:`genesis.stats.store`)."""
    buckets = []
    for d in days:
        row = rows.get(d) or _zero_row(d)
        buckets.append(
            ScorecardBucket(
                day=d,
                hour=None,
                minutes_by_category={
                    getattr(k, "value", str(k)): _minute(v / 60.0) for k, v in row.minutes_by_category.items()
                },
            )
        )
    return buckets


def _composition_for_days(rows: dict[date, DayRow], days: list[date]) -> dict[str, float]:
    total: dict[str, float] = {}
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        for k, v in row.minutes_by_category.items():
            key = getattr(k, "value", str(k))
            total[key] = total.get(key, 0.0) + _minute(float(v) / 60.0)
    return total


def _cycle_reading_for_days(rows: dict[date, DayRow], days: list[date]) -> ScorecardCycle:
    all_cycle: list[int] = []
    completed = 0
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        completed += row.tasks_completed
        all_cycle.extend(row.cycle_time_seconds_of_completed_tasks)
    all_cycle.sort()
    median_min = (statistics.median(all_cycle) / 60.0) if all_cycle else 0.0
    p85 = _percentile(all_cycle, 0.85) / 60.0 if all_cycle else 0.0
    return ScorecardCycle(
        completed=completed,
        median_minutes=_minute(median_min),
        p85_minutes=_minute(p85),
        level=_cycle_level(median_min),
    )


def _zero_row(day: date) -> DayRow:
    from .store import _empty_categories

    return DayRow(day=day, dirty=False, minutes_by_category=_empty_categories())


def _sleep_level(minutes: float) -> str:
    if minutes < SLEEP_FLOOR_MINUTES:
        return "short"
    if minutes <= SLEEP_TARGET_MINUTES:
        return "good"
    return "long"


def _off_window_level(minutes: float) -> str:
    if minutes == 0:
        return "clean"
    if minutes <= 60.0:
        return "minor"
    return "heavy"


def _tasks_completed_level(n: int) -> str:
    if n == 0:
        return "none"
    if n <= 2:
        return "floor"
    return "good"


def _active_days_in(rows: dict[date, DayRow], days: list[date]) -> int:
    return sum(1 for d in days if _cat_seconds(rows.get(d) or _zero_row(d), "work") > 0)


def _floor_days_in(rows: dict[date, DayRow], days: list[date]) -> int:
    return sum(1 for d in days if _cat_seconds(rows.get(d) or _zero_row(d), "work") / 60.0 >= DAILY_FLOOR_MINUTES)


def _cat_days_in(rows: dict[date, DayRow], days: list[date], cat: str) -> int:
    return sum(1 for d in days if _cat_seconds(rows.get(d) or _zero_row(d), cat) > 0)


def _work_minutes_in(rows: dict[date, DayRow], days: list[date]) -> float:
    return sum(_cat_seconds(rows.get(d) or _zero_row(d), "work") for d in days)


def _late_start_days_in(rows: dict[date, DayRow], days: list[date]) -> int:
    count = 0
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        lag = _start_lag_minutes(row)
        if lag is not None and lag > 0:
            count += 1
    return count


def _start_lags_in(rows: dict[date, DayRow], days: list[date]) -> list[float]:
    lags = []
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        lag = _start_lag_minutes(row)
        if lag is not None:
            lags.append(lag)
    return lags


def _completed_in(rows: dict[date, DayRow], days: list[date]) -> int:
    return sum((rows.get(d) or _zero_row(d)).tasks_completed for d in days)


def _work_days_in_range(start: date, end: date) -> list[date]:
    return [d for d in _days_between(start, end) if _work_day(d)]


def _week_reading(rows: dict[date, DayRow], start: date, end: date) -> ScorecardWeek:
    work_days = _work_days_in_range(start, min(end, date.max))
    work_minutes = _work_minutes_in(rows, work_days)
    active = _active_days_in(rows, work_days)
    floor = _floor_days_in(rows, work_days)
    gym = _cat_days_in(rows, work_days, "workout")
    learning = _cat_days_in(rows, work_days, "learning")
    late = _late_start_days_in(rows, work_days)
    lags = _start_lags_in(rows, work_days)
    per_day = (work_minutes / 5.0 / 60.0) if work_minutes else 0.0
    return ScorecardWeek(
        work_minutes=_minute(work_minutes / 60.0),
        work_level=_band_maximise(work_minutes / 60.0, WEEKLY_FLOOR_MINUTES, WEEKLY_TARGET_MINUTES),
        work_minutes_per_work_day=_minute(per_day),
        active_days=active,
        active_days_level=_band_int(active, 2, 5),
        floor_days=floor,
        floor_days_level=_band_int(floor, 1, 5),
        gym_days=gym,
        gym_days_level=_band_int(gym, 1, 3),
        learning_days=learning,
        learning_days_level=_band_int(learning, 1, 3),
        late_start_days=late,
        avg_start_lag_minutes=_minute(sum(lags) / len(lags)) if lags else 0.0,
        tasks_completed=_completed_in(rows, work_days),
        week_over_week_delta=0.0,
    )


def _band_int(value: int, floor: int, target: int) -> str:
    if value < floor:
        return "missed" if floor != 1 else "none"
    if value < target:
        return "partial"
    return "full" if target == 5 else "good"


def _with_delta(week: ScorecardWeek, prev: ScorecardWeek) -> ScorecardWeek:
    # week-over-week: difference in per-work-day minutes.
    delta = week.work_minutes_per_work_day - prev.work_minutes_per_work_day
    return _replace(week, week_over_week_delta=_minute(delta))


def _rolling_reading(rows: dict[date, DayRow], today: date) -> ScorecardRolling:
    # Streak: consecutive work days (Mon-Fri) at the floor, ending today,
    # skipping weekends and stopping at the first work day below the floor.
    streak = 0
    cursor = today
    # Cap the lookback to avoid an unbounded scan on a fresh user.
    for _ in range(366):
        if _work_day(cursor):
            work = _cat_seconds(rows.get(cursor) or _zero_row(cursor), "work") / 60.0
            if work >= DAILY_FLOOR_MINUTES:
                streak += 1
            else:
                break
        cursor -= timedelta(days=1)

    def _mean(days: int) -> float:
        days_list = _days_between(today - timedelta(days=days - 1), today)
        vals = [_cat_seconds(rows.get(d) or _zero_row(d), "work") / 60.0 for d in days_list]
        return _minute(sum(vals) / len(vals)) if vals else 0.0

    r7 = _mean(7)
    r30 = _mean(30)

    # Volatility: median absolute deviation of the trailing 30 daily work
    # minutes (the metrics design's choice over standard deviation).
    days30 = _days_between(today - timedelta(days=29), today)
    vals = [_cat_seconds(rows.get(d) or _zero_row(d), "work") / 60.0 for d in days30]
    if len(vals) >= 2:
        med = statistics.median(vals)
        mad = statistics.median([abs(v - med) for v in vals])
        volatility = _minute(mad)
    else:
        volatility = 0.0

    return ScorecardRolling(
        streak=streak,
        rolling_7_mean=r7,
        rolling_30_mean=r30,
        volatility_30d=volatility,
    )


def _cycle_level(median_minutes: float) -> str:
    days = median_minutes / (60.0 * 24.0)
    if days <= 3:
        return "fast"
    if days <= 7:
        return "okay"
    return "slow"


def _percentile(sorted_values: list[int], q: float) -> float:
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    rank = (len(sorted_values) - 1) * q
    lo = int(rank)
    hi = min(lo + 1, len(sorted_values) - 1)
    frac = rank - lo
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * frac


def _replace(instance, **changes):
    return replace(instance, **changes)
