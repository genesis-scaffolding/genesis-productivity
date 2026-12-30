"""Shared test fixtures for the agent API.

Two flavors of ``api_server`` fixture:

- ``api_server`` (default) — backed by the in-memory
  ``MockCalDAVFacade`` and ``InMemoryJournalFacade``. Fast
  (~10 ms setup per test) and isolated. Use for filter,
  pagination, sort, auth, error, and Swagger UI contract tests.

- ``api_server_real`` — backed by a real Radicale subprocess and
  a temp journal directory. ~1 s setup per test but exercises the
  real iCal + markdown serialization paths. Use only for the
  handful of tests that prove round-trip persistence (datetime
  format, journal footer persistence, COMPLETED side effect).

Tests that need the real fixture are marked
``@pytest.mark.integration`` so the fast ``make test`` run
excludes them.
"""

from __future__ import annotations

import base64
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import types
import urllib.error
import urllib.request
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from genesis.api.app import app
from genesis.api.routers import productivity as _productivity_router
from genesis.users.store import UserStore

from ._mock_journal import InMemoryJournalFacade
from .mock_caldav import MockCalDAVFacade
from .mock_carddav import MockCardDAVFacade

# Pin the local timezone to UTC so tests that exercise
# ``genesis.tz.to_utc`` (which treats naive datetimes as local time)
# are deterministic regardless of the developer's machine. ``time.tzset``
# reads ``$TZ``; it must be called explicitly on CPython.
os.environ.setdefault("TZ", "UTC")
if hasattr(time, "tzset"):
    time.tzset()


@pytest.fixture(autouse=True)
def _clear_facade_cache():
    """Reset the per-subject API facade cache between tests.

    The production API caches one :class:`Facade` per subject (to avoid
    re-running CalDAV principal discovery on every request). Without this
    reset, a facade built by an earlier test — pointing at that test's
    ephemeral Radicale / config — would leak into the next test, so real-
    Radicale round-trip tests would hit a dead server. Clearing before and
    after each test keeps them isolated.
    """
    from genesis.api.routers.productivity import _facade_cache_clear

    _facade_cache_clear()
    yield
    _facade_cache_clear()


def _free_port() -> int:
    """Bind port 0 to let the kernel pick a free port, then release."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _substitute_facade(monkeypatch: pytest.MonkeyPatch) -> None:
    """Patch every router's ``_facade()`` to return a fresh mock facade.

    The productivity, profile, and game routers each define their
    own ``_facade(subject)`` helper that builds a real
    ``Facade``. The mock ignores the subject and returns the same
    shared facade for the whole test, so per-request state is
    preserved within a test and isolated between tests.
    """
    from genesis.api.routers import contacts as _contacts_router
    from genesis.api.routers import game as _game_router
    from genesis.api.routers import profile as _profile_router

    state: dict[str, object] = {"mock": _build_mock_facade()}

    def fake_facade(subject: str) -> object:
        return state["mock"]

    monkeypatch.setattr(_productivity_router, "_facade", fake_facade)
    monkeypatch.setattr(_game_router, "_facade", fake_facade)
    monkeypatch.setattr(_profile_router, "_facade", fake_facade)
    monkeypatch.setattr(_contacts_router, "_facade", fake_facade)


def _build_mock_facade() -> object:
    class _MockConfigs:
        """Lightweight stand-in for ``genesis.configs.Configs`` so
        tests can flip ``game.enabled`` in place."""

        def __init__(self) -> None:
            import tempfile
            from pathlib import Path

            from genesis.configs import GameConfig, RecurrenceConfig

            self.game = GameConfig(enabled=True)
            self.recurrence = RecurrenceConfig()
            # A per-mock temp dir for the scorecard's day-row store. Each
            # test gets a fresh mock, so the dir is unique and isolated.
            self._data_dir = Path(tempfile.mkdtemp(prefix="genesis-stats-"))

        @property
        def paths(self):
            # Minimal stand-in exposing ``paths.data`` (the per-user data
            # dir) that the statistics endpoint reads the day rows from.
            return types.SimpleNamespace(data=self._data_dir)

        @property
        def user(self) -> str:
            return "default"

    class _MockNotify:
        """Records the notifications the facade sends.

        The API tests must not reach the network. The recorder lets a
        test assert that a session start or a session stop notified.
        ADR-040.
        """

        def __init__(self) -> None:
            self.sends: list[tuple[str, str, list[str]]] = []

        def send(self, title: str, message: str, *, priority: int = 3, tags: list[str] | None = None) -> None:
            self.sends.append((title, message, list(tags or [])))

    class _MockProfileFacade:
        """Minimal profile facade for the mock backend.

        The profile router only needs the list of targets and their
        state; the real profile storage is exercised by
        ``tests/test_profile_api.py``.
        """

        def __init__(self) -> None:
            from genesis.profile import ProfileTarget
            from genesis.profile.facade import ProfileList, ProfileListRow

            self._targets = list(ProfileTarget)
            self._ProfileList = ProfileList
            self._ProfileListRow = ProfileListRow

        @property
        def profile_root(self) -> str:
            return "/mock/profile"

        def list(self):
            return self._ProfileList(
                rows=[
                    self._ProfileListRow(
                        target=target,
                        path=f"/mock/profile/{target.value}.md",
                        exists=False,
                        bytes=0,
                    )
                    for target in self._targets
                ],
                profile_root=self.profile_root,
            )

    class _MockFacade:
        def __init__(self) -> None:
            self.caldav = MockCalDAVFacade()
            self.carddav = MockCardDAVFacade()
            self.journal = InMemoryJournalFacade()
            self.profile = _MockProfileFacade()
            # Lazy wrapper so list/get_character routes don't blow up.
            # Not a full GameFacade — record_xp_event below writes
            # to the mock caldav directly for the same reason.
            self._game = None
            self._configs = None
            self._notify = _MockNotify()
            # Expose configs on the caldav too so tests that yield
            # ``mock.caldav`` can still toggle ``game.enabled``.
            self.caldav.__dict__["configs"] = self.configs
            # The same for the notification recorder: a test that
            # yields ``mock.caldav`` can assert what was notified.
            self.caldav.__dict__["notify"] = self._notify

        @property
        def game(self):
            if self._game is None:
                from genesis.configs import GameConfig
                from genesis.game.facade import GameFacade

                self._game = GameFacade(self.caldav, GameConfig(enabled=True))  # type: ignore[arg-type]
            return self._game

        @property
        def configs(self):
            """Expose configs so tests can flip ``game.enabled``."""

            if self._configs is None:
                self._configs = _MockConfigs()
            return self._configs

        @property
        def notify(self):
            """The notification recorder (ADR-040)."""
            return self._notify

        def shutdown(self) -> None:
            pass

        # ADR-026: API handlers call these on the facade after
        # task / session writes. The mock backend doesn't enforce
        # the game layer (tests that care wire up a real Facade
        # via ``api_server_with_mock`` and use ``facade.caldav``
        # directly). These no-ops keep the existing test surface
        # intact.
        def _fire_xp_safely(self, fn, **kwargs):
            try:
                fn(**kwargs)
            except Exception:
                pass

        def record_xp_event(self, **kwargs):
            # Persist a minimal event into the mock so the API can
            # return 201 instead of "source not found". Mirrors the
            # validation ``Facade.record_xp_event`` does so the
            # router's 400-mapping fires correctly when callers omit
            # required fields.
            from datetime import UTC, datetime

            from genesis.entities import XpEventCreate, XpEventKind
            from genesis.game.facade import GameDisabled

            # Honour ``game.enabled`` like the real facade.
            if not self.configs.game.enabled:
                raise GameDisabled("game layer is disabled in configs.game.enabled")

            # Reason source requires an explicit idempotency_key;
            # the real ``Facade.record_xp_event`` raises ValueError
            # in that case. Replicate so the router maps to 400.
            if kwargs.get("reason") is not None and not kwargs.get("idempotency_key"):
                raise ValueError("reason source requires an explicit idempotency_key")

            stat_id = kwargs.get("stat_id") or "discipline"
            delta = int(kwargs.get("delta") or 5)
            session_id = kwargs.get("session_id")
            return self.caldav.create_xp_event(
                XpEventCreate(
                    stat_id=stat_id,
                    delta=delta,
                    kind=XpEventKind.GAIN if delta >= 0 else XpEventKind.LOSS,
                    occurred_at=kwargs.get("occurred_at") or datetime.now(UTC),
                    idempotency_key=kwargs.get("idempotency_key") or "",
                    reason=kwargs.get("reason") or "mock",
                    source_session_id=session_id,
                )
            )

        def create_recurrent_task(
            self,
            data,
            *,
            frequency,
            interval=1,
            anchor,
            materialized_future_count=None,
            end_date=None,
            status=None,
        ):
            """Create a recurrent task, resolving the global default.

            Mirrors ``genesis.core.facade.Facade.create_recurrent_task``
            so the API and the UI resolve the materialized horizon in
            one place. The created occurrence gets its created
            activity event, the same event a plain creation gets, and
            the requested status is applied as part of the creation
            (ADR-047).
            """
            from genesis.entities import RecurrenceAnchor, RecurrenceFrequency, RecurrenceRule, TaskStatus, TaskUpdate

            count = materialized_future_count
            if count is None:
                count = self.configs.recurrence.default_materialized_future_count
            rule = RecurrenceRule(
                frequency=RecurrenceFrequency(frequency),
                interval=interval,
                anchor=RecurrenceAnchor(anchor),
            )
            created = self.caldav.create_recurrent_task(
                data,
                rule=rule,
                materialized_future_count=count,
                end_date=end_date,
            )
            # The tags ride on the same write as the status: the
            # series template owns no tags, so the tags of the
            # creation would be dropped without this write (ADR-047).
            if status is not None and status != TaskStatus.NEEDS_ACTION:
                write = TaskUpdate(status=status, tags=list(data.tags))
            elif data.tags:
                write = TaskUpdate(tags=list(data.tags))
            else:
                write = None
            if write is not None:
                updated = self.caldav.update_task(created.task.uid, write)
                if updated is not None:
                    created.task = updated
            self._record_activity_safely(
                kind="created",
                text=f"Task created: {created.task.title}",
                task_id=created.task.uid,
            )
            return created

        def update_series(self, series_uid, changes):
            """Apply a series edit (ADR-033)."""
            return self.caldav.update_series(series_uid, changes)

        def cancel_series(self, series_uid):
            """Cancel a series (ADR-033)."""
            return self.caldav.cancel_series(series_uid)

        def list_series_summaries(self):
            """Return the summary row of every recurrence series."""
            return self.caldav.list_series_summaries()

        def update_task(self, uid, update):
            """Write a task and fire the XP event when it is completed.

            Mirrors ``Facade.update_task`` (ADR-040): the status
            transition also rides an activity event (ADR-047).
            """
            from genesis.entities import TaskStatus

            existing = self.caldav.get_task(uid)
            previous_status = existing.status if existing is not None else None
            updated = self.caldav.update_task(uid, update)
            if (
                updated is not None
                and previous_status is not None
                and update.status is not None
                and update.status != previous_status
            ):
                self._record_activity_safely(
                    kind="status_changed",
                    text=f"Status changed: {previous_status.value} -> {updated.status.value}",
                    task_id=uid,
                )
            if (
                updated is not None
                and update.status == TaskStatus.COMPLETED
                and previous_status != TaskStatus.COMPLETED
                and updated.status == TaskStatus.COMPLETED
            ):
                self._fire_xp_safely(
                    self.record_xp_event,
                    task_id=uid,
                    occurred_at=updated.completed_at,
                )
            return updated

        def create_task(self, data, *, status=None):
            """Create a task and record its created activity event.

            Mirrors ``Facade.create_task`` (ADR-040, ADR-047): the
            status is applied as part of the creation, so the log
            records the creation and not a status transition, and the
            creation earns no XP. A client-supplied uid is
            get-or-create (ADR-060 S1): an existing task returns
            unchanged and no second `created` event is recorded.
            """
            from genesis.entities import TaskStatus, TaskUpdate

            if data.uid is not None and self.caldav.get_task(data.uid) is not None:
                return self.caldav.get_task(data.uid)
            task = self.caldav.create_task(data)
            if status is not None and status != TaskStatus.NEEDS_ACTION:
                task = self.caldav.update_task(task.uid, TaskUpdate(status=status)) or task
            self._record_activity_safely(
                kind="created",
                text=f"Task created: {task.title}",
                task_id=task.uid,
            )
            return task

        def create_project(self, data, *, status=None):
            """Create a project and record its created activity event.

            Mirrors ``Facade.create_project`` (ADR-040, ADR-047): the
            status is applied as part of the creation.
            """
            from genesis.entities import ProjectStatus, ProjectUpdate

            project = self.caldav.create_project(data)
            if status is not None and status != ProjectStatus.NEEDS_ACTION:
                project = self.caldav.update_project(project.uid, ProjectUpdate(status=status)) or project
            self._record_activity_safely(
                kind="created",
                text=f"Project created: {project.name}",
                project_id=project.uid,
            )
            return project

        def update_project(self, uid, update):
            """Write a project and record a status_changed event when
            the status transitions.

            Mirrors ``Facade.update_project`` (ADR-040, ADR-047): the
            tasks a completed or canceled project cascades to get
            their own status_changed events.
            """
            from genesis.entities import ProjectStatus

            existing = self.caldav.get_project(uid)
            cascading = update.status in (ProjectStatus.COMPLETED, ProjectStatus.CANCELED)
            before = {t.uid: t.status for t in self.caldav.list_tasks(project_id=uid)} if cascading else {}
            project = self.caldav.update_project(uid, update)
            if (
                project is not None
                and existing is not None
                and update.status is not None
                and update.status != existing.status
            ):
                self._record_activity_safely(
                    kind="status_changed",
                    text=f"Status changed: {existing.status.value} -> {project.status.value}",
                    project_id=project.uid,
                )
            if cascading:
                for task in self.caldav.list_tasks(project_id=uid):
                    previous = before.get(task.uid)
                    if previous is not None and previous != task.status:
                        self._record_activity_safely(
                            kind="status_changed",
                            text=f"Status changed: {previous.value} -> {task.status.value}",
                            task_id=task.uid,
                        )
            return project

        def record_activity(self, *, task_id=None, project_id=None, text, kind="progress"):
            """Append a manual activity event.

            Mirrors ``Facade.record_activity`` (ADR-047): exactly one
            FK, and the entity it names must exist.
            """
            from genesis.entities import ActivityEventCreate, ActivityEventKind

            text = text.strip()
            if not text:
                raise ValueError("text cannot be empty")
            provided = [name for name, val in (("task_id", task_id), ("project_id", project_id)) if val is not None]
            if len(provided) != 1:
                raise ValueError(f"exactly one of task_id, project_id is required (got: {provided or 'none'})")
            if task_id is not None:
                if self.caldav.get_task(task_id) is None:
                    raise ValueError(f"unknown task_id: {task_id}")
            elif project_id is not None:
                if self.caldav.get_project(project_id) is None:
                    raise ValueError(f"unknown project_id: {project_id}")
            return self.caldav.create_activity_event(
                ActivityEventCreate(
                    kind=ActivityEventKind(kind),
                    text=text,
                    task_id=task_id,
                    project_id=project_id,
                )
            )

        def _record_activity_safely(self, *, kind, text, task_id=None, project_id=None):
            """Record an automatic activity event; swallow failures.

            Mirrors ``Facade._record_activity_safely`` (ADR-040):
            a failing event never rolls back the write it records.
            """
            try:
                self.record_activity(task_id=task_id, project_id=project_id, text=text, kind=kind)
            except Exception:
                pass

        def complete_task(self, uid):
            from genesis.entities import TaskStatus, TaskUpdate

            return self.update_task(uid, TaskUpdate(status=TaskStatus.COMPLETED))

        def delete_task(self, uid, *, cancel_series: bool = False):
            """Delete a task. Mirrors ``Facade.delete_task``.

            The dirty-mark is a no-op in the mock (there is no stats
            store); the delete itself is what the API asserts on.
            """
            return self.caldav.delete_task(uid, cancel_series=cancel_series)

        def _mark_stats_dirty_safely(self, *moments):
            """No-op in the mock: there is no stats day-store to mark.

            The real facade marks the scorecard's day rows dirty here
            (ADR-041); the mock has no file store, so it does nothing.
            """
            return None

        def stop_session(self, uid, *, completed_at, category=None):
            from genesis.notify import messages

            updated = self.caldav.stop_time_log_entry(uid, completed_at=completed_at, category=category)
            if updated is not None:
                self._fire_xp_safely(
                    self.record_xp_event,
                    session_id=uid,
                    occurred_at=completed_at,
                )
                title, message, tags = messages.session_finished(updated, task_title=self._task_title(updated))
                self.notify.send(title, message, tags=tags)
            return updated

        def _task_title(self, entry):
            if not entry.task_id:
                return None
            task = self.caldav.get_task(entry.task_id)
            return task.title if task is not None else None

        def start_session(
            self,
            *,
            label,
            mode,
            duration_minutes=None,
            category=None,
            task_id=None,
            description=None,
            uid=None,
            start=None,
            replay=False,
        ):
            from datetime import timedelta as _td

            from genesis.caldav.ical import now_utc
            from genesis.entities import TimeLogEntryCreate, TimeLogMode, TimeLogStatus
            from genesis.notify import messages

            # Get-or-create (ADR-060 S1): an existing entry under
            # the client uid returns unchanged, with no second
            # notification.
            if uid is not None and self.caldav.get_time_log_entry(uid) is not None:
                return self.caldav.get_time_log_entry(uid)
            now = start if start is not None else now_utc()
            mode_enum = TimeLogMode(mode)
            due = None
            if mode_enum == TimeLogMode.COUNTDOWN:
                if duration_minutes is None:
                    raise ValueError("duration_minutes is required for countdown mode")
                due = now + _td(minutes=duration_minutes)
            from genesis.category.enums import TimeLogCategory

            entry = self.caldav.create_time_log_entry(
                TimeLogEntryCreate(
                    uid=uid,
                    label=label,
                    start=now,
                    due=due,
                    mode=mode_enum,
                    status=TimeLogStatus.IN_PROGRESS,
                    task_id=task_id,
                    category=TimeLogCategory(category) if category is not None else TimeLogCategory.OTHER,
                    description=description,
                )
            )
            task_title = None
            if task_id is not None:
                from genesis.entities import TaskStatus, TaskUpdate

                task = self.caldav.get_task(task_id)
                if task is not None:
                    task_title = task.title
                    if task.status != TaskStatus.IN_PROGRESS:
                        # Through the domain method, so the task's log
                        # records the transition (ADR-047).
                        self.update_task(task_id, TaskUpdate(status=TaskStatus.IN_PROGRESS))
            # A replayed start does not fire a late notification
            # (ADR-060 S5).
            if not replay:
                title, message, tags = messages.session_started(entry, task_title=task_title)
                self.notify.send(title, message, tags=tags)
            return entry

        def lodge_completed_session(
            self, *, label, start, duration_minutes, category=None, task_id=None, description=None
        ):
            from datetime import timedelta as _td

            from genesis.category.enums import TimeLogCategory
            from genesis.entities import TimeLogEntryCreate, TimeLogMode, TimeLogStatus
            from genesis.tz import to_utc

            start_utc = to_utc(start)
            end_utc = start_utc + _td(minutes=duration_minutes)
            entry = self.caldav.create_time_log_entry(
                TimeLogEntryCreate(
                    label=label,
                    start=start_utc,
                    due=end_utc,
                    completed_at=end_utc,
                    mode=TimeLogMode.COUNTDOWN,
                    status=TimeLogStatus.COMPLETED,
                    task_id=task_id,
                    category=TimeLogCategory(category) if category is not None else TimeLogCategory.OTHER,
                    description=description,
                )
            )
            self._fire_xp_safely(self.record_xp_event, session_id=entry.uid, occurred_at=end_utc)
            return entry

        def discard_session(self, uid):
            return self.caldav.delete_time_log_entry(uid)

    return _MockFacade()


# ---------------------------------------------------------------------------
# Mock-backed fixture (fast)
# ---------------------------------------------------------------------------


@pytest.fixture
def api_server(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> Generator[TestClient, None, None]:
    """Fast fixture: ``MockCalDAVFacade`` + ``InMemoryJournalFacade``.

    No subprocess, no temp dir, no port allocation. Each test gets a
    fresh mock so isolation is automatic. Seeds a ``default`` user
    in a temp users file.
    """
    store_path = tmp_path / "users.yaml"
    _seed_default_user(store_path)
    monkeypatch.setattr("genesis.users.store._default_store", UserStore(store_path))
    _substitute_facade(monkeypatch)
    with TestClient(app) as client:
        yield client


@pytest.fixture
def api_server_with_mock(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> Generator[tuple[TestClient, MockCalDAVFacade], None, None]:
    """Like :func:`api_server` but also yields the underlying mock facade.

    Use when a test needs to seed time log entries (no POST endpoint
    exists for them) or otherwise mutate backend state directly.
    """
    from genesis.api.routers import contacts as _contacts_router
    from genesis.api.routers import game as _game_router
    from genesis.api.routers import profile as _profile_router

    store_path = tmp_path / "users.yaml"
    _seed_default_user(store_path)
    monkeypatch.setattr("genesis.users.store._default_store", UserStore(store_path))
    mock = _build_mock_facade()
    state: dict[str, object] = {"mock": mock}

    def fake_facade(subject: str) -> object:
        return state["mock"]

    monkeypatch.setattr(_productivity_router, "_facade", fake_facade)
    monkeypatch.setattr(_game_router, "_facade", fake_facade)
    monkeypatch.setattr(_profile_router, "_facade", fake_facade)
    monkeypatch.setattr(_contacts_router, "_facade", fake_facade)
    with TestClient(app) as client:
        yield client, mock.caldav  # type: ignore[1]


# ---------------------------------------------------------------------------
# Real-Radicale fixture (slow; integration only)
# ---------------------------------------------------------------------------


def _radicale_binary() -> str:
    candidate = Path(sys.executable).parent / "radicale"
    if candidate.exists():
        return str(candidate)
    found = shutil.which("radicale")
    if found:
        return found
    raise RuntimeError("radicale executable not found")


def _spawn_radicale(host: str, port: int, data_path: Path) -> subprocess.Popen:
    """Spawn a Radicale child process with its own config dir.

    We bypass ``ServerManager`` because it caches ``is_running()``
    state across calls and briefly returns True against a TIME_WAIT
    socket, leading to silent hangs.
    """
    data_path.mkdir(parents=True, exist_ok=True)
    cfg = data_path / "config"
    cfg.write_text(
        f"[server]\nhosts = {host}:{port}\n\n"
        f"[storage]\ntype = multifilesystem\n"
        f"filesystem_folder = {data_path / 'collections'}\n\n"
        f"[auth]\ntype = htpasswd\n"
        f"htpasswd_filename = {data_path / 'users'}\n"
        f"htpasswd_encryption = plain\n\n"
        f"[rights]\ntype = from_file\n"
        f"file = {data_path / 'rights'}\n"
    )
    (data_path / "users").write_text("default:default\n")
    (data_path / "rights").write_text("[base]\nuser = .+\ncollection = .*\npermissions = RrWw\n")

    proc = subprocess.Popen(
        [sys.executable, _radicale_binary(), "-C", str(cfg)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    creds = base64.b64encode(b"default:default").decode()
    deadline = time.time() + 15
    last_err: Exception | None = None
    while time.time() < deadline:
        try:
            req = urllib.request.Request(f"http://{host}:{port}/")
            req.add_header("Authorization", f"Basic {creds}")
            with urllib.request.urlopen(req, timeout=2) as resp:
                if resp.status in (200, 302, 207):
                    return proc
        except (urllib.error.URLError, ConnectionError, OSError) as e:
            last_err = e
            time.sleep(0.2)
    proc.terminate()
    raise RuntimeError(f"Radicale did not come up on {host}:{port}: {last_err}")


def _wipe(data_path: Path, config_home: Path) -> None:
    col_root = data_path / "collections" / "collection-root" / "default"
    if col_root.exists():
        for child in col_root.iterdir():
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()
    journal_dir = config_home / "genesis" / "default" / "journal"
    if journal_dir.exists():
        shutil.rmtree(journal_dir)


def _seed_default_user(store_path: Path) -> None:
    """Write a fresh users file containing only ``default`` with the
    test password."""
    store = UserStore(store_path)
    store.add("default", "test-pw")


@pytest.fixture
def api_server_real(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[TestClient, None, None]:
    """Slow fixture: real Radicale + real journal files.

    ~1 s per test for the subprocess startup. Use only for the
    handful of round-trip tests in ``test_api.py`` that prove
    iCal/markdown persistence works.
    """
    host = "127.0.0.1"
    port = _free_port()

    tmp = tempfile.TemporaryDirectory(prefix="genesis-api-test-")
    try:
        root = Path(tmp.name)
        config_home = root / "config"
        data_home = root / "data"
        state_home = root / "state"
        cache_home = root / "cache"
        rad_data = root / "radicale"
        for d in (config_home, data_home, state_home, cache_home, rad_data):
            d.mkdir(parents=True, exist_ok=True)

        # Seed the default user in the test users file before
        # monkeypatching the module-level store.
        _seed_default_user(state_home / "genesis" / "users.yaml")
        monkeypatch.setattr(
            "genesis.users.store._default_store",
            UserStore(state_home / "genesis" / "users.yaml"),
        )

        proc = _spawn_radicale(host, port, rad_data)

        os.environ["XDG_CONFIG_HOME"] = str(config_home)
        os.environ["XDG_DATA_HOME"] = str(data_home)
        os.environ["XDG_STATE_HOME"] = str(state_home)
        os.environ["XDG_CACHE_HOME"] = str(cache_home)
        os.environ["GENESIS__DAV__HOST"] = host
        os.environ["GENESIS__DAV__PORT"] = str(port)
        os.environ["GENESIS__DAV__USERNAME"] = "default"
        os.environ["GENESIS__DAV__PASSWORD"] = "default"

        _wipe(rad_data, config_home)

        with TestClient(app) as client:
            yield client

        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    finally:
        tmp.cleanup()
        for key in (
            "GENESIS__DAV__HOST",
            "GENESIS__DAV__PORT",
            "GENESIS__DAV__USERNAME",
            "GENESIS__DAV__PASSWORD",
            "XDG_DATA_HOME",
            "XDG_STATE_HOME",
            "XDG_CACHE_HOME",
        ):
            os.environ.pop(key, None)
