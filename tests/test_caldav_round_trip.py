"""Round-trip tests for the CalDAV iCal layer.

These pin the wire shape of each entity so an accidental drop of a
field (like ``X-CATEGORY``) is caught by the suite instead of
silently corrupting legacy data on disk.

Run via ``make test``. Integration tests against a real Radicale
live in ``tests/test_api.py``.
"""

from __future__ import annotations

import subprocess
from collections.abc import Generator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from caldav.lib.error import ETagMismatchError

from genesis.caldav.facade import CalDAVFacade
from genesis.caldav.ical import time_log_from_ical, time_log_to_ical
from genesis.category.enums import TimeLogCategory
from genesis.entities import TaskCreate, TaskStatus, TaskUpdate, TimeLogEntry, TimeLogMode, TimeLogStatus


def _entry(*, category: TimeLogCategory) -> TimeLogEntry:
    return TimeLogEntry(
        uid="l-test1",
        label="Cooking",
        start=datetime(2026, 9, 9, 21, 55, 4, tzinfo=UTC),
        due=datetime(2026, 9, 9, 23, 29, 11, tzinfo=UTC),
        completed_at=datetime(2026, 9, 9, 23, 29, 11, tzinfo=UTC),
        status=TimeLogStatus.COMPLETED,
        mode=TimeLogMode.COUNTUP,
        task_id=None,
        category=category,
    )


def test_time_log_round_trip_preserves_category() -> None:
    """The whole point of the category feature: a written X-CATEGORY
    must come back unchanged after a round trip through the iCal
    layer. Regression guard for the bug where ``time_log_from_ical``
    silently dropped X-CATEGORY.
    """
    original = _entry(category=TimeLogCategory.PERSONAL)
    component = time_log_to_ical(original)
    restored = time_log_from_ical(component)
    assert restored.category == TimeLogCategory.PERSONAL


def test_time_log_round_trip_other_omits_x_category() -> None:
    """``OTHER`` is the legacy default. Writing it back keeps the
    VTODO lean: no ``X-CATEGORY`` line, so the file diff is empty
    against a pre-category entry.
    """
    original = _entry(category=TimeLogCategory.OTHER)
    component = time_log_to_ical(original)
    # The component is an icalendar.Todo; walking for X-CATEGORY
    # confirms it's not set.
    assert "X-CATEGORY" not in [str(p).upper() for p in component.walk()]


def test_time_log_round_trip_legacy_entry_defaults_to_other() -> None:
    """A pre-category VTODO without ``X-CATEGORY`` reads back as
    ``OTHER`` so downstream code never has to handle nulls.
    """
    legacy = time_log_from_ical(_build_legacy_vtodo())
    assert legacy.category == TimeLogCategory.OTHER


def test_time_log_round_trip_preserves_last_milestone_minutes() -> None:
    """The milestone dedup state is the whole point of ADR-028:
    a written X-LAST-MILESTONE-MINUTES must come back unchanged
    after a round trip through the iCal layer so a page refresh
    on a long-running session does not re-fire already-notified
    milestones.
    """
    original = TimeLogEntry(
        uid="l-milestone1",
        label="Cooking",
        start=datetime(2026, 9, 9, 21, 55, 4, tzinfo=UTC),
        due=datetime(2026, 9, 9, 23, 29, 11, tzinfo=UTC),
        completed_at=datetime(2026, 9, 9, 23, 29, 11, tzinfo=UTC),
        status=TimeLogStatus.IN_PROGRESS,
        mode=TimeLogMode.COUNTUP,
        task_id=None,
        category=TimeLogCategory.PERSONAL,
        last_milestone_minutes=60,
    )
    component = time_log_to_ical(original)
    restored = time_log_from_ical(component)
    assert restored.last_milestone_minutes == 60


def test_time_log_round_trip_zero_milestone_minutes_omits_property() -> None:
    """``0`` is the "no milestone notified yet" sentinel. Writing
    it back keeps the VTODO lean: no ``X-LAST-MILESTONE-MINUTES``
    line, so the wire diff against a pre-ADR-028 entry is empty.
    """
    original = TimeLogEntry(
        uid="l-milestone2",
        label="Fresh",
        start=datetime(2026, 9, 9, 21, 55, 4, tzinfo=UTC),
        status=TimeLogStatus.IN_PROGRESS,
        mode=TimeLogMode.COUNTUP,
    )
    component = time_log_to_ical(original)
    assert "X-LAST-MILESTONE-MINUTES" not in [str(p).upper() for p in component.walk()]


def test_time_log_round_trip_legacy_entry_defaults_milestone_minutes_to_zero() -> None:
    """A pre-ADR-028 VTODO without ``X-LAST-MILESTONE-MINUTES``
    reads back as ``0`` so legacy active sessions do not falsely
    look "already notified" on the first render after deploy.
    """
    legacy = time_log_from_ical(_build_legacy_vtodo())
    assert legacy.last_milestone_minutes == 0


def _build_legacy_vtodo():
    """Build a VTODO component without X-CATEGORY, the way
    Radicale's storage writes it for entries created before the
    category feature landed.
    """
    import icalendar

    cal = icalendar.Todo()
    cal.add("uid", "l-legacy")
    cal.add("summary", "Old session")
    cal.add("dtstart", datetime(2026, 9, 1, 10, 0, tzinfo=UTC))
    cal.add("due", datetime(2026, 9, 1, 10, 30, tzinfo=UTC))
    cal.add("status", "completed")
    cal.add("x-mode", "countdown")
    return cal


# -----------------------------------------------------------------------------
# Direct object addressing against a real Radicale (ADR-036)
# -----------------------------------------------------------------------------


@pytest.fixture
def real_facade(tmp_path: Path) -> Generator[CalDAVFacade, None, None]:
    """A CalDAV facade on a real Radicale server."""
    from .conftest import _free_port, _spawn_radicale

    host = "127.0.0.1"
    port = _free_port()
    proc = _spawn_radicale(host, port, tmp_path / "radicale")

    facade = CalDAVFacade(
        server_url=f"http://{host}:{port}",
        username="default",
        password="default",
    )
    try:
        yield facade
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


@pytest.mark.integration
def test_task_round_trip_through_the_direct_addressing_path(real_facade: CalDAVFacade) -> None:
    """Create, read, update, and delete one task through the href path."""
    task = real_facade.create_task(TaskCreate(title="Direct path"))

    fetched = real_facade.get_task(task.uid)
    assert fetched is not None
    assert fetched.title == "Direct path"

    updated = real_facade.update_task(task.uid, TaskUpdate(status=TaskStatus.IN_PROGRESS))
    assert updated is not None
    assert updated.status == TaskStatus.IN_PROGRESS

    reread = real_facade.get_task(task.uid)
    assert reread is not None
    assert reread.status == TaskStatus.IN_PROGRESS

    assert real_facade.delete_task(task.uid) is True
    assert real_facade.get_task(task.uid) is None


@pytest.mark.integration
def test_a_stale_etag_is_refused_on_the_direct_path(real_facade: CalDAVFacade) -> None:
    """The optimistic-concurrency check survives the direct path."""
    task = real_facade.create_task(TaskCreate(title="Conflict"))

    first = real_facade.load_object(real_facade.TASKS_COLLECTION, task.uid)
    assert first is not None
    second = real_facade.load_object(real_facade.TASKS_COLLECTION, task.uid)
    assert second is not None

    # A second writer changes the object first.
    del second.component["summary"]
    second.component.add("summary", "Changed")
    second.save()

    # The first writer still holds the old ETag.
    del first.component["summary"]
    first.component.add("summary", "Stale")
    with pytest.raises(ETagMismatchError):
        first.save()

    # The winning write is the one on the server.
    final = real_facade.get_task(task.uid)
    assert final is not None
    assert final.title == "Changed"


@pytest.mark.integration
def test_the_direct_path_is_used_for_the_task_collection(real_facade: CalDAVFacade) -> None:
    """The collection answers by href, so no filtered query is issued."""
    task = real_facade.create_task(TaskCreate(title="Addressed"))

    obj = real_facade.load_object(real_facade.TASKS_COLLECTION, task.uid)

    assert obj is not None
    assert obj.etag is not None
    assert real_facade._objects.supports_direct(str(real_facade._get_calendar(real_facade.TASKS_COLLECTION).url))
