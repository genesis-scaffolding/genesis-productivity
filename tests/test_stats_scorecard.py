"""Unit tests for the scorecard's derived metrics.

``compute_scorecard`` is a pure function of a map of local day to
:class:`DayRow` plus a reference ``today``: no I/O, no network, no clock.
These tests build rows with hand-computed values and assert each reading,
so a regression in a level band, the streak, a rolling window, a cycle-time
percentile, or a life-balance ratio fails the suite in milliseconds.

The row's ``minutes_by_category`` carries **seconds** (the store's
convention); the helpers below build a single-category row so the test
data reads in minutes and is converted once.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from genesis.category.enums import TimeLogCategory
from genesis.stats.facade import Period, window_for
from genesis.stats.scorecard import compute_scorecard, compute_window
from genesis.stats.store import DayRow

#: A fixed reference day: a Friday, so the work week has all five work days.
TODAY = date(2026, 12, 11)


def _row(day: date, *, minutes: float = 0.0, cat: TimeLogCategory = TimeLogCategory.WORK) -> DayRow:
    """One day with ``minutes`` of ``cat`` logged (converted to seconds)."""
    mbc = dict.fromkeys(TimeLogCategory, 0.0)
    mbc[cat] = minutes * 60.0
    return DayRow(day=day, dirty=False, minutes_by_category=mbc)


def _single(row: DayRow) -> dict[date, DayRow]:
    return {row.day: row}


def _range_rows(
    start: date,
    end: date,
    *,
    minutes: float = 0.0,
    cat: TimeLogCategory = TimeLogCategory.WORK,
) -> dict[date, DayRow]:
    """One row per day in the inclusive range, each with ``minutes``."""
    rows: dict[date, DayRow] = {}
    cursor = start
    while cursor <= end:
        rows[cursor] = _row(cursor, minutes=minutes, cat=cat)
        cursor += timedelta(days=1)
    return rows


# ---------------------------------------------------------------------------
# Day levels: every band edge on both sides
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "work_min, level",
    [(0, "missed"), (99.9, "missed"), (100, "floor"), (299.9, "floor"), (300, "good")],
)
def test_day_work_level_bands(work_min: float, level: str) -> None:
    sc = compute_scorecard(_single(_row(TODAY, minutes=work_min)), today=TODAY)
    assert sc.day.work_level == level


@pytest.mark.parametrize(
    "sleep_min, level",
    [(0, "short"), (419, "short"), (420, "good"), (480, "good"), (481, "long")],
)
def test_day_sleep_level_bands(sleep_min: float, level: str) -> None:
    sc = compute_scorecard(_single(_row(TODAY, minutes=sleep_min, cat=TimeLogCategory.SLEEP)), today=TODAY)
    assert sc.day.sleep_level == level


@pytest.mark.parametrize(
    "work_min, break_min, level",
    [(600, 0, "low"), (600, 90, "good"), (600, 150, "good"), (600, 151, "high")],
)
def test_day_break_ratio_bands(work_min: float, break_min: float, level: str) -> None:
    work = _row(TODAY, minutes=work_min, cat=TimeLogCategory.WORK)
    mbc = dict(work.minutes_by_category)
    mbc[TimeLogCategory.BREAK] = break_min * 60.0
    sc = compute_scorecard(_single(DayRow(day=TODAY, minutes_by_category=mbc)), today=TODAY)
    assert sc.day.break_ratio_level == level


@pytest.mark.parametrize(
    "on_sec, level",
    # 40% of the 480-minute (28800s) window is 11520s; 62% is 17856s.
    [(11519, "missed"), (11520, "floor"), (17855, "floor"), (17856, "good")],
)
def test_day_window_utilisation_bands(on_sec: float, level: str) -> None:
    row = _row(TODAY, minutes=on_sec / 60.0)
    row = DayRow(day=TODAY, minutes_by_category=row.minutes_by_category, on_window_seconds=on_sec)
    sc = compute_scorecard(_single(row), today=TODAY)
    assert sc.day.window_utilisation_level == level


@pytest.mark.parametrize(
    "off_min, level",
    [(0, "clean"), (1, "minor"), (60, "minor"), (61, "heavy")],
)
def test_day_off_window_level_bands(off_min: float, level: str) -> None:
    row = _row(TODAY, minutes=off_min)
    row = DayRow(day=TODAY, minutes_by_category=row.minutes_by_category, off_window_seconds=off_min * 60.0)
    sc = compute_scorecard(_single(row), today=TODAY)
    assert sc.day.off_window_level == level


@pytest.mark.parametrize(
    "n, level",
    [(0, "none"), (1, "floor"), (2, "floor"), (3, "good")],
)
def test_day_tasks_completed_level(n: int, level: str) -> None:
    row = _row(TODAY, minutes=0)
    row = DayRow(day=TODAY, tasks_completed=n)
    sc = compute_scorecard(_single(row), today=TODAY)
    assert sc.day.tasks_completed_level == level


# ---------------------------------------------------------------------------
# Week readings
# ---------------------------------------------------------------------------


def test_week_floor_days_and_active_days() -> None:
    # Mon and Tue at the 100-min floor, Wed and Thu empty, Fri (today) at the
    # floor: three active, three at floor.
    rows = _range_rows(TODAY - timedelta(days=4), TODAY)
    rows[TODAY - timedelta(days=4)] = _row(TODAY - timedelta(days=4), minutes=100)
    rows[TODAY - timedelta(days=3)] = _row(TODAY - timedelta(days=3), minutes=100)
    rows[TODAY] = _row(TODAY, minutes=100)
    sc = compute_scorecard(rows, today=TODAY)
    assert sc.current_week.active_days == 3
    assert sc.current_week.floor_days == 3
    # 300 work minutes over the week.
    assert sc.current_week.work_minutes == 300.0
    # Work minutes are summed over the five work days, so 300/5 = 60/day.
    assert sc.current_week.work_minutes_per_work_day == 60.0
    assert sc.current_week.work_level == "missed"  # 300 < the 500 weekly floor
    assert sc.current_week.active_days_level == "partial"
    assert sc.current_week.floor_days_level == "partial"


def test_week_workoverwork_uses_per_work_day_normalisation() -> None:
    # This work week (Mon-Fri) has 300 work minutes (60/day). The previous
    # work week has 600 (120/day): the delta is -60, the per-work-day
    # comparison, not the raw total difference of -300.
    cur = _range_rows(TODAY - timedelta(days=4), TODAY)
    cur[TODAY - timedelta(days=4)] = _row(TODAY - timedelta(days=4), minutes=300)
    prev_start = TODAY - timedelta(days=11)  # previous Monday
    prev_end = TODAY - timedelta(days=5)  # previous Friday
    prev = _range_rows(prev_start, prev_end)
    prev[prev_start] = _row(prev_start, minutes=600)
    rows = {**cur, **prev}
    sc = compute_scorecard(rows, today=TODAY)
    assert sc.current_week.work_minutes_per_work_day == 60.0
    assert sc.current_week.week_over_week_delta == pytest.approx(-60.0)


def test_week_late_start_days_count_work_days_after_eight() -> None:
    # A work day with no work session is not late; one that starts at 09:00
    # is late by 60 minutes; one that starts at 08:00 is not late.
    rows = _range_rows(TODAY - timedelta(days=4), TODAY)
    # Friday (today): starts 09:00 -> late, lag 60.
    rows[TODAY] = DayRow(
        day=TODAY,
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.WORK: 30 * 60.0},
        first_work_session_start="09:00",
    )
    # Thursday: starts 08:00 -> not late.
    rows[TODAY - timedelta(days=1)] = DayRow(
        day=TODAY - timedelta(days=1),
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.WORK: 30 * 60.0},
        first_work_session_start="08:00",
    )
    sc = compute_scorecard(rows, today=TODAY)
    assert sc.current_week.late_start_days == 1
    # The average spans both work days with a session: Friday lag 60, Thursday
    # lag 0 -> 30.
    assert sc.current_week.avg_start_lag_minutes == pytest.approx(30.0)


# ---------------------------------------------------------------------------
# The window readings: a day, a week, a month
# ---------------------------------------------------------------------------


def test_window_month_normalises_by_work_days() -> None:
    # A month where every work day logged 100 minutes: per-work-day is 100
    # (a "floor" day), regardless of how many work days the month has.
    first = TODAY.replace(day=1)
    rows = {}
    cursor = first
    while cursor <= TODAY:
        if cursor.weekday() < 5:
            rows[cursor] = _row(cursor, minutes=100)
        cursor += timedelta(days=1)
    window = compute_window(rows, window_for(Period.THIS_MONTH, TODAY), today=TODAY)
    # 9 work days in 1st-11th Dec 2026 (Mon-Fri; Dec 5-6 are the weekend).
    assert len(rows) == 9
    assert window.work_minutes == pytest.approx(900.0)
    assert window.work_minutes_per_work_day == pytest.approx(100.0)
    assert window.work_level == "floor"
    assert window.floor_days == 9
    # The days list every calendar day of the month, work days or not.
    assert len(window.days) == 31
    assert window.days[0].day == date(2026, 12, 1)
    assert window.days[-1].day == date(2026, 12, 31)


def test_window_month_family_floor_is_120() -> None:
    # 120 family minutes over the month meets the floor; 60 does not.
    row = DayRow(
        day=TODAY,
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.FAMILY: 120 * 60.0},
    )
    window = compute_window(_single(row), window_for(Period.THIS_MONTH, TODAY))
    assert window.family_minutes == pytest.approx(120.0)
    assert window.family_level == "met"

    row2 = DayRow(
        day=TODAY,
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.FAMILY: 60 * 60.0},
    )
    assert compute_window(_single(row2), window_for(Period.THIS_MONTH, TODAY)).family_level == "missed"


def test_window_week_family_floor_scales_by_length() -> None:
    # A week floor is the month's 120 scaled by 7 / 30: 28 minutes.
    row = DayRow(
        day=TODAY,
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.FAMILY: 28 * 60.0},
    )
    assert compute_window(_single(row), window_for(Period.THIS_WEEK, TODAY)).family_level == "met"
    row2 = DayRow(
        day=TODAY,
        minutes_by_category=dict.fromkeys(TimeLogCategory, 0.0) | {TimeLogCategory.FAMILY: 27 * 60.0},
    )
    assert compute_window(_single(row2), window_for(Period.THIS_WEEK, TODAY)).family_level == "missed"


def test_window_week_keeps_the_weekend_on_the_chart_but_not_in_the_readings() -> None:
    # Saturday and Sunday work minutes appear in the days list (the chart
    # shows them) but not in the week's work minutes (D3).
    rows = _range_rows(TODAY - timedelta(days=4), TODAY + timedelta(days=2), minutes=0)
    rows[TODAY] = _row(TODAY, minutes=100)  # Friday
    rows[TODAY + timedelta(days=1)] = _row(TODAY + timedelta(days=1), minutes=300)  # Saturday
    rows[TODAY + timedelta(days=2)] = _row(TODAY + timedelta(days=2), minutes=300)  # Sunday
    window = compute_window(rows, window_for(Period.THIS_WEEK, TODAY))
    assert window.work_minutes == pytest.approx(100.0)
    assert window.work_minutes_per_work_day == pytest.approx(20.0)
    assert len(window.days) == 7
    assert window.days[-1].work_minutes == pytest.approx(300.0)
    assert window.days[-1].work_level == "good"
    assert len(window.nights) == 7


def test_window_week_delta_is_per_work_day_against_the_previous_week() -> None:
    # This week: 300 work minutes over 5 work days (60/day). The previous
    # week: 600 (120/day). The delta is -60, not the raw -300.
    cur = _range_rows(TODAY - timedelta(days=4), TODAY)
    cur[TODAY - timedelta(days=4)] = _row(TODAY - timedelta(days=4), minutes=300)
    prev_start = TODAY - timedelta(days=11)
    prev = _range_rows(prev_start, prev_start + timedelta(days=6))
    prev[prev_start] = _row(prev_start, minutes=600)
    window = compute_window({**cur, **prev}, window_for(Period.THIS_WEEK, TODAY))
    assert window.work_minutes_per_work_day == 60.0
    assert window.delta_minutes == pytest.approx(-60.0)


def test_window_day_readings_and_per_day_levels() -> None:
    mbc = dict.fromkeys(TimeLogCategory, 0.0) | {
        TimeLogCategory.WORK: 250 * 60.0,
        TimeLogCategory.SLEEP: 460 * 60.0,
        TimeLogCategory.WORKOUT: 30 * 60.0,
        TimeLogCategory.LEARNING: 20 * 60.0,
        TimeLogCategory.FAMILY: 10 * 60.0,
    }
    row = DayRow(day=TODAY, minutes_by_category=mbc, tasks_completed=3)
    window = compute_window(_single(row), window_for(Period.TODAY, TODAY))
    assert window.kind == "day"
    assert window.work_minutes == pytest.approx(250.0)
    assert window.work_level == "floor"
    assert window.tasks_completed == 3
    assert window.tasks_completed_level == "good"
    day = window.days[0]
    assert day.work_level == "floor"
    assert day.sleep_level == "good"
    assert day.workout_level == "met"
    assert day.learning_level == "met"
    assert day.family_minutes == pytest.approx(10.0)
    assert day.tasks_level == "good"
    assert window.minutes_by_category["work"] == pytest.approx(250.0)
    assert window.work_minutes_total == pytest.approx(250.0)
    assert window.non_work_minutes_total == pytest.approx(520.0)
    assert window.work_to_life_ratio == pytest.approx(250.0 / 520.0, abs=0.01)
    # The default buckets are one per day, from the day rows.
    assert len(window.buckets) == 1
    assert window.buckets[0].hour is None
    assert window.buckets[0].minutes_by_category["work"] == pytest.approx(250.0)


def test_window_day_levels_are_none_when_nothing_is_logged() -> None:
    window = compute_window({}, window_for(Period.TODAY, TODAY))
    day = window.days[0]
    assert day.work_level == "missed"
    assert day.sleep_level == "short"
    assert day.workout_level == "none"
    assert day.learning_level == "none"
    assert day.tasks_level == "none"
    assert window.work_minutes == 0.0
    assert window.family_level == "missed"


# ---------------------------------------------------------------------------
# Rolling aggregates and the streak
# ---------------------------------------------------------------------------


def test_streak_counts_consecutive_floor_meeting_work_days_ending_today() -> None:
    # Mon-Fri at the floor (120 each): a five-day streak ending today (Fri).
    rows = _range_rows(TODAY - timedelta(days=4), TODAY, minutes=120)
    sc = compute_scorecard(rows, today=TODAY)
    assert sc.rolling.streak == 5


def test_streak_stops_at_the_first_sub_floor_work_day() -> None:
    # Today (Fri) below the floor stops the streak even though earlier days
    # met it.
    rows = _range_rows(TODAY - timedelta(days=4), TODAY, minutes=120)
    rows[TODAY] = _row(TODAY, minutes=50)
    sc = compute_scorecard(rows, today=TODAY)
    assert sc.rolling.streak == 0


def test_streak_skips_weekends() -> None:
    # Today is Friday; a full Mon-Fri at the floor is a 5-streak. If today
    # were Monday the prior weekend would be skipped, not counted. Verify the
    # weekend-skip by giving Mon-Fri at floor and asserting the count is the
    # work days, not the calendar span.
    rows = _range_rows(TODAY - timedelta(days=4), TODAY, minutes=120)
    # Add the weekend just before: it must not extend the streak.
    rows[TODAY - timedelta(days=5)] = _row(TODAY - timedelta(days=5), minutes=120)  # Sunday
    rows[TODAY - timedelta(days=6)] = _row(TODAY - timedelta(days=6), minutes=120)  # Saturday
    sc = compute_scorecard(rows, today=TODAY)
    # Five work days (Mon-Fri); the weekend rows are ignored.
    assert sc.rolling.streak == 5


def test_rolling_mean_and_mad_resist_heavy_tails() -> None:
    # 27 zero days and 3 days of 300 minutes over the trailing 30.
    start = TODAY - timedelta(days=29)
    rows = _range_rows(start, TODAY, minutes=0)
    rows[TODAY] = _row(TODAY, minutes=300)
    rows[TODAY - timedelta(days=1)] = _row(TODAY - timedelta(days=1), minutes=300)
    rows[TODAY - timedelta(days=2)] = _row(TODAY - timedelta(days=2), minutes=300)
    sc = compute_scorecard(rows, today=TODAY)
    # Mean: 900 / 30 = 30 minutes.
    assert sc.rolling.rolling_30_mean == pytest.approx(30.0)
    # Median absolute deviation: the median of 30 daily values is 0 (27 zeros),
    # so the median of the deviations is 0. Three bad days do not make the
    # month "variable" - the design's stated reason for MAD over std.
    assert sc.rolling.volatility_30d == 0.0
    # The same data under a standard deviation would be ~52; the assertion
    # above is what pins the choice.
    import statistics

    vals = [0.0] * 27 + [300.0, 300.0, 300.0]
    assert statistics.pstdev(vals) > 40.0  # sanity: std would have flagged it


def test_rolling_7_uses_the_trailing_seven_days() -> None:
    # Only the trailing 7 days count; an older spike is excluded.
    start = TODAY - timedelta(days=29)
    rows = _range_rows(start, TODAY, minutes=0)
    rows[TODAY - timedelta(days=28)] = _row(TODAY - timedelta(days=28), minutes=700)  # outside the 7
    rows[TODAY] = _row(TODAY, minutes=70)
    sc = compute_scorecard(rows, today=TODAY)
    # Trailing 7: one day of 70, six of 0 -> 10.
    assert sc.rolling.rolling_7_mean == pytest.approx(10.0)


# ---------------------------------------------------------------------------
# Cycle time and the composition over a window
# ---------------------------------------------------------------------------


def _cycle_row(day: date, completed: int, cycles: list[int]) -> DayRow:
    return DayRow(
        day=day,
        tasks_completed=completed,
        cycle_time_seconds_of_completed_tasks=sorted(cycles),
    )


def test_window_cycle_time_median_and_p85() -> None:
    # Two completions over the window: 60s and 300s.
    rows = {
        TODAY - timedelta(days=1): _cycle_row(TODAY - timedelta(days=1), 1, [60]),
        TODAY: _cycle_row(TODAY, 1, [300]),
    }
    window = compute_window(rows, window_for(Period.THIS_MONTH, TODAY))
    assert window.cycle_time.completed == 2
    assert window.cycle_time.median_minutes == pytest.approx(3.0)  # median of [60,300] = 180s
    # p85 of [60,300] at rank 0.85 -> 60 + (300-60)*0.85 = 264s -> 4.4 min.
    assert window.cycle_time.p85_minutes == pytest.approx(4.4)
    assert window.cycle_time.level == "fast"


def test_window_cycle_time_level_slow_when_median_exceeds_seven_days() -> None:
    # One completion 5 days after creation, and one 20 days after: the median
    # is 12.5 days > 7 -> "slow". 12.5 days = 18000 minutes.
    rows = {TODAY: _cycle_row(TODAY, 2, [5 * 86400, 20 * 86400])}
    window = compute_window(rows, window_for(Period.THIS_MONTH, TODAY))
    assert window.cycle_time.median_minutes == pytest.approx(12.5 * 1440.0)
    assert window.cycle_time.level == "slow"


def test_window_cycle_time_empty_when_no_completions() -> None:
    rows = _range_rows(TODAY - timedelta(days=29), TODAY)
    window = compute_window(rows, window_for(Period.THIS_MONTH, TODAY))
    assert window.cycle_time.completed == 0
    assert window.cycle_time.median_minutes == 0.0
    assert window.cycle_time.p85_minutes == 0.0


def test_window_composition_ratio_is_work_over_non_work() -> None:
    # 50 work minutes and 50 play minutes over the window: ratio 1.0.
    work = _row(TODAY, minutes=50, cat=TimeLogCategory.WORK)
    mbc = dict(work.minutes_by_category)
    mbc[TimeLogCategory.PLAY] = 50 * 60.0
    rows = _single(DayRow(day=TODAY, minutes_by_category=mbc))
    window = compute_window(rows, window_for(Period.TODAY, TODAY))
    assert window.work_minutes_total == pytest.approx(50.0)
    assert window.non_work_minutes_total == pytest.approx(50.0)
    assert window.work_to_life_ratio == pytest.approx(1.0)


def test_window_before_any_activity_is_empty_not_an_error() -> None:
    # A month with no rows at all: zero readings, not an error.
    window = compute_window({}, window_for(Period.THIS_MONTH, date(2020, 1, 15)))
    assert window.work_minutes == 0.0
    assert len(window.days) == 31
    assert all(day.work_level == "missed" for day in window.days)
    assert window.cycle_time.completed == 0


def test_a_missing_day_reads_as_zero_not_an_error() -> None:
    # No row at all for today: the day is read as an unlogged zero, not a
    # KeyError, and the levels reflect a day with no work.
    sc = compute_scorecard({}, today=TODAY)
    assert sc.day.work_minutes == 0.0
    assert sc.day.work_level == "missed"
    assert sc.rolling.streak == 0
    assert sc.rolling.rolling_7_mean == 0.0


def test_an_unlogged_gap_does_not_break_the_streak_counting() -> None:
    # A work day with no row at all (never logged) reads as zero and stops the
    # streak, the same as a rolled zero row: absence of data is not evidence
    # of a floor-meeting day.
    rows = _range_rows(TODAY - timedelta(days=4), TODAY, minutes=120)
    del rows[TODAY - timedelta(days=1)]  # Thursday: never logged
    sc = compute_scorecard(rows, today=TODAY)
    # Fri at floor (1), then Thursday missing (stops the streak).
    assert sc.rolling.streak == 1
