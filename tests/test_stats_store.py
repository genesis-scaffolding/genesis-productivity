"""Unit tests for :mod:`genesis.stats.store`, the per-day rollup cache.

Tests run against a fake caldav facade (in-memory entries and tasks,
optional collection etags) and a temp data directory. No Radicale, no
FastAPI. The facade's dirty-mark hooks are a separate step (ADR-041).
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from caldav.elements.dav import GetEtag

from genesis.category.enums import TimeLogCategory
from genesis.entities import Task, TaskStatus, TimeLogEntry, TimeLogMode, TimeLogStatus
from genesis.stats.store import (
    DayRow,
    backfill,
    days_for_window,
    fetch_collections,
    hourly_buckets,
    load_row,
    load_rows,
    mark_dirty,
    roll_day,
    save_row,
    snapshot_etag,
)

DAY_KEYS = [
    "day",
    "version",
    "timezone",
    "collection_etag",
    "dirty",
    "session_count",
    "countdown_session_count",
    "countup_session_count",
    "minutes_by_category",
    "on_window_seconds",
    "off_window_seconds",
    "first_work_session_start",
    "last_work_session_end",
    "unlinked_work_minutes",
    "tasks_completed",
    "tasks_created",
    "cycle_time_seconds_of_completed_tasks",
    "open_task_count",
    "open_task_age_days",
]


# ---------------------------------------------------------------------------
# Helpers and fakes
# ---------------------------------------------------------------------------


def _utc(y: int, m: int, d: int, h: int, mi: int = 0, s: int = 0) -> datetime:
    return datetime(y, m, d, h, mi, s, tzinfo=UTC)


def _entry(
    uid: str,
    start: datetime,
    due: datetime,
    *,
    category: TimeLogCategory = TimeLogCategory.OTHER,
    mode: TimeLogMode = TimeLogMode.COUNTDOWN,
    task_id: str | None = None,
) -> TimeLogEntry:
    return TimeLogEntry(
        uid=uid,
        label="session",
        start=start,
        due=due,
        completed_at=due,
        status=TimeLogStatus.COMPLETED,
        mode=mode,
        task_id=task_id,
        category=category,
    )


def _task(
    uid: str,
    status: TaskStatus = TaskStatus.NEEDS_ACTION,
    *,
    created: datetime | None = None,
    completed_at: datetime | None = None,
) -> Task:
    return Task(
        uid=uid,
        title=f"Task {uid}",
        status=status,
        created=created,
        completed_at=completed_at,
    )


class _Calendar:
    """Stand-in for a python-caldav collection that answers getetag."""

    def __init__(self, etag: str) -> None:
        self.url = "http://mock/default/cal/"
        self._etag = etag

    def get_properties(self, props):
        assert len(props) == 1 and isinstance(props[0], GetEtag), f"unexpected PROPFIND: {props!r}"
        return {"{DAV:}getetag": self._etag}


class _FakeFacade:
    """In-memory caldav facade with call counting.

    No ``_get_calendar``, so ``snapshot_etag`` degrades to ``""`` and
    etag drift is off unless a test uses :class:`_EtagFacade`.
    """

    def __init__(self, entries: list[TimeLogEntry] | None = None, tasks: list[Task] | None = None) -> None:
        self.entries = list(entries or [])
        self.tasks = list(tasks or [])
        self.list_time_log_calls = 0
        self.list_tasks_calls = 0

    def list_time_log(self, *args, **kwargs):
        self.list_time_log_calls += 1
        return list(self.entries)

    def list_tasks(self, *args, **kwargs):
        self.list_tasks_calls += 1
        return list(self.tasks)


class _EtagFacade(_FakeFacade):
    """A fake facade whose collections answer ``{DAV:}getetag``."""

    def __init__(
        self,
        entries: list[TimeLogEntry] | None = None,
        tasks: list[Task] | None = None,
        *,
        time_log_etag: str = "tl-1",
        tasks_etag: str = "tk-1",
    ) -> None:
        super().__init__(entries, tasks)
        self._time_log = _Calendar(time_log_etag)
        self._tasks = _Calendar(tasks_etag)

    @property
    def time_log_etag(self) -> str:
        return self._time_log._etag

    @time_log_etag.setter
    def time_log_etag(self, value: str) -> None:
        self._time_log._etag = value

    @property
    def tasks_etag(self) -> str:
        return self._tasks._etag

    @tasks_etag.setter
    def tasks_etag(self, value: str) -> None:
        self._tasks._etag = value

    def _get_calendar(self, name: str):
        if name == "time_log":
            return self._time_log
        if name == "tasks":
            return self._tasks
        raise LookupError(f"no such collection: {name}")


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path


# ---------------------------------------------------------------------------
# Serde
# ---------------------------------------------------------------------------


def _full_row(day: date = date(2026, 9, 7)) -> DayRow:
    return DayRow(
        day=day,
        version=1,
        timezone="UTC",
        collection_etag="time-log:aa;tasks:bb",
        dirty=False,
        session_count=2,
        countdown_session_count=1,
        countup_session_count=1,
        minutes_by_category={**dict.fromkeys(TimeLogCategory, 0.0), TimeLogCategory.WORK: 1800.0},
        on_window_seconds=1200.0,
        off_window_seconds=600.0,
        first_work_session_start="09:15",
        last_work_session_end="16:42",
        unlinked_work_minutes=300.0,
        tasks_completed=3,
        tasks_created=1,
        cycle_time_seconds_of_completed_tasks=[5400, 90000],
        open_task_count=2,
        open_task_age_days=[0, 3],
    )


def test_save_row_then_load_row_round_trips(data_dir: Path) -> None:
    row = _full_row()
    save_row(data_dir, row)
    assert load_row(data_dir, row.day) == row


def test_load_row_missing_file_is_none(data_dir: Path) -> None:
    assert load_row(data_dir, date(2026, 9, 7)) is None


def test_saved_file_is_flat_human_readable_json(data_dir: Path) -> None:
    save_row(data_dir, _full_row())
    path = data_dir / "stats" / "days" / "2026-09-07.json"
    assert path.exists()
    text = path.read_text(encoding="utf-8")
    assert text.endswith("\n")
    data = json.loads(text)
    assert list(data.keys()) == DAY_KEYS
    assert data["day"] == "2026-09-07"
    # All ten categories are present in the category map, zeros included.
    assert set(data["minutes_by_category"].keys()) == {c.value for c in TimeLogCategory}
    assert data["minutes_by_category"]["work"] == 1800.0
    assert data["minutes_by_category"]["play"] == 0.0


def test_load_rows_covers_half_open_range_and_skips_missing(data_dir: Path) -> None:
    save_row(data_dir, _full_row(date(2026, 9, 7)))
    save_row(data_dir, _full_row(date(2026, 9, 9)))
    rows = load_rows(data_dir, date(2026, 9, 7), date(2026, 9, 10))
    assert set(rows) == {date(2026, 9, 7), date(2026, 9, 9)}
    # 2026-09-10 is outside the half-open range.
    save_row(data_dir, _full_row(date(2026, 9, 10)))
    assert date(2026, 9, 10) not in load_rows(data_dir, date(2026, 9, 7), date(2026, 9, 10))


# ---------------------------------------------------------------------------
# Roll attribution
# ---------------------------------------------------------------------------


def test_roll_splits_a_midnight_straddling_session_across_two_day_files(data_dir: Path) -> None:
    # 15:30 to 03:00 next day: 8.5h on day one, 3h on day two.
    entries = [
        _entry(
            "l1",
            _utc(2026, 9, 7, 15, 30),
            _utc(2026, 9, 8, 3, 0),
            category=TimeLogCategory.WORK,
            task_id="t1",
        )
    ]
    facade = _FakeFacade(entries)
    d7 = roll_day(data_dir, facade, date(2026, 9, 7))
    d8 = roll_day(data_dir, facade, date(2026, 9, 8))
    assert d7.minutes_by_category[TimeLogCategory.WORK] == 30600.0  # 15:30-24:00
    assert d8.minutes_by_category[TimeLogCategory.WORK] == 10800.0  # 00:00-03:00
    # Session counts follow the start day.
    assert d7.session_count == 1
    assert d8.session_count == 0
    # Work window: on+off equals the day's work total, on both days.
    assert d7.on_window_seconds + d7.off_window_seconds == d7.minutes_by_category[TimeLogCategory.WORK]
    assert d8.on_window_seconds + d8.off_window_seconds == d8.minutes_by_category[TimeLogCategory.WORK]
    assert d7.on_window_seconds == 1800.0  # 15:30-16:00
    assert d7.off_window_seconds == 28800.0  # 08:00-15:30 and 16:00-24:00
    assert d8.on_window_seconds == 0.0  # 00:00-03:00 is off-window
    assert d8.off_window_seconds == 10800.0
    # Work boundaries: the start lands on the start day, the end on the end day.
    assert d7.first_work_session_start == "15:30"
    assert d7.last_work_session_end is None
    assert d8.first_work_session_start is None
    assert d8.last_work_session_end == "03:00"
    # The roll saves a clean row with the fresh etag ("" here: the fake
    # facade has no collections).
    assert d7.dirty is False
    assert d7.collection_etag == ""


def test_roll_sleep_session_lands_whole_on_the_end_day(data_dir: Path) -> None:
    # Sleep 23:00 to 07:00: all eight hours and the count on the end day.
    entries = [_entry("s1", _utc(2026, 9, 7, 23, 0), _utc(2026, 9, 8, 7, 0), category=TimeLogCategory.SLEEP)]
    facade = _FakeFacade(entries)
    d7 = roll_day(data_dir, facade, date(2026, 9, 7))
    d8 = roll_day(data_dir, facade, date(2026, 9, 8))
    assert d7.minutes_by_category[TimeLogCategory.SLEEP] == 0.0
    assert d8.minutes_by_category[TimeLogCategory.SLEEP] == 28800.0
    assert d7.session_count == 0
    assert d8.session_count == 1


def test_roll_session_counts_follow_the_start_day_by_mode(data_dir: Path) -> None:
    entries = [
        _entry(
            "c1",
            _utc(2026, 9, 7, 10, 0),
            _utc(2026, 9, 7, 10, 30),
            mode=TimeLogMode.COUNTDOWN,
            category=TimeLogCategory.WORK,
        ),
        _entry(
            "u1",
            _utc(2026, 9, 7, 11, 0),
            _utc(2026, 9, 7, 11, 30),
            mode=TimeLogMode.COUNTUP,
            category=TimeLogCategory.WORK,
        ),
        # Straddles midnight; its count still belongs to the start day.
        _entry(
            "c2",
            _utc(2026, 9, 7, 12, 0),
            _utc(2026, 9, 8, 12, 30),
            mode=TimeLogMode.COUNTDOWN,
            category=TimeLogCategory.LEARNING,
        ),
    ]
    facade = _FakeFacade(entries)
    d7 = roll_day(data_dir, facade, date(2026, 9, 7))
    d8 = roll_day(data_dir, facade, date(2026, 9, 8))
    assert d7.session_count == 3
    assert d7.countdown_session_count == 2
    assert d7.countup_session_count == 1
    assert d8.session_count == 0
    assert d8.countdown_session_count == 0
    assert d8.countup_session_count == 0


def test_roll_work_window_split_on_window_off_window(data_dir: Path) -> None:
    entries = [
        # Fully inside 08:00-16:00: one hour on-window.
        _entry("in", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 11, 0), category=TimeLogCategory.WORK),
        # Fully outside: thirty minutes off-window.
        _entry("out", _utc(2026, 9, 7, 20, 0), _utc(2026, 9, 7, 20, 30), category=TimeLogCategory.WORK),
        # Crossing the boundary: 30 minutes each side.
        _entry("mixed", _utc(2026, 9, 7, 15, 30), _utc(2026, 9, 7, 16, 30), category=TimeLogCategory.WORK),
    ]
    d = roll_day(data_dir, _FakeFacade(entries), date(2026, 9, 7))
    assert d.on_window_seconds == 3600.0 + 1800.0
    assert d.off_window_seconds == 1800.0 + 1800.0
    assert d.on_window_seconds + d.off_window_seconds == d.minutes_by_category[TimeLogCategory.WORK]


def test_roll_non_work_session_off_window_does_not_move_off_window(data_dir: Path) -> None:
    entries = [_entry("p1", _utc(2026, 9, 7, 22, 0), _utc(2026, 9, 7, 23, 0), category=TimeLogCategory.PERSONAL)]
    d = roll_day(data_dir, _FakeFacade(entries), date(2026, 9, 7))
    assert d.minutes_by_category[TimeLogCategory.PERSONAL] == 3600.0
    assert d.on_window_seconds == 0.0
    assert d.off_window_seconds == 0.0


def test_roll_unlinked_work_minutes_counts_only_work_without_task_id(data_dir: Path) -> None:
    entries = [
        _entry("linked", _utc(2026, 9, 7, 9, 0), _utc(2026, 9, 7, 10, 0), category=TimeLogCategory.WORK, task_id="t1"),
        _entry("unlinked", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 11, 0), category=TimeLogCategory.WORK),
        _entry(
            "unlinked-personal",
            _utc(2026, 9, 7, 11, 0),
            _utc(2026, 9, 7, 12, 0),
            category=TimeLogCategory.PERSONAL,
        ),
    ]
    d = roll_day(data_dir, _FakeFacade(entries), date(2026, 9, 7))
    assert d.unlinked_work_minutes == 3600.0
    assert d.minutes_by_category[TimeLogCategory.WORK] == 7200.0


def test_roll_work_boundaries_are_earliest_start_and_latest_end(data_dir: Path) -> None:
    entries = [
        _entry("w1", _utc(2026, 9, 7, 9, 30), _utc(2026, 9, 7, 10, 0), category=TimeLogCategory.WORK),
        _entry("w2", _utc(2026, 9, 7, 8, 0), _utc(2026, 9, 7, 12, 0), category=TimeLogCategory.WORK),
        _entry("w3", _utc(2026, 9, 7, 13, 0), _utc(2026, 9, 7, 15, 45), category=TimeLogCategory.WORK),
    ]
    d = roll_day(data_dir, _FakeFacade(entries), date(2026, 9, 7))
    assert d.first_work_session_start == "08:00"
    assert d.last_work_session_end == "15:45"


def test_roll_day_with_no_work_has_none_boundaries(data_dir: Path) -> None:
    entries = [_entry("p1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30), category=TimeLogCategory.PERSONAL)]
    d = roll_day(data_dir, _FakeFacade(entries), date(2026, 9, 7))
    assert d.first_work_session_start is None
    assert d.last_work_session_end is None


# ---------------------------------------------------------------------------
# Task fields
# ---------------------------------------------------------------------------


def test_roll_task_fields_completed_created_and_open_stock(data_dir: Path) -> None:
    tasks = [
        # Completed on the day: 9/5 09:00 -> 9/7 15:00 cycle time.
        _task("t1", TaskStatus.COMPLETED, created=_utc(2026, 9, 5, 9, 0), completed_at=_utc(2026, 9, 7, 15, 0)),
        # Open, created on the day: age 0.
        _task("t2", TaskStatus.NEEDS_ACTION, created=_utc(2026, 9, 7, 8, 0)),
        # Open, created 3 days earlier: age 3.
        _task("t3", TaskStatus.NEEDS_ACTION, created=_utc(2026, 9, 4, 12, 0)),
        # Canceled: counted in tasks_created (created on the day) but not
        # in the open stock.
        _task("t4", TaskStatus.CANCELED, created=_utc(2026, 9, 7, 9, 0)),
        # Completed on a different day: not counted here.
        _task("t5", TaskStatus.COMPLETED, created=_utc(2026, 9, 6, 9, 0), completed_at=_utc(2026, 9, 6, 10, 0)),
    ]
    d = roll_day(data_dir, _FakeFacade([], tasks), date(2026, 9, 7))
    assert d.tasks_completed == 1
    assert d.tasks_created == 2
    assert d.cycle_time_seconds_of_completed_tasks == [2 * 86400 + 6 * 3600]
    assert d.open_task_count == 2
    assert d.open_task_age_days == [0, 3]


def test_roll_open_stock_excludes_tasks_created_after_the_day(data_dir: Path) -> None:
    # The stock is "as of end of day": a task created the next morning
    # did not exist when the day closed and is not in the stock (the
    # current-list approximation, documented in the module docstring).
    tasks = [
        _task("old", TaskStatus.NEEDS_ACTION, created=_utc(2026, 9, 5, 9, 0)),
        _task("later", TaskStatus.NEEDS_ACTION, created=_utc(2026, 9, 8, 9, 0)),
    ]
    d = roll_day(data_dir, _FakeFacade([], tasks), date(2026, 9, 7))
    assert d.open_task_count == 1
    assert d.open_task_age_days == [2]


def test_roll_cycle_times_sorted_and_one_per_completed_task(data_dir: Path) -> None:
    tasks = [
        _task("a", TaskStatus.COMPLETED, created=_utc(2026, 9, 7, 1, 0), completed_at=_utc(2026, 9, 7, 12, 0)),
        _task("b", TaskStatus.COMPLETED, created=_utc(2026, 9, 7, 2, 0), completed_at=_utc(2026, 9, 7, 5, 0)),
    ]
    d = roll_day(data_dir, _FakeFacade([], tasks), date(2026, 9, 7))
    assert d.tasks_completed == 2
    assert d.cycle_time_seconds_of_completed_tasks == [3 * 3600, 11 * 3600]


# ---------------------------------------------------------------------------
# Etag snapshot
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# The hourly buckets
# ---------------------------------------------------------------------------


def _hourly_entry(uid: str, start: datetime, due: datetime, *, category: TimeLogCategory) -> TimeLogEntry:
    return _entry(uid, start, due, category=category)


def test_hourly_buckets_split_at_hour_boundaries() -> None:
    # 09:30-11:15: 30 minutes in hour 9, 60 in hour 10, 15 in hour 11.
    entry = _hourly_entry(
        "l-1",
        _utc(2026, 9, 7, 9, 30),
        _utc(2026, 9, 7, 11, 15),
        category=TimeLogCategory.WORK,
    )
    buckets = hourly_buckets([entry], date(2026, 9, 7))
    assert len(buckets) == 24
    by_hour = dict(buckets)
    assert by_hour[9][TimeLogCategory.WORK] == pytest.approx(30.0)
    assert by_hour[10][TimeLogCategory.WORK] == pytest.approx(60.0)
    assert by_hour[11][TimeLogCategory.WORK] == pytest.approx(15.0)
    assert by_hour[8][TimeLogCategory.WORK] == 0.0
    assert by_hour[12][TimeLogCategory.WORK] == 0.0


def test_hourly_buckets_keep_other_days_out() -> None:
    # A session straddling midnight contributes only its same-day hours
    # to this day's buckets.
    entry = _hourly_entry(
        "l-1",
        _utc(2026, 9, 7, 23, 0),
        _utc(2026, 9, 8, 1, 0),
        category=TimeLogCategory.WORK,
    )
    by_hour = dict(hourly_buckets([entry], date(2026, 9, 7)))
    assert by_hour[23][TimeLogCategory.WORK] == pytest.approx(60.0)
    assert sum(minutes[TimeLogCategory.WORK] for minutes in by_hour.values()) == pytest.approx(60.0)
    by_hour_next = dict(hourly_buckets([entry], date(2026, 9, 8)))
    assert by_hour_next[0][TimeLogCategory.WORK] == pytest.approx(60.0)


def test_hourly_buckets_put_sleep_whole_on_its_end_hour() -> None:
    # A sleep session from 22:00 to 06:30 lands whole on hour 6 of the
    # end day, and on no hour of the start day.
    entry = _hourly_entry(
        "l-sleep",
        _utc(2026, 9, 7, 22, 0),
        _utc(2026, 9, 8, 6, 30),
        category=TimeLogCategory.SLEEP,
    )
    by_hour = dict(hourly_buckets([entry], date(2026, 9, 8)))
    assert by_hour[6][TimeLogCategory.SLEEP] == pytest.approx(510.0)
    assert sum(minutes[TimeLogCategory.SLEEP] for minutes in by_hour.values()) == pytest.approx(510.0)
    start_day = dict(hourly_buckets([entry], date(2026, 9, 7)))
    assert all(minutes[TimeLogCategory.SLEEP] == 0.0 for minutes in start_day.values())


def test_hourly_buckets_skip_incomplete_and_zero_duration_entries() -> None:
    entry = _hourly_entry(
        "l-1",
        _utc(2026, 9, 7, 10, 0),
        _utc(2026, 9, 7, 10, 0),
        category=TimeLogCategory.WORK,
    )
    by_hour = dict(hourly_buckets([entry], date(2026, 9, 7)))
    assert all(minutes[TimeLogCategory.WORK] == 0.0 for minutes in by_hour.values())


def test_snapshot_etag_format_and_empty_fallback() -> None:
    facade = _EtagFacade(time_log_etag="aa", tasks_etag="bb")
    assert snapshot_etag(facade) == "time-log:aa;tasks:bb"
    # No _get_calendar: unavailable, so the snapshot is "".
    assert snapshot_etag(_FakeFacade()) == ""


def test_roll_stores_the_fresh_collection_etag(data_dir: Path) -> None:
    facade = _EtagFacade(time_log_etag="tl-1", tasks_etag="tk-1")
    row = roll_day(data_dir, facade, date(2026, 9, 7))
    assert row.collection_etag == "time-log:tl-1;tasks:tk-1"
    stored = load_row(data_dir, date(2026, 9, 7))
    assert stored is not None
    assert stored.collection_etag == "time-log:tl-1;tasks:tk-1"


# ---------------------------------------------------------------------------
# Dirty marking
# ---------------------------------------------------------------------------


def test_mark_dirty_preserves_data_and_marks_an_existing_row(data_dir: Path) -> None:
    entries = [_entry("l1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30), category=TimeLogCategory.WORK)]
    facade = _EtagFacade(entries)
    roll_day(data_dir, facade, date(2026, 9, 7))
    days = mark_dirty(data_dir, _utc(2026, 9, 7, 23, 30), _utc(2026, 9, 8, 1, 0), None)
    assert days == [date(2026, 9, 7), date(2026, 9, 8)]
    d7 = load_row(data_dir, date(2026, 9, 7))
    assert d7 is not None and d7.dirty is True
    # The existing row's data and etag are preserved.
    assert d7.session_count == 1
    assert d7.collection_etag == "time-log:tl-1;tasks:tk-1"
    # The day with no row got a zero row with dirty=True.
    d8 = load_row(data_dir, date(2026, 9, 8))
    assert d8 is not None
    assert d8.dirty is True
    assert d8.session_count == 0
    assert d8.collection_etag == ""
    assert set(d8.minutes_by_category) == set(TimeLogCategory)
    assert all(v == 0.0 for v in d8.minutes_by_category.values())


def test_mark_dirty_with_no_moments_touches_nothing(data_dir: Path) -> None:
    assert mark_dirty(data_dir) == []
    assert mark_dirty(data_dir, None, None) == []
    assert (data_dir / "stats").exists() is False


# ---------------------------------------------------------------------------
# days_for_window
# ---------------------------------------------------------------------------


def test_days_for_window_rolls_missing_dirty_and_current_days(data_dir: Path) -> None:
    entries = [_entry("l1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30), category=TimeLogCategory.WORK)]
    facade = _EtagFacade(entries)
    now = _utc(2026, 9, 9, 12, 0)

    rows = days_for_window(data_dir, facade, date(2026, 9, 7), date(2026, 9, 10), now=now)
    assert set(rows) == {date(2026, 9, 7), date(2026, 9, 8), date(2026, 9, 9)}
    # No file existed: all three days were rolled from a single fetch.
    assert facade.list_time_log_calls == 1
    assert rows[date(2026, 9, 7)].session_count == 1
    assert rows[date(2026, 9, 8)].session_count == 0  # rolled zero row

    # Data changes behind a stable etag: a clean past day is served from
    # cache and caldav is not called for it; only the current day rolls.
    facade.entries.append(
        _entry("l2", _utc(2026, 9, 7, 11, 0), _utc(2026, 9, 7, 11, 30), category=TimeLogCategory.WORK)
    )
    calls = facade.list_time_log_calls
    rows = days_for_window(data_dir, facade, date(2026, 9, 7), date(2026, 9, 10), now=now)
    assert facade.list_time_log_calls - calls == 1
    assert rows[date(2026, 9, 7)].session_count == 1  # cached, stale by design
    assert rows[date(2026, 9, 8)].session_count == 0  # cached

    # A dirty day is re-rolled and sees the new data.
    mark_dirty(data_dir, _utc(2026, 9, 7, 10, 0))
    calls = facade.list_time_log_calls
    rows = days_for_window(data_dir, facade, date(2026, 9, 7), date(2026, 9, 10), now=now)
    # 9/7 (dirty) and 9/9 (current) re-roll from a single shared fetch.
    assert facade.list_time_log_calls - calls == 1
    assert rows[date(2026, 9, 7)].session_count == 2
    stored = load_row(data_dir, date(2026, 9, 7))
    assert stored is not None
    assert stored.dirty is False


def test_days_for_window_rerolls_a_clean_day_when_the_etag_drifts(data_dir: Path) -> None:
    entries = [_entry("l1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30), category=TimeLogCategory.WORK)]
    facade = _EtagFacade(entries)
    now = _utc(2026, 9, 9, 12, 0)
    window = (date(2026, 9, 7), date(2026, 9, 9))

    rows = days_for_window(data_dir, facade, *window, now=now)
    assert rows[date(2026, 9, 7)].session_count == 1
    assert rows[date(2026, 9, 8)].session_count == 0

    # Out-of-band edit: the task collection's etag changes. Both clean
    # past days drift and are re-rolled; the new session is visible.
    facade.entries.append(
        _entry("l2", _utc(2026, 9, 8, 9, 0), _utc(2026, 9, 8, 9, 30), category=TimeLogCategory.LEARNING)
    )
    facade.tasks_etag = "tk-2"
    rows = days_for_window(data_dir, facade, *window, now=now)
    assert rows[date(2026, 9, 7)].session_count == 1
    assert rows[date(2026, 9, 8)].session_count == 1
    stored = load_row(data_dir, date(2026, 9, 8))
    assert stored is not None
    assert stored.collection_etag == "time-log:tl-1;tasks:tk-2"

    # Stable again: the clean days are served from cache, no fetch.
    calls = facade.list_time_log_calls
    rows = days_for_window(data_dir, facade, *window, now=now)
    assert facade.list_time_log_calls - calls == 0
    assert rows[date(2026, 9, 8)].session_count == 1


def test_days_for_window_current_day_rolls_even_when_clean(data_dir: Path) -> None:
    entries = [_entry("l1", _utc(2026, 9, 9, 8, 0), _utc(2026, 9, 9, 8, 30), category=TimeLogCategory.WORK)]
    facade = _EtagFacade(entries)
    now = _utc(2026, 9, 9, 12, 0)
    window = (date(2026, 9, 9), date(2026, 9, 10))

    rows = days_for_window(data_dir, facade, *window, now=now)
    assert rows[date(2026, 9, 9)].session_count == 1
    stored = load_row(data_dir, date(2026, 9, 9))
    assert stored is not None
    assert stored.dirty is False

    # A session is logged; the current day must show it on the next read.
    facade.entries.append(_entry("l2", _utc(2026, 9, 9, 9, 0), _utc(2026, 9, 9, 9, 30), category=TimeLogCategory.WORK))
    rows = days_for_window(data_dir, facade, *window, now=now)
    assert rows[date(2026, 9, 9)].session_count == 2


# ---------------------------------------------------------------------------
# Backfill
# ---------------------------------------------------------------------------


def test_backfill_rolls_each_activity_day_and_leaves_gaps(data_dir: Path) -> None:
    entries = [
        _entry("l1", _utc(2026, 9, 1, 10, 0), _utc(2026, 9, 1, 10, 30), category=TimeLogCategory.WORK),
        _entry("l2", _utc(2026, 9, 4, 9, 0), _utc(2026, 9, 4, 9, 30), category=TimeLogCategory.LEARNING),
        # Sleep 23:00 to 07:00: start day 9/6 and end day 9/7 both count.
        _entry("s1", _utc(2026, 9, 6, 23, 0), _utc(2026, 9, 7, 7, 0), category=TimeLogCategory.SLEEP),
    ]
    tasks = [
        _task("t1", TaskStatus.COMPLETED, created=_utc(2026, 9, 9, 8, 0), completed_at=_utc(2026, 9, 9, 9, 0)),
    ]
    facade = _FakeFacade(entries, tasks)
    rolled = backfill(data_dir, facade)
    assert rolled == [date(2026, 9, 1), date(2026, 9, 4), date(2026, 9, 6), date(2026, 9, 7), date(2026, 9, 9)]
    rows = load_rows(data_dir, date(2026, 9, 1), date(2026, 9, 10))
    assert set(rows) == set(rolled)
    # Gap days have no file: "not tracked" stays distinct from "rolled, zero".
    assert load_row(data_dir, date(2026, 9, 2)) is None
    assert load_row(data_dir, date(2026, 9, 5)) is None
    # Rolled rows are clean and carry their data.
    assert rows[date(2026, 9, 1)].dirty is False
    assert rows[date(2026, 9, 1)].session_count == 1
    assert rows[date(2026, 9, 7)].minutes_by_category[TimeLogCategory.SLEEP] == 28800.0
    assert rows[date(2026, 9, 9)].tasks_completed == 1


def test_backfill_with_no_activity_does_nothing(data_dir: Path) -> None:
    assert backfill(data_dir, _FakeFacade()) == []
    assert load_rows(data_dir, date(2026, 9, 1), date(2026, 9, 8)) == {}


def test_backfill_respects_up_to(data_dir: Path) -> None:
    entries = [
        _entry("l1", _utc(2026, 9, 1, 10, 0), _utc(2026, 9, 1, 10, 30), category=TimeLogCategory.WORK),
        _entry("l2", _utc(2026, 9, 5, 10, 0), _utc(2026, 9, 5, 10, 30), category=TimeLogCategory.WORK),
    ]
    rolled = backfill(data_dir, _FakeFacade(entries), up_to=date(2026, 9, 3))
    assert rolled == [date(2026, 9, 1)]


# ---------------------------------------------------------------------------
# Collection fetch cache
# ---------------------------------------------------------------------------


def test_fetch_collections_caches_while_the_etag_is_stable() -> None:
    entries = [_entry("l1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30))]
    facade = _EtagFacade(entries)
    first = fetch_collections(facade)
    second = fetch_collections(facade)
    assert facade.list_time_log_calls == 1
    assert facade.list_tasks_calls == 1
    assert first == second


def test_fetch_collections_refetches_when_the_etag_changes() -> None:
    entries = [_entry("l1", _utc(2026, 9, 7, 10, 0), _utc(2026, 9, 7, 10, 30))]
    facade = _EtagFacade(entries)
    fetch_collections(facade)
    facade.entries.append(_entry("l2", _utc(2026, 9, 7, 11, 0), _utc(2026, 9, 7, 11, 30)))
    facade.time_log_etag = "tl-2"
    fetched, _ = fetch_collections(facade)
    assert facade.list_time_log_calls == 2
    assert {e.uid for e in fetched} == {"l1", "l2"}


def test_fetch_collections_without_etags_always_fetches() -> None:
    # No ``_get_calendar``: snapshot_etag degrades to "", so the cache
    # is bypassed and every call fetches.
    facade = _FakeFacade()
    fetch_collections(facade)
    fetch_collections(facade)
    assert facade.list_time_log_calls == 2
    assert facade.list_tasks_calls == 2
