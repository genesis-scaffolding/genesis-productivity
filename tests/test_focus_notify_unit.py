"""Unit tests for the facade's domain-event side effects.

ADR-040: the facade owns the side effects of a domain event. A
session that starts or stops notifies the user, a task that
transitions to COMPLETED earns XP, and a retrospective log earns XP
without notifying. These tests pin the rules and the failure policy:
a side effect that fails never breaks the write that preceded it.
"""

from __future__ import annotations

from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, cast
from unittest.mock import patch

import pytest

from genesis.caldav import CalDAVFacade
from genesis.core.facade import Facade
from genesis.entities import TaskCreate, TaskStatus, TaskUpdate

from .mock_caldav import MockCalDAVFacade


class _FakeResponse:
    """The context manager ``urlopen`` returns."""

    def __enter__(self) -> _FakeResponse:
        return self

    def __exit__(self, exc_type: object, exc_val: object, exc_tb: object) -> None:
        return None

    def read(self) -> bytes:
        return b"ok"


@pytest.fixture
def facade(tmp_path: Path) -> Facade:
    """A facade with a mock backend and no Radicale."""
    yaml_path = tmp_path / "config" / "genesis" / "alice" / "configs.yaml"
    yaml_path.parent.mkdir(parents=True, exist_ok=True)
    yaml_path.write_text("user: alice\n")
    facade = Facade(yaml_path, ensure_server=False)
    facade._caldav = cast(CalDAVFacade, MockCalDAVFacade())
    return facade


@pytest.fixture
def sent() -> Generator[list[Any], None, None]:
    """Capture every ntfy POST the facade makes."""
    captured: list[Any] = []

    def fake_urlopen(request: object, timeout: float = 0) -> _FakeResponse:
        captured.append(request)
        return _FakeResponse()

    with patch("genesis.notify.facade.urllib.request.urlopen", side_effect=fake_urlopen):
        yield captured


def _titles(captured: list[Any]) -> list[str]:
    return [request.get_header("Title") for request in captured]


def _bodies(captured: list[Any]) -> list[str]:
    return [request.data.decode("utf-8") for request in captured]


# -----------------------------------------------------------------------------
# Session notifications
# -----------------------------------------------------------------------------


def test_starting_a_session_notifies(facade: Facade, sent: list[Any]) -> None:
    facade.start_session(label="deep work", mode="countup")

    assert _titles(sent) == ["Focus session started"]
    assert _bodies(sent) == ["deep work"]


def test_a_session_aligned_to_a_task_names_the_task(facade: Facade, sent: list[Any]) -> None:
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))

    facade.start_session(label="Pay rent", mode="countup", task_id=task.uid)

    assert _bodies(sent) == ["Task: Pay rent"]


def test_stopping_a_session_notifies(facade: Facade, sent: list[Any]) -> None:
    entry = facade.start_session(label="deep work", mode="countup")
    sent.clear()

    facade.stop_session(entry.uid, completed_at=datetime.now(UTC))

    assert _titles(sent) == ["Focus session finished"]
    assert _bodies(sent) == ["deep work"]


def test_stopping_a_session_aligned_to_a_task_names_the_task(facade: Facade, sent: list[Any]) -> None:
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))
    entry = facade.start_session(label="Pay rent", mode="countup", task_id=task.uid)
    sent.clear()

    facade.stop_session(entry.uid, completed_at=datetime.now(UTC))

    assert _titles(sent) == ["Focus session finished"]
    assert _bodies(sent) == ["Task: Pay rent"]


def test_a_stop_that_lost_the_race_notifies_nothing(facade: Facade, sent: list[Any]) -> None:
    """The loser of the If-Match race gets ``None`` back. It must not
    notify, or one session produces two notifications."""
    entry = facade.start_session(label="deep work", mode="countup")
    sent.clear()

    with patch.object(facade.caldav, "stop_time_log_entry", return_value=None):
        assert facade.stop_session(entry.uid, completed_at=datetime.now(UTC)) is None

    assert sent == []


def test_a_dead_ntfy_does_not_break_the_session(facade: Facade) -> None:
    """The transport raises; the facade swallows it and the session
    is still created and stopped."""
    with patch("genesis.notify.facade.urllib.request.urlopen", side_effect=OSError("ntfy is down")):
        entry = facade.start_session(label="deep work", mode="countup")
        stopped = facade.stop_session(entry.uid, completed_at=datetime.now(UTC))

    assert entry.uid
    assert stopped is not None
    assert stopped.status.value == "completed"


def test_a_retrospective_log_earns_xp_and_notifies_nothing(facade: Facade, sent: list[Any]) -> None:
    """A backfill of work that already happened is not an event the
    user is waiting on."""
    facade.lodge_completed_session(
        label="morning focus",
        start=datetime(2026, 12, 8, 9, 0, tzinfo=UTC),
        duration_minutes=25,
    )

    assert sent == []
    assert len(facade.caldav.list_xp_events()) == 1


def test_a_retrospective_log_stores_a_naive_start_as_local_wall_time(facade: Facade) -> None:
    """A naive datetime is local wall time, not UTC. The old code
    attached UTC to it, which put the entry 10.5 hours out."""
    naive = datetime(2026, 12, 8, 9, 0)

    entry = facade.lodge_completed_session(
        label="morning focus",
        start=naive,
        duration_minutes=25,
    )

    expected = naive.replace(tzinfo=datetime.now(UTC).astimezone().tzinfo).astimezone(UTC)
    assert entry.start == expected
    assert entry.completed_at == expected + timedelta(minutes=25)


def test_a_retrospective_log_is_a_completed_bounded_session(facade: Facade) -> None:
    """The entry is already COMPLETED: due and completed_at are both
    the end of the session."""
    start = datetime(2026, 12, 8, 9, 0, tzinfo=UTC)

    entry = facade.lodge_completed_session(
        label="Gym session",
        start=start,
        duration_minutes=60,
        category="workout",
    )

    assert entry.start == start
    assert entry.due == start + timedelta(minutes=60)
    assert entry.completed_at == entry.due
    assert entry.status.value == "completed"
    assert entry.mode.value == "countdown"
    assert entry.category.value == "workout"
    assert entry.task_id is None


@pytest.mark.parametrize(
    "category",
    ["work", "play", "workout", "personal", "other"],
)
def test_every_category_round_trips(facade: Facade, category: str) -> None:
    facade.lodge_completed_session(
        label="x",
        category=category,
        start=datetime(2026, 12, 8, 9, 0, tzinfo=UTC),
        duration_minutes=1,
    )

    entries = facade.caldav.list_time_log()
    assert [entry.category.value for entry in entries] == [category]


def test_a_countdown_session_due_is_the_start_plus_the_duration(facade: Facade) -> None:
    before = datetime.now(UTC) - timedelta(seconds=1)

    entry = facade.start_session(label="deep work", mode="countdown", duration_minutes=25)

    assert entry.status.value == "in-progress"
    assert entry.mode.value == "countdown"
    assert entry.start >= before
    assert entry.due is not None
    assert entry.due - entry.start == timedelta(minutes=25)


def test_a_count_up_session_has_no_due(facade: Facade) -> None:
    entry = facade.start_session(label="open ended", mode="countup")

    assert entry.due is None
    assert entry.mode.value == "countup"


def test_a_countdown_without_a_duration_is_refused(facade: Facade) -> None:
    with pytest.raises(ValueError):
        facade.start_session(label="no duration", mode="countdown")


def test_starting_a_session_aligned_to_a_task_flips_it_to_in_progress(facade: Facade) -> None:
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))

    facade.start_session(label="Pay rent", mode="countup", task_id=task.uid)

    stored = facade.caldav.get_task(task.uid)
    assert stored is not None
    assert stored.status == TaskStatus.IN_PROGRESS


# -----------------------------------------------------------------------------
# The task completion XP event
# -----------------------------------------------------------------------------


def test_completing_a_task_earns_xp(facade: Facade) -> None:
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))

    facade.complete_task(task.uid)

    events = facade.caldav.list_xp_events(source_task_id=task.uid)
    assert len(events) == 1


def test_the_xp_event_carries_the_domain_completion_time(facade: Facade) -> None:
    """The event is dated when the task was completed, not when the
    event happened to be written."""
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))

    updated = facade.update_task(task.uid, TaskUpdate(status=TaskStatus.COMPLETED))

    events = facade.caldav.list_xp_events(source_task_id=task.uid)
    assert len(events) == 1
    assert updated is not None
    assert events[0].occurred_at == updated.completed_at


def test_an_update_that_does_not_complete_the_task_earns_no_xp(facade: Facade) -> None:
    task = facade.caldav.create_task(TaskCreate(title="Pay rent"))

    facade.update_task(task.uid, TaskUpdate(title="Pay rent (January)"))

    assert facade.caldav.list_xp_events(source_task_id=task.uid) == []
