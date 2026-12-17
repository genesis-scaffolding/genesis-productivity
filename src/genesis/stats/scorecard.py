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
class ScorecardMonth:
    """The current calendar month's readings."""

    work_minutes: float
    work_level: str
    work_minutes_per_work_day: float
    active_days: int
    floor_days: int
    gym_days: int
    learning_days: int
    late_start_days: int
    median_start_lag_minutes: float
    tasks_completed: int
    month_over_month_delta: float
    family_minutes: float
    family_level: str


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
class ScorecardLifeBalance:
    """The life-balance composition over the period."""

    work_minutes: float
    non_work_minutes: float
    work_to_life_ratio: float


@dataclass(frozen=True)
class ScorecardWeekDay:
    """One work day of the current week (Mon-Fri), for the week chart."""

    day: date
    work_minutes: float


@dataclass(frozen=True)
class ScorecardSleepNight:
    """One night of the trailing seven, for the sleep chart.

    ``night`` is the local day the sleep session ended on.
    """

    night: date
    minutes: float


@dataclass(frozen=True)
class Scorecard:
    """The full scorecard for today."""

    as_of: date
    day: ScorecardDay
    week: ScorecardWeek
    month: ScorecardMonth
    rolling: ScorecardRolling
    cycle_time: ScorecardCycle
    life_balance: ScorecardLifeBalance
    #: Category composition over the trailing 30 days (seconds).
    minutes_by_category: dict[str, float] = field(default_factory=dict)
    #: The current work week, Monday to Friday, for the week chart.
    week_days: list[ScorecardWeekDay] = field(default_factory=list)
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
    """Compute the scorecard from a map of local day -> :class:`DayRow`.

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

    # ---- Week ----------------------------------------------------------
    week = _week_reading(rows, _week_start(today), today)
    # week-over-week needs the previous work week.
    prev_week_start = _week_start(today) - timedelta(days=7)
    prev_week_end = _week_start(today) - timedelta(days=1)
    week = _with_delta(week, _week_reading(rows, prev_week_start, prev_week_end))

    # ---- Month ---------------------------------------------------------
    month = _month_reading(rows, today.replace(day=1), today)
    prev_month_end = today.replace(day=1) - timedelta(days=1)
    prev_month_start = prev_month_end.replace(day=1)
    month = _with_month_delta(month, _month_reading(rows, prev_month_start, prev_month_end))

    # ---- Rolling / streak ---------------------------------------------
    rolling = _rolling_reading(rows, today)

    # ---- Cycle time (trailing 30) --------------------------------------
    cycle = _cycle_reading(rows, today)

    # ---- Life balance (trailing 30) ------------------------------------
    life = _life_balance_reading(rows, today)
    composition = _composition(rows, today)

    # ---- Charts: the week and the trailing seven nights -----------------
    week_start = _week_start(today)
    week_days = [
        ScorecardWeekDay(day=d, work_minutes=_minute(_cat_seconds(rows.get(d) or _zero_row(d), "work") / 60.0))
        for d in _work_days_in_range(week_start, week_start + timedelta(days=4))
    ]
    sleep_nights = [
        ScorecardSleepNight(night=d, minutes=_minute(_cat_seconds(rows.get(d) or _zero_row(d), "sleep") / 60.0))
        for d in _days_between(today - timedelta(days=6), today)
    ]

    return Scorecard(
        as_of=today,
        day=day,
        week=week,
        month=month,
        rolling=rolling,
        cycle_time=cycle,
        life_balance=life,
        minutes_by_category=composition,
        week_days=week_days,
        sleep_nights=sleep_nights,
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


def _month_reading(rows: dict[date, DayRow], start: date, end: date) -> ScorecardMonth:
    work_days = _work_days_in_range(start, end)
    work_minutes = _work_minutes_in(rows, work_days)
    active = _active_days_in(rows, work_days)
    floor = _floor_days_in(rows, work_days)
    gym = _cat_days_in(rows, work_days, "workout")
    learning = _cat_days_in(rows, work_days, "learning")
    late = _late_start_days_in(rows, work_days)
    lags = _start_lags_in(rows, work_days)
    n_work = len(work_days) or 1
    per_work_day = work_minutes / 60.0 / n_work
    family = sum(_cat_seconds(rows.get(d) or _zero_row(d), "family") for d in _days_between(start, end))
    median_lag = statistics.median(lags) if lags else 0.0
    return ScorecardMonth(
        work_minutes=_minute(work_minutes / 60.0),
        # A month is read against the daily bands, normalised per work
        # day (the metrics design's month normalisation rule).
        work_level=_band_maximise(per_work_day, DAILY_FLOOR_MINUTES, DAILY_TARGET_MINUTES),
        work_minutes_per_work_day=_minute(per_work_day),
        active_days=active,
        floor_days=floor,
        gym_days=gym,
        learning_days=learning,
        late_start_days=late,
        median_start_lag_minutes=_minute(median_lag),
        tasks_completed=_completed_in(rows, work_days),
        month_over_month_delta=0.0,
        family_minutes=_minute(family / 60.0),
        family_level="met" if family / 60.0 >= FAMILY_FLOOR_MINUTES else "missed",
    )


def _with_month_delta(month: ScorecardMonth, prev: ScorecardMonth) -> ScorecardMonth:
    delta = month.work_minutes_per_work_day - prev.work_minutes_per_work_day
    return _replace(month, month_over_month_delta=_minute(delta))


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


def _cycle_reading(rows: dict[date, DayRow], today: date) -> ScorecardCycle:
    days = _days_between(today - timedelta(days=29), today)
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
    level = _cycle_level(median_min)
    return ScorecardCycle(
        completed=completed,
        median_minutes=_minute(median_min),
        p85_minutes=_minute(p85),
        level=level,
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


def _life_balance_reading(rows: dict[date, DayRow], today: date) -> ScorecardLifeBalance:
    days = _days_between(today - timedelta(days=29), today)
    work = sum(_cat_seconds(rows.get(d) or _zero_row(d), "work") for d in days)
    total = 0.0
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        for _k, v in row.minutes_by_category.items():
            total += float(v)
    non_work = total - work
    ratio = (work / non_work) if non_work else 0.0
    return ScorecardLifeBalance(
        work_minutes=_minute(work / 60.0),
        non_work_minutes=_minute(non_work / 60.0),
        work_to_life_ratio=round(ratio, 3),
    )


def _composition(rows: dict[date, DayRow], today: date) -> dict[str, float]:
    days = _days_between(today - timedelta(days=29), today)
    total: dict[str, float] = {}
    for d in days:
        row = rows.get(d)
        if row is None:
            continue
        for k, v in row.minutes_by_category.items():
            key = getattr(k, "value", str(k))
            total[key] = total.get(key, 0.0) + float(v)
    return total


def _replace(instance, **changes):
    return replace(instance, **changes)
