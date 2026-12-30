"""Per-user, per-day rollup cache for the life-system scorecard.

One JSON file per local day, under ``<data_dir>/stats/days/``. A day
row is the per-day slice of the statistics rollup plus the open-task
stock at end of day. The read path (:func:`days_for_window`) serves
rows from the files and re-rolls the days that are dirty or whose
collection etag has drifted; the current day is always rolled fresh.

Attribution rules
-----------------
The roll reproduces the attribution and duration rules of
:func:`genesis.stats.facade.compute_rollup`:

- The recorded duration of a completed session is ``due - start`` in
  seconds (``0`` when either side is missing, per ADR-014). Only
  COMPLETED entries count.
- Session counts (``session_count``, ``countdown_session_count``,
  ``countup_session_count``) are attributed to the **start day**.
- Non-sleep minutes are **split by day**: for each local day the
  session overlaps, the seconds of that overlap go to the day's
  ``minutes_by_category``. A 15:30-17:00 session contributes 30
  minutes to day D and 60 to D+1.
- Sleep is the exception: the whole session is attributed to the
  **end day** (the day of ``due``), and its count is attributed to the
  end day too. Its minutes go to ``minutes_by_category["sleep"]`` on
  the end day only.
- ``on_window_seconds`` / ``off_window_seconds`` are computed over
  **work sessions only**, per day fragment, against the 08:00-16:00
  local race window. They sum to the day's ``minutes_by_category["work"]``.
- All day attribution is on the **local** day (``genesis.tz.to_local``);
  entity datetimes are UTC.

Open-stock approximation
------------------------
The open-task stock (``open_task_count``, ``open_task_age_days``) is a
per-day snapshot: the tasks that are not COMPLETED and not CANCELED,
as of end of day, with age in whole days. It is the one field that is
not a pure sum over the day's own events. Because it is a whole-list
snapshot, rolling an old day recomputes that field against the
*current* task list, which is the best available approximation and is
documented as such.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
import zoneinfo
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Protocol

from caldav.elements.dav import GetEtag

from ..category.enums import TimeLogCategory
from ..entities import Task, TaskStatus, TimeLogEntry, TimeLogMode
from ..tz import to_local

#: The race window for ``on_window_seconds`` / ``off_window_seconds``:
#: 08:00-16:00 local.
WINDOW_START = time(8, 0)
WINDOW_END = time(16, 0)


class CaldavSource(Protocol):
    """The caldav surface the store reads from.

    The roll fetches with two calls only: the completed time log and
    the full task list. Both ``CalDAVFacade`` and the test mock
    satisfy this.
    """

    def list_time_log(self) -> list[TimeLogEntry]: ...

    def list_tasks(self) -> list[Task]: ...


# ---------------------------------------------------------------------------
# The day row
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class DayRow:
    """One local day of the scorecard.

    Durations are seconds; times-of-day are ``HH:MM`` strings or
    ``None``; ``minutes_by_category`` always carries all ten
    categories (zero included).
    """

    day: date
    version: int = 1
    timezone: str = ""
    collection_etag: str = ""
    dirty: bool = False
    session_count: int = 0
    countdown_session_count: int = 0
    countup_session_count: int = 0
    minutes_by_category: dict[TimeLogCategory, float] = field(
        default_factory=lambda: dict.fromkeys(TimeLogCategory, 0.0)
    )
    on_window_seconds: float = 0.0
    off_window_seconds: float = 0.0
    first_work_session_start: str | None = None
    last_work_session_end: str | None = None
    unlinked_work_minutes: float = 0.0
    tasks_completed: int = 0
    tasks_created: int = 0
    cycle_time_seconds_of_completed_tasks: list[int] = field(default_factory=list)
    open_task_count: int = 0
    open_task_age_days: list[int] = field(default_factory=list)


def _empty_categories() -> dict[TimeLogCategory, float]:
    return dict.fromkeys(TimeLogCategory, 0.0)


def _zero_row(day: date, *, timezone: str = "") -> DayRow:
    return DayRow(
        day=day,
        version=1,
        timezone=timezone,
        collection_etag="",
        dirty=True,
    )


# ---------------------------------------------------------------------------
# Serde
# ---------------------------------------------------------------------------


def _row_path(data_dir: Path, day: date) -> Path:
    return data_dir / "stats" / "days" / f"{day.isoformat()}.json"


def _row_to_dict(row: DayRow) -> dict:
    return {
        "day": row.day.isoformat(),
        "version": row.version,
        "timezone": row.timezone,
        "collection_etag": row.collection_etag,
        "dirty": row.dirty,
        "session_count": row.session_count,
        "countdown_session_count": row.countdown_session_count,
        "countup_session_count": row.countup_session_count,
        "minutes_by_category": {cat.value: row.minutes_by_category.get(cat, 0.0) for cat in TimeLogCategory},
        "on_window_seconds": row.on_window_seconds,
        "off_window_seconds": row.off_window_seconds,
        "first_work_session_start": row.first_work_session_start,
        "last_work_session_end": row.last_work_session_end,
        "unlinked_work_minutes": row.unlinked_work_minutes,
        "tasks_completed": row.tasks_completed,
        "tasks_created": row.tasks_created,
        "cycle_time_seconds_of_completed_tasks": list(row.cycle_time_seconds_of_completed_tasks),
        "open_task_count": row.open_task_count,
        "open_task_age_days": list(row.open_task_age_days),
    }


def _dict_to_row(d: dict) -> DayRow:
    categories = d.get("minutes_by_category", {})
    return DayRow(
        day=date.fromisoformat(d["day"]),
        version=d.get("version", 1),
        timezone=d.get("timezone", ""),
        collection_etag=d.get("collection_etag", ""),
        dirty=d.get("dirty", False),
        session_count=d.get("session_count", 0),
        countdown_session_count=d.get("countdown_session_count", 0),
        countup_session_count=d.get("countup_session_count", 0),
        minutes_by_category={TimeLogCategory(k): v for k, v in categories.items()},
        on_window_seconds=d.get("on_window_seconds", 0.0),
        off_window_seconds=d.get("off_window_seconds", 0.0),
        first_work_session_start=d.get("first_work_session_start"),
        last_work_session_end=d.get("last_work_session_end"),
        unlinked_work_minutes=d.get("unlinked_work_minutes", 0.0),
        tasks_completed=d.get("tasks_completed", 0),
        tasks_created=d.get("tasks_created", 0),
        cycle_time_seconds_of_completed_tasks=list(d.get("cycle_time_seconds_of_completed_tasks", [])),
        open_task_count=d.get("open_task_count", 0),
        open_task_age_days=list(d.get("open_task_age_days", [])),
    )


def load_row(data_dir: Path, day: date) -> DayRow | None:
    """Return the row stored for ``day``, or ``None`` if there is no file.

    A missing file is the "not rolled" signal; it is distinct from a
    rolled zero row.
    """
    path = _row_path(data_dir, day)
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8") as f:
        return _dict_to_row(json.load(f))


def save_row(data_dir: Path, row: DayRow) -> None:
    """Write ``row`` to its day file, atomically.

    The row is written to a temp file in the same directory and then
    moved into place with ``os.replace``, so a crash never leaves a
    half-written row. Parent directories are created on demand.
    """
    path = _row_path(data_dir, row.day)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(_row_to_dict(row), indent=2, ensure_ascii=False) + "\n"
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".row-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def load_rows(data_dir: Path, start: date, end: date) -> dict[date, DayRow]:
    """Load the rows of the half-open range ``[start, end)`` by filename.

    A missing file is simply absent from the result.
    """
    rows: dict[date, DayRow] = {}
    cursor = start
    while cursor < end:
        row = load_row(data_dir, cursor)
        if row is not None:
            rows[cursor] = row
        cursor += timedelta(days=1)
    return rows


# ---------------------------------------------------------------------------
# Etag snapshot
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Collection fetch cache
# ---------------------------------------------------------------------------
#
# The completed time log and the full task list are fetched on every
# statistics request. The day-row cache above is already keyed on the
# collection etags, so a cache of the two lists keyed the same way
# serves the same freshness guarantee: a hit is only valid while
# ``snapshot_etag`` is unchanged. The etags come from a depth-0
# PROPFIND, which is orders of magnitude cheaper than a full REPORT
# plus parse of every file. The cache is process-local and keyed by
# the caldav facade object; the API caches one facade per subject
# (``genesis.api.facades``), so one entry per subject is the steady
# state. When the etags are unavailable (``snapshot_etag`` returns
# ``""``), the cache is bypassed entirely: the fetch always happens.

_collection_cache: dict[object, tuple[str, list[TimeLogEntry], list[Task]]] = {}
_collection_cache_lock = threading.Lock()


def fetch_collections(caldav: CaldavSource) -> tuple[list[TimeLogEntry], list[Task]]:
    """Return ``(completed time log, full task list)`` for ``caldav``.

    The result is cached per caldav object while ``snapshot_etag``
    is unchanged, so repeated reads against unchanged collections
    pay two PROPFINDs instead of two REPORTs plus a full parse.
    A caller that mutates a collection through the same facade sees
    the new data: the write changes the collection etag, which
    invalidates the entry on the next call. The returned lists are
    the cached objects; callers must not mutate them.
    """
    current = snapshot_etag(caldav)
    if current:
        with _collection_cache_lock:
            hit = _collection_cache.get(caldav)
            if hit is not None and hit[0] == current:
                return hit[1], hit[2]
    entries = caldav.list_time_log()
    tasks = caldav.list_tasks()
    if current:
        with _collection_cache_lock:
            _collection_cache[caldav] = (current, entries, tasks)
    return entries, tasks


def _collection_etag(caldav: object, name: str) -> str | None:
    """Return the ``{DAV:}getetag`` of the named collection, or ``None``.

    The etag comes from a depth-0 PROPFIND on the collection. Radicale
    answers it with a digest of the collection's content, so any
    out-of-band write (an external CalDAV client, a hand-edited file)
    changes the value.

    The etag lookup degrades to ``None`` on any failure (a mock facade
    without calendars, an unreachable server), which disables drift
    detection for that roll; the dirty flag still works.
    """
    get_calendar = getattr(caldav, "_get_calendar", None)
    if get_calendar is None:
        return None
    try:
        calendar = get_calendar(name)
        props = calendar.get_properties([GetEtag()])
    except Exception:
        return None
    if not isinstance(props, dict):
        return None
    etag = props.get("{DAV:}getetag")
    return str(etag) if etag is not None else None


def snapshot_etag(caldav: object) -> str:
    """Return a stable snapshot of the collections a day row depends on.

    The format is ``"time-log:<etag>;tasks:<etag>"``. Returns ``""``
    when either collection's etag is unavailable. The roll stores the
    snapshot on the row; :func:`days_for_window` compares it against a
    fresh snapshot to detect out-of-band edits.
    """
    time_log_etag = _collection_etag(caldav, "time_log")
    tasks_etag = _collection_etag(caldav, "tasks")
    if time_log_etag is None or tasks_etag is None:
        return ""
    return f"time-log:{time_log_etag};tasks:{tasks_etag}"


# ---------------------------------------------------------------------------
# The roll
# ---------------------------------------------------------------------------


def _duration_seconds(entry: TimeLogEntry) -> float:
    """Recorded duration of a completed session in seconds (ADR-014)."""
    if entry.due is None or entry.start is None:
        return 0.0
    return (entry.due - entry.start).total_seconds()


def _day_fragments(entry: TimeLogEntry) -> list[tuple[date, float]]:
    """Split a session's duration across the local days it overlaps.

    Returns ``(day, seconds)`` pairs, one per local day. Non-sleep
    sessions are split at local midnights; a sleep session comes back
    as a single pair with its full duration on the end day (the day of
    ``due``).
    """
    duration = _duration_seconds(entry)
    if duration <= 0 or entry.start is None or entry.due is None:
        return []
    start_local = to_local(entry.start)
    end_local = to_local(entry.due)

    if entry.category == TimeLogCategory.SLEEP:
        return [(end_local.date(), duration)]

    fragments: list[tuple[date, float]] = []
    cursor = start_local
    while cursor < end_local:
        day = cursor.date()
        # The fragment is [max(cursor, local midnight), min(end, next local midnight)).
        day_midnight = datetime.combine(day, time.min, tzinfo=cursor.tzinfo)
        next_midnight = datetime.combine(day + timedelta(days=1), time.min, tzinfo=cursor.tzinfo)
        frag_start = max(cursor, day_midnight)
        frag_end = min(end_local, next_midnight)
        if frag_end > frag_start:
            fragments.append((day, (frag_end - frag_start).total_seconds()))
        cursor = next_midnight
    return fragments


def hourly_buckets(entries: list[TimeLogEntry], day: date) -> list[tuple[int, dict[TimeLogCategory, float]]]:
    """The 24 hourly buckets of a local day: minutes per category per hour.

    Non-sleep sessions are split at the local hour boundaries, with
    the same duration rule as the day rows (``due - start``, ADR-014).
    Sleep is the exception: the whole session is attributed to the
    end day, so it appears whole in the bucket of the hour it ends
    in, and in no other hour. The returned list always has 24
    entries, hours 0 to 23, each a mapping of every category to its
    minutes (zero included), so the chart can draw the empty hours.
    """
    buckets: list[dict[TimeLogCategory, float]] = [dict.fromkeys(TimeLogCategory, 0.0) for _ in range(24)]
    for entry in entries:
        if entry.start is None or entry.due is None:
            continue
        duration = _duration_seconds(entry)
        if duration <= 0:
            continue
        start_local = to_local(entry.start)
        end_local = to_local(entry.due)
        if entry.category == TimeLogCategory.SLEEP:
            if end_local.date() != day:
                continue
            buckets[end_local.hour][entry.category] += duration / 60.0
            continue
        cursor = start_local
        while cursor < end_local:
            hour = cursor.hour
            hour_start = datetime.combine(cursor.date(), time(hour, 0), tzinfo=cursor.tzinfo)
            hour_end = hour_start + timedelta(hours=1)
            frag_start = max(cursor, hour_start)
            frag_end = min(end_local, hour_end)
            if frag_end > frag_start and frag_start.date() == day:
                buckets[hour][entry.category] += (frag_end - frag_start).total_seconds() / 60.0
            cursor = hour_end
    return [(hour, buckets[hour]) for hour in range(24)]


def _work_window_split(entry: TimeLogEntry, day: date) -> tuple[float, float]:
    """Split one work session's overlap with ``day`` into (on, off) seconds.

    ``on`` is the overlap with the 08:00-16:00 local window on that
    day, ``off`` the rest of the day's fragment.
    """
    if entry.start is None or entry.due is None:
        return (0.0, 0.0)
    start_local = to_local(entry.start)
    end_local = to_local(entry.due)
    tz = start_local.tzinfo or UTC
    day_start = datetime.combine(day, time.min, tzinfo=tz)
    day_end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz)
    frag_start = max(start_local, day_start)
    frag_end = min(end_local, day_end)
    if frag_end <= frag_start:
        return (0.0, 0.0)
    window_start = datetime.combine(day, WINDOW_START, tzinfo=tz)
    window_end = datetime.combine(day, WINDOW_END, tzinfo=tz)
    on = max(0.0, (min(frag_end, window_end) - max(frag_start, window_start)).total_seconds())
    off = max(0.0, (frag_end - frag_start).total_seconds() - on)
    return (on, off)


def _system_zone_name() -> str:
    """Best-effort name of the system's timezone (the IANA key when
    available, the zone abbreviation otherwise)."""
    tzinfo = datetime.now(UTC).astimezone().tzinfo
    if isinstance(tzinfo, zoneinfo.ZoneInfo):
        return tzinfo.key
    name = tzinfo.tzname(None) if tzinfo is not None else None
    return name or "UTC"


def _roll_row(day: date, entries: list[TimeLogEntry], tasks: list[Task], etag: str) -> DayRow:
    """Compute the row for one local day from raw entries and tasks.

    ``entries`` are the completed time log entries, ``tasks`` the full
    task list (the open stock is a snapshot over it, see the module
    docstring).
    """
    session_count = 0
    countdown_count = 0
    countup_count = 0
    by_category = _empty_categories()
    on_window = 0.0
    off_window = 0.0
    unlinked = 0.0
    first_start: str | None = None
    last_end: str | None = None

    for e in entries:
        if e.start is None:
            continue
        start_day = to_local(e.start).date()

        if e.category == TimeLogCategory.SLEEP:
            # Sleep: whole duration and the count on the end day.
            if e.due is None or _duration_seconds(e) <= 0:
                continue
            if to_local(e.due).date() != day:
                continue
            session_count += 1
            if e.mode == TimeLogMode.COUNTDOWN:
                countdown_count += 1
            else:
                countup_count += 1
            by_category[TimeLogCategory.SLEEP] += _duration_seconds(e)
            continue

        if start_day == day:
            session_count += 1
            if e.mode == TimeLogMode.COUNTDOWN:
                countdown_count += 1
            else:
                countup_count += 1

        for frag_day, seconds in _day_fragments(e):
            if frag_day != day:
                continue
            by_category[e.category] += seconds
            if e.category == TimeLogCategory.WORK:
                frag_on, frag_off = _work_window_split(e, day)
                on_window += frag_on
                off_window += frag_off
                if e.task_id is None:
                    unlinked += seconds

        if e.category == TimeLogCategory.WORK:
            if start_day == day:
                start_hm = to_local(e.start).strftime("%H:%M")
                if first_start is None or start_hm < first_start:
                    first_start = start_hm
            if e.due is not None and to_local(e.due).date() == day:
                end_hm = to_local(e.due).strftime("%H:%M")
                if last_end is None or end_hm > last_end:
                    last_end = end_hm

    tasks_completed = 0
    tasks_created = 0
    cycle_times: list[int] = []
    for t in tasks:
        if t.status == TaskStatus.COMPLETED and t.completed_at is not None:
            if to_local(t.completed_at).date() == day:
                tasks_completed += 1
                if t.created is not None:
                    cycle_times.append(int((t.completed_at - t.created).total_seconds()))
        if t.created is not None and to_local(t.created).date() == day:
            tasks_created += 1

    # Open task stock: not COMPLETED and not CANCELED, as of end of
    # day. A task created after the day did not exist at end of day and
    # is excluded (the stock is a snapshot, see the module docstring).
    open_tasks = [
        t
        for t in tasks
        if t.status not in (TaskStatus.COMPLETED, TaskStatus.CANCELED)
        and (t.created is None or to_local(t.created).date() <= day)
    ]
    open_ages = sorted((day - to_local(t.created).date()).days for t in open_tasks if t.created is not None)

    return DayRow(
        day=day,
        version=1,
        timezone=_system_zone_name(),
        collection_etag=etag,
        dirty=False,
        session_count=session_count,
        countdown_session_count=countdown_count,
        countup_session_count=countup_count,
        minutes_by_category=by_category,
        on_window_seconds=on_window,
        off_window_seconds=off_window,
        first_work_session_start=first_start,
        last_work_session_end=last_end,
        unlinked_work_minutes=unlinked,
        tasks_completed=tasks_completed,
        tasks_created=tasks_created,
        cycle_time_seconds_of_completed_tasks=sorted(cycle_times),
        open_task_count=len(open_tasks),
        open_task_age_days=open_ages,
    )


def roll_day(
    data_dir: Path,
    caldav: CaldavSource,
    day: date,
    *,
    now: datetime | None = None,
) -> DayRow:
    """Roll one local day from CalDAV, save it, and return it.

    Fetches the completed time log (``caldav.list_time_log()``) and the
    full task list (``caldav.list_tasks()``), computes the row, and
    saves it with ``dirty=False`` and a fresh ``collection_etag``.

    ``now`` is accepted for signature symmetry with
    :func:`days_for_window`; the roll is a deterministic function of
    the CalDAV state and does not read the clock.
    """
    entries = caldav.list_time_log()
    tasks = caldav.list_tasks()
    etag = snapshot_etag(caldav)
    row = _roll_row(day, entries, tasks, etag)
    save_row(data_dir, row)
    return row


# ---------------------------------------------------------------------------
# Dirty marking
# ---------------------------------------------------------------------------


def mark_dirty(data_dir: Path, *moments: datetime | None) -> list[date]:
    """Mark the local days touched by the given UTC moments as dirty.

    Each moment contributes its local day (a write that touches a past
    day marks that day). For each touched day: if a row file exists,
    its ``dirty`` flag is set and it is saved; if it does not exist, a
    zero row with ``dirty=True`` is created and saved, so the next
    read knows the day must be rolled. Returns the sorted list of
    touched days. ``None`` moments are skipped.
    """
    days = sorted({to_local(m).date() for m in moments if m is not None})
    for day in days:
        row = load_row(data_dir, day)
        if row is None:
            row = _zero_row(day, timezone=_system_zone_name())
        else:
            row = replace(row, dirty=True)
        save_row(data_dir, row)
    return days


# ---------------------------------------------------------------------------
# Read path
# ---------------------------------------------------------------------------


def days_for_window(
    data_dir: Path,
    caldav: CaldavSource,
    start: date,
    end: date,
    *,
    now: datetime | None = None,
    entries: list[TimeLogEntry] | None = None,
    tasks: list[Task] | None = None,
) -> dict[date, DayRow]:
    """Return one row per day of the half-open window ``[start, end)``.

    A day is served from its file when it is clean (``dirty`` is
    ``False``) and its ``collection_etag`` still matches a fresh
    snapshot. A dirty day, a drifted day, and the current day (the local
    day containing ``now``) are rolled from CalDAV.

    The fetch is lazy and batched: if every day in the window is clean,
    nothing touches CalDAV (a pure cache read). If any day is stale, the
    completed time log and the full task list are fetched **once** and
    every stale day is rolled from that single fetch, so a first-load
    backfill or an etag-wide invalidation does not fan out into one
    REPORT per dirty day.

    ``entries`` and ``tasks``, when supplied, are used in place of the
    fetches, so a caller that already holds the session list (to feed
    ``by_task`` and ``recent``) pays for zero extra REPORTs.

    Every day in the window gets a row; a day with no data and no file
    gets a rolled zero row, so the caller can tell "not tracked" apart
    from "rolled, nothing logged" by looking at the row's contents.
    """
    if now is None:
        now = datetime.now(UTC)
    now_day = to_local(now).date()
    current_etag = snapshot_etag(caldav)

    # First pass: load the clean days, collect the stale ones.
    result: dict[date, DayRow] = {}
    stale: list[date] = []
    cursor = start
    while cursor < end:
        row = load_row(data_dir, cursor)
        if cursor == now_day or row is None or row.dirty or row.collection_etag != current_etag:
            stale.append(cursor)
        else:
            result[cursor] = row
        cursor += timedelta(days=1)

    # Second pass: fetch once, roll every stale day from the same objects.
    if stale:
        if entries is None:
            entries = caldav.list_time_log()
        if tasks is None:
            tasks = caldav.list_tasks()
        for day in stale:
            row = _roll_row(day, entries, tasks, current_etag)
            save_row(data_dir, row)
            result[day] = row

    return result


def all_time_start_day(data_dir: Path) -> date | None:
    """The earliest local day with a rolled row, or ``None`` if none.

    The ``all-time`` period's window runs from this day to the current
    day. It is the day-based analogue of the old rollup's
    "bound by the data span" rule, and it keeps the all-time read from
    rolling a row per day back to the epoch.
    """
    days_dir = data_dir / "stats" / "days"
    if not days_dir.is_dir():
        return None
    names = sorted(p.name for p in days_dir.iterdir() if p.suffix == ".json")
    if not names:
        return None
    return date.fromisoformat(names[0])


def earliest_activity_day(entries: list[TimeLogEntry]) -> date | None:
    """The earliest local day a completed session touches, or ``None``.

    A session touches the day of its ``start`` and, for sleep, the day
    of its ``due`` (the sleep end day). This bounds the scorecard's
    lookback: streaks and the rolling aggregates run from the first
    logged activity, not from the selected period's start.
    """
    earliest: date | None = None
    for e in entries:
        days = []
        if e.start is not None:
            days.append(to_local(e.start).date())
        if e.category == TimeLogCategory.SLEEP and e.due is not None:
            days.append(to_local(e.due).date())
        for d in days:
            if earliest is None or d < earliest:
                earliest = d
    return earliest


# ---------------------------------------------------------------------------
# First-load backfill
# ---------------------------------------------------------------------------


def backfill(
    data_dir: Path,
    caldav: CaldavSource,
    *,
    up_to: date | None = None,
) -> list[date]:
    """Roll the days with activity, for a user with no rows yet.

    This is the one-shot first-load path for a user with existing
    history: the completed time log and the task list are fetched
    once, and the activity days are the union of session start days,
    sleep end days, and task event days (local ``created_at`` /
    ``completed_at``). Each activity day is rolled; days in the span
    with no activity get no row, so "not tracked" stays distinct from
    "rolled, nothing logged". ``up_to`` caps the latest day to roll.
    With no activity at all, nothing is done and ``[]`` is returned.
    """
    entries = caldav.list_time_log()
    tasks = caldav.list_tasks()

    days: set[date] = set()
    for e in entries:
        if e.start is not None:
            days.add(to_local(e.start).date())
        if e.category == TimeLogCategory.SLEEP and e.due is not None:
            days.add(to_local(e.due).date())
    for t in tasks:
        if t.created is not None:
            days.add(to_local(t.created).date())
        if t.completed_at is not None:
            days.add(to_local(t.completed_at).date())

    if not days:
        return []

    etag = snapshot_etag(caldav)
    rolled: list[date] = []
    for day in sorted(days):
        if up_to is not None and day > up_to:
            continue
        save_row(data_dir, _roll_row(day, entries, tasks, etag))
        rolled.append(day)
    return rolled
