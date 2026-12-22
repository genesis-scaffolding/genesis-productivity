"""Integration tests for the agent API.

These spin up a real Radicale + a FastAPI TestClient that talks to
it via the real ``genesis.api.app``. They cover the full
HTTP-to-storage round trip for projects, tasks, and journals, plus
the auth flow.

Marked ``@pytest.mark.integration`` per project convention.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from .mock_caldav import MockCalDAVFacade


def _login(client: TestClient) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        data={
            "username": "default",
            "password": "test-pw",
            "grant_type": "password",
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


def test_login_success(api_server: TestClient) -> None:
    resp = api_server.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] >= 36000
    assert body["access_token"].count(".") == 2  # header.payload.sig
    assert body["refresh_token"].count(".") == 2


def test_login_unknown_user_rejected(api_server: TestClient) -> None:
    """A username not in the users table returns 401."""
    resp = api_server.post(
        "/api/v1/auth/login",
        data={"username": "ghost", "password": "test-pw", "grant_type": "password"},
    )
    assert resp.status_code == 401


def test_auth_me_returns_subject(api_server: TestClient) -> None:
    """GET /api/v1/auth/me echoes the username embedded in the bearer token."""
    token = _login(api_server)
    resp = api_server.get("/api/v1/auth/me", headers=_auth(token))
    assert resp.status_code == 200
    assert resp.json() == {"username": "default"}


def test_auth_me_requires_bearer(api_server: TestClient) -> None:
    resp = api_server.get("/api/v1/auth/me")
    assert resp.status_code == 401


def test_login_wrong_password_rejected(api_server: TestClient) -> None:
    resp = api_server.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "wrong", "grant_type": "password"},
    )
    assert resp.status_code == 401


def test_productivity_requires_bearer_token(api_server: TestClient) -> None:
    resp = api_server.get("/api/v1/productivity/projects")
    assert resp.status_code == 401


def test_refresh_exchanges_valid_token(api_server: TestClient) -> None:
    login = api_server.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    refresh = login.json()["refresh_token"]
    resp = api_server.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert resp.status_code == 200
    body = resp.json()
    assert body["access_token"].count(".") == 2


def test_refresh_with_access_token_is_rejected(api_server: TestClient) -> None:
    login = api_server.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    access = login.json()["access_token"]
    resp = api_server.post("/api/v1/auth/refresh", json={"refresh_token": access})
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_project_crud_round_trip(api_server_real: TestClient) -> None:
    token = _login(api_server_real)

    created = api_server_real.post(
        "/api/v1/productivity/projects",
        json={"name": "Test Project", "description": "Hello"},
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    project = created.json()
    assert project["uid"]
    assert project["name"] == "Test Project"
    assert project["description"] == "Hello"
    assert project["status"] == "needs-action"
    assert project["created"] is not None

    fetched = api_server_real.get(
        f"/api/v1/productivity/projects/{project['uid']}",
        headers=_auth(token),
    )
    assert fetched.status_code == 200
    assert fetched.json()["uid"] == project["uid"]

    patched = api_server_real.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"status": "in-progress"},
        headers=_auth(token),
    )
    assert patched.status_code == 200
    assert patched.json()["status"] == "in-progress"

    listing = api_server_real.get("/api/v1/productivity/projects", headers=_auth(token))
    uids = [p["uid"] for p in listing.json()["items"]]
    assert project["uid"] in uids

    deleted = api_server_real.delete(
        f"/api/v1/productivity/projects/{project['uid']}",
        headers=_auth(token),
    )
    assert deleted.status_code == 204

    missing = api_server_real.get(
        f"/api/v1/productivity/projects/{project['uid']}",
        headers=_auth(token),
    )
    assert missing.status_code == 404


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_task_create_link_unlink_round_trip(api_server_real: TestClient) -> None:
    token = _login(api_server_real)

    project = api_server_real.post(
        "/api/v1/productivity/projects",
        json={"name": "Container"},
        headers=_auth(token),
    ).json()

    task = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "linked", "project_id": project["uid"]},
        headers=_auth(token),
    ).json()
    assert task["uid"]
    assert task["title"] == "linked"
    assert task["project_id"] == project["uid"]
    assert task["status"] == "needs-action"

    listing = api_server_real.get(
        "/api/v1/productivity/tasks?project_id=" + project["uid"],
        headers=_auth(token),
    ).json()
    assert listing["total"] == 1
    assert listing["items"][0]["uid"] == task["uid"]
    assert listing["items"][0]["project_id"] == project["uid"]

    unlinked = api_server_real.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"project_id": None},
        headers=_auth(token),
    ).json()
    assert unlinked["project_id"] is None


@pytest.mark.integration
def test_task_update_status_to_completed(api_server_real: TestClient) -> None:
    token = _login(api_server_real)
    task = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "to do"},
        headers=_auth(token),
    ).json()

    completed = api_server_real.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"status": "completed"},
        headers=_auth(token),
    ).json()
    assert completed["status"] == "completed"


@pytest.mark.integration
def test_task_update_clear_assigned_date(api_server_real: TestClient) -> None:
    """A null assigned_date clears the date (ADR-038, convention P)."""
    token = _login(api_server_real)
    task = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "dated", "assigned_date": "2026-09-07"},
        headers=_auth(token),
    ).json()
    assert task["assigned_date"] == "2026-09-07"

    # An explicit null clears the date.
    cleared = api_server_real.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"assigned_date": None},
        headers=_auth(token),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["assigned_date"] is None

    # A body that omits the field leaves it alone.
    other = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "other", "assigned_date": "2026-09-08"},
        headers=_auth(token),
    ).json()
    untouched = api_server_real.patch(
        f"/api/v1/productivity/tasks/{other['uid']}",
        json={"title": "renamed"},
        headers=_auth(token),
    )
    assert untouched.status_code == 200, untouched.text
    assert untouched.json()["assigned_date"] == "2026-09-08"

    fetched = api_server_real.get(
        f"/api/v1/productivity/tasks/{task['uid']}",
        headers=_auth(token),
    ).json()
    assert fetched["assigned_date"] is None


@pytest.mark.integration
def test_task_datetime_serializes_as_z_with_3_decimals(api_server_real: TestClient) -> None:
    token = _login(api_server_real)
    # Sub-second precision is dropped on the VTODO boundary (iCal DUE
    # only stores seconds). The wire format always emits
    # ``.mmmZ`` even when the underlying value is whole-second.
    task = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={
            "title": "with deadline",
            "hard_deadline": "2026-09-07T14:30:05Z",
        },
        headers=_auth(token),
    ).json()
    fetched = api_server_real.get(
        f"/api/v1/productivity/tasks/{task['uid']}",
        headers=_auth(token),
    ).json()
    assert fetched["hard_deadline"] == "2026-09-07T14:30:05.000Z"


def test_task_404_on_missing_uid(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/tasks/does-not-exist",
        headers=_auth(token),
    )
    assert resp.status_code == 404


def test_project_cancel_cascades_to_open_tasks(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """PATCH /api/v1/productivity/projects/{uid} with status=canceled cascades
    to every open task on the project; tasks on other projects (or no
    project) are untouched."""
    client, _mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    project = client.post(
        "/api/v1/productivity/projects",
        json={"name": "Doomed"},
        headers=headers,
    ).json()
    t1 = client.post(
        "/api/v1/productivity/tasks",
        json={"title": "linked", "project_id": project["uid"]},
        headers=headers,
    ).json()
    t3 = client.post(
        "/api/v1/productivity/tasks",
        json={"title": "unlinked"},
        headers=headers,
    ).json()

    resp = client.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"status": "canceled"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "canceled"

    after_t1 = client.get(f"/api/v1/productivity/tasks/{t1['uid']}", headers=headers).json()
    assert after_t1["status"] == "canceled"

    listing = client.get("/api/v1/productivity/tasks", headers=headers).json()
    t3_after = next(item for item in listing["items"] if item["uid"] == t3["uid"])
    assert t3_after["status"] == "needs-action"


def _spy_facade_capture(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> list[dict]:
    """Patch the productivity router with a spy facade and return the
    list that records every ``list_tasks`` call.

    The mock backend ignores ``start``/``end``, so the only way to pin
    the server-side range the router asks for is to spy on the facade
    call itself.
    """
    from genesis.api.routers import productivity as _router
    from genesis.users.store import UserStore

    captured: list[dict] = []

    class _SpyCalDAV:
        def list_tasks(self, **kwargs: object) -> list[object]:
            captured.append(kwargs)
            return []

    class _SpyFacade:
        def __init__(self) -> None:
            self.caldav = _SpyCalDAV()

        def shutdown(self) -> None:
            pass

    users_path = tmp_path / "users.yaml"
    UserStore(users_path).add("default", "test-pw")
    monkeypatch.setattr("genesis.users.store._default_store", UserStore(users_path))
    monkeypatch.setattr(_router, "_facade", lambda subject: _SpyFacade())
    return captured


def test_list_tasks_converts_date_query_params_to_datetime(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Regression: ISO date query params must reach the CalDAV facade
    as ``datetime``, not ``str``.

    Without the conversion, caldav's server-side time-range filter
    raises ``AttributeError: 'str' object has no attribute
    'strftime'`` and the request 500s. Pinned by spying on
    ``list_tasks`` directly, since the mock backend ignores
    ``start``/``end`` and therefore would not catch this bug.

    An ``assigned_date`` query sends no server-side range at all (the
    CalDAV time-range never inspects ``X-ASSIGNED-DATE``); a
    ``hard_deadline`` query sends a tz-aware ``datetime`` range.
    """
    from datetime import datetime as _datetime

    from genesis.api.app import app as _app

    captured = _spy_facade_capture(monkeypatch, tmp_path)

    with TestClient(_app) as client:
        token = _login(client)
        headers = _auth(token)

        assigned = client.get(
            "/api/v1/productivity/tasks?assigned_date_start=2026-09-01&assigned_date_end=2026-09-30",
            headers=headers,
        )
        deadline = client.get(
            "/api/v1/productivity/tasks?hard_deadline_start=2026-09-01T00:00:00.000Z&hard_deadline_end=2026-09-30T00:00:00.000Z",
            headers=headers,
        )

    assert assigned.status_code == 200
    assert deadline.status_code == 200
    assert len(captured) == 2

    assigned_call = captured[0]
    assert assigned_call["start"] is None
    assert assigned_call["end"] is None

    deadline_call = captured[1]
    assert isinstance(deadline_call["start"], _datetime)
    assert isinstance(deadline_call["end"], _datetime)
    assert deadline_call["start"].tzinfo is not None
    assert deadline_call["end"].tzinfo is not None


def test_list_tasks_does_not_push_assigned_date_into_the_server_range(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Regression: the ``assigned_date`` window must never become the
    CalDAV server-side range.

    The RFC 4791 time-range never inspects ``X-ASSIGNED-DATE``; a
    task with neither DTSTART nor DUE is matched on its CREATED
    timestamp. Pushing the assigned-date window into the range
    therefore filtered on creation time and dropped every task
    created after 00:00 UTC on its assigned day.
    """
    from genesis.api.app import app as _app

    captured = _spy_facade_capture(monkeypatch, tmp_path)

    with TestClient(_app) as client:
        token = _login(client)
        resp = client.get(
            "/api/v1/productivity/tasks?assigned_date_start=2026-11-01&assigned_date_end=2026-11-07",
            headers=_auth(token),
        )

    assert resp.status_code == 200
    assert len(captured) == 1
    call = captured[0]
    assert call["start"] is None
    assert call["end"] is None


def test_list_tasks_builds_the_server_range_from_the_deadline_window(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """The server-side range comes from the deadline window and is
    widened by one day on each side.

    The client-side filter compares whole calendar days while the
    CalDAV range match is half-open (RFC 4791 9.9), so the range is
    ``[lo - 1 day, hi + 2 days)`` to stay a strict superset.
    """
    from datetime import UTC, datetime

    from genesis.api.app import app as _app

    captured = _spy_facade_capture(monkeypatch, tmp_path)

    with TestClient(_app) as client:
        token = _login(client)
        resp = client.get(
            "/api/v1/productivity/tasks?hard_deadline_start=2026-11-01T00:00:00.000Z&hard_deadline_end=2026-11-07T00:00:00.000Z",
            headers=_auth(token),
        )

    assert resp.status_code == 200
    assert len(captured) == 1
    call = captured[0]
    assert call["start"] == datetime(2026, 10, 31, 0, 0, tzinfo=UTC)
    assert call["end"] == datetime(2026, 11, 9, 0, 0, tzinfo=UTC)
    assert call["start"].tzinfo is not None
    assert call["end"].tzinfo is not None


def test_list_tasks_combines_deadline_and_scheduled_windows_as_a_union(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Two disjoint windows are unioned into one envelope, not
    collapsed onto the first one.

    One CalDAV time-range cannot express a conjunction of per-field
    windows, so the router sends the union envelope as a superset and
    enforces the conjunction client-side.
    """
    from datetime import UTC, datetime

    from genesis.api.app import app as _app

    captured = _spy_facade_capture(monkeypatch, tmp_path)

    with TestClient(_app) as client:
        token = _login(client)
        resp = client.get(
            "/api/v1/productivity/tasks"
            "?hard_deadline_start=2026-11-01T00:00:00.000Z&hard_deadline_end=2026-11-07T00:00:00.000Z"
            "&scheduled_start_start=2026-12-01T00:00:00.000Z&scheduled_start_end=2026-12-05T00:00:00.000Z",
            headers=_auth(token),
        )

    assert resp.status_code == 200
    assert len(captured) == 1
    call = captured[0]
    # The earlier lower bound and the later upper bound win.
    assert call["start"] == datetime(2026, 10, 31, 0, 0, tzinfo=UTC)
    assert call["end"] == datetime(2026, 12, 7, 0, 0, tzinfo=UTC)


def test_list_tasks_combines_assigned_and_deadline_windows_with_and_semantics(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """The three date windows are ANDed client-side.

    Seeded: (a) assigned in the window and due in the window,
    (b) assigned in the window but with no deadline,
    (c) due in the window but assigned outside it. Only (a) comes
    back.
    """
    from datetime import UTC, date, datetime

    from genesis.entities import TaskCreate

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    both = mock.create_task(
        TaskCreate(
            title="assigned and due",
            assigned_date=date(2026, 11, 7),
            hard_deadline=datetime(2026, 11, 10, 12, 0, tzinfo=UTC),
        )
    )
    mock.create_task(
        TaskCreate(
            title="assigned only",
            assigned_date=date(2026, 11, 7),
        )
    )
    mock.create_task(
        TaskCreate(
            title="due only",
            assigned_date=date(2026, 10, 1),
            hard_deadline=datetime(2026, 11, 10, 12, 0, tzinfo=UTC),
        )
    )

    resp = client.get(
        "/api/v1/productivity/tasks"
        "?assigned_date_start=2026-11-01&assigned_date_end=2026-11-07"
        "&hard_deadline_start=2026-11-09T00:00:00.000Z&hard_deadline_end=2026-11-11T00:00:00.000Z",
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert {item["uid"] for item in body["items"]} == {both.uid}
    assert body["total"] == 1


def test_list_tasks_rejects_malformed_date_query_param(
    api_server: TestClient,
) -> None:
    """Boundary check: malformed date input is rejected with 422,
    not silently passed through to crash the CalDAV facade.

    Pydantic parses the date query param on the API edge; bad
    input never reaches the facade.
    """
    token = _login(api_server)

    resp = api_server.get(
        "/api/v1/productivity/tasks?assigned_date_start=not-a-date",
        headers=_auth(token),
    )
    assert resp.status_code == 422

    # Datetime fields reject date-only-ish input. ``hard_deadline_start``
    # expects the wire format ``YYYY-MM-DDTHH:MM:SS.mmmZ``; garbage
    # is a 422.
    resp = api_server.get(
        "/api/v1/productivity/tasks?hard_deadline_start=garbage",
        headers=_auth(token),
    )
    assert resp.status_code == 422


def test_list_tasks_with_datetime_deadline_filter_does_not_500(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """Regression: querying by ``hard_deadline_*`` with a populated
    task must not raise ``TypeError: can't compare datetime.datetime
    to datetime.date``.

    The router's ``in_range`` helper used to coerce the task-side
    field to a ``date`` but pass the query-side datetime through
    unchanged, so the comparison crashed with a 500. The fix
    normalises both sides to ``date`` so calendar-day bounds apply
    uniformly regardless of which field is filtered.
    """
    from datetime import UTC, datetime

    from genesis.entities import TaskCreate

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    mock.create_task(
        TaskCreate(
            title="Ship the thing",
            hard_deadline=datetime(2026, 9, 15, 12, 0, tzinfo=UTC),
        )
    )

    resp = client.get(
        "/api/v1/productivity/tasks?hard_deadline_start=2026-09-01T00:00:00.000Z&hard_deadline_end=2026-09-30T23:59:59.999Z",
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 1
    assert body["items"][0]["title"] == "Ship the thing"


def test_list_tasks_passes_completed_at_params_to_facade(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """The new ``completed_at_start`` / ``completed_at_end`` query
    params must reach the CalDAV facade as tz-aware ``datetime``
    objects. Mirrors the existing date-query-param regression test
    in style.
    """
    from datetime import datetime as _datetime

    from genesis.api.app import app as _app
    from genesis.api.routers import productivity as _router
    from genesis.users.store import UserStore

    captured: list[dict] = []

    class _SpyCalDAV:
        def list_tasks(self, **kwargs: object) -> list[object]:
            captured.append(kwargs)
            return []

    class _SpyFacade:
        def __init__(self) -> None:
            self.caldav = _SpyCalDAV()

        def shutdown(self) -> None:
            pass

    users_path = tmp_path / "users.yaml"
    UserStore(users_path).add("default", "test-pw")
    monkeypatch.setattr("genesis.users.store._default_store", UserStore(users_path))
    monkeypatch.setattr(_router, "_facade", lambda subject: _SpyFacade())

    with TestClient(_app) as client:
        token = client.post(
            "/api/v1/auth/login",
            data={
                "username": "default",
                "password": "test-pw",
                "grant_type": "password",
            },
        ).json()["access_token"]

        resp = client.get(
            "/api/v1/productivity/tasks?completed_at_start=2026-03-01T00:00:00.000Z&completed_at_end=2026-04-01T00:00:00.000Z",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert resp.status_code == 200
    assert len(captured) == 1
    call = captured[0]
    assert isinstance(call["completed_at_start"], _datetime)
    assert isinstance(call["completed_at_end"], _datetime)
    assert call["completed_at_start"].tzinfo is not None
    assert call["completed_at_end"].tzinfo is not None


def test_list_tasks_filters_by_completed_at_range(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """End-to-end through the router: ``completed_at_start`` /
    ``completed_at_end`` filter to tasks with ``completed_at`` in
    window. Two in window, one outside, one uncompleted; only the
    two in window come back.
    """
    from datetime import UTC, datetime

    from genesis.entities import Task, TaskCreate, TaskStatus

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    def _seed(title: str, status: TaskStatus, completed_at: datetime | None) -> str:
        created = mock.create_task(TaskCreate(title=title))
        completed = Task(
            uid=created.uid,
            title=title,
            status=status,
            completed_at=completed_at,
            created=created.created,
            modified=created.modified,
        )
        mock._tasks[created.uid] = completed
        return created.uid

    in_one = _seed(
        "in-one",
        TaskStatus.COMPLETED,
        datetime(2026, 3, 10, 9, 0, tzinfo=UTC),
    )
    in_two = _seed(
        "in-two",
        TaskStatus.COMPLETED,
        datetime(2026, 3, 20, 14, 30, tzinfo=UTC),
    )
    _seed(
        "out",
        TaskStatus.COMPLETED,
        datetime(2026, 5, 1, 12, 0, tzinfo=UTC),
    )
    _seed(
        "uncompleted",
        TaskStatus.NEEDS_ACTION,
        None,
    )

    resp = client.get(
        "/api/v1/productivity/tasks?completed_at_start=2026-03-01T00:00:00.000Z&completed_at_end=2026-04-01T00:00:00.000Z",
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    uids = {item["uid"] for item in body["items"]}
    assert uids == {in_one, in_two}
    assert body["total"] == 2


# ---------------------------------------------------------------------------
# The presence filters of the task list
# ---------------------------------------------------------------------------


def test_list_tasks_filters_by_the_presence_of_a_project(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """``has_project`` asks about the link, not about a value.

    The ``project_id`` filter names one project, so it cannot reach
    the task that was never linked to one: that task is found by the
    absence of the link, not by a project.
    """
    from genesis.entities import ProjectCreate, TaskCreate

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    project = mock.create_project(ProjectCreate(name="Genesis"))
    linked = mock.create_task(TaskCreate(title="linked", project_id=project.uid))
    orphan = mock.create_task(TaskCreate(title="orphan"))

    without = client.get("/api/v1/productivity/tasks?has_project=false", headers=headers)
    assert without.status_code == 200, without.text
    body = without.json()
    assert {item["uid"] for item in body["items"]} == {orphan.uid}
    assert body["total"] == 1

    with_project = client.get("/api/v1/productivity/tasks?has_project=true", headers=headers)
    assert with_project.status_code == 200, with_project.text
    assert {item["uid"] for item in with_project.json()["items"]} == {linked.uid}

    every = client.get("/api/v1/productivity/tasks", headers=headers)
    assert every.status_code == 200, every.text
    assert every.json()["total"] == 2


def test_list_tasks_filters_by_the_presence_of_a_series(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """``has_series`` asks whether the task is an occurrence.

    The ``series_uid`` filter names one series, so it cannot reach
    the ordinary task that belongs to no series at all.
    """
    from genesis.entities import TaskCreate

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    ordinary = mock.create_task(TaskCreate(title="ordinary"))
    created = client.post(
        "/api/v1/productivity/tasks",
        json={
            "title": "Water the plants",
            "assigned_date": "2026-11-21",
            "recurrence": {"frequency": "monthly", "interval": 1, "anchor": "assigned_date"},
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    occurrence_uid = created.json()["uid"]

    without = client.get("/api/v1/productivity/tasks?has_series=false", headers=headers)
    assert without.status_code == 200, without.text
    body = without.json()
    assert {item["uid"] for item in body["items"]} == {ordinary.uid}
    assert body["total"] == 1

    with_series = client.get("/api/v1/productivity/tasks?has_series=true", headers=headers)
    assert with_series.status_code == 200, with_series.text
    items = with_series.json()["items"]
    assert occurrence_uid in {item["uid"] for item in items}
    # Every row of the list is an occurrence of a series.
    assert all(item["recurrence"] is not None for item in items)


def test_the_presence_filters_are_combined_with_the_other_filters(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """The filters are an AND: the status and the presence of a link."""
    from genesis.entities import TaskCreate

    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    open_task = mock.create_task(TaskCreate(title="open"))
    done = client.post(
        "/api/v1/productivity/tasks",
        json={"title": "done", "status": "completed"},
        headers=headers,
    )
    assert done.status_code == 201, done.text

    resp = client.get(
        "/api/v1/productivity/tasks?has_project=false&status=completed",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert {item["uid"] for item in body["items"]} == {done.json()["uid"]}
    assert body["total"] == 1

    # The same filter without the status holds the open task too.
    every = client.get("/api/v1/productivity/tasks?has_project=false", headers=headers)
    assert every.status_code == 200, every.text
    assert {item["uid"] for item in every.json()["items"]} == {open_task.uid, done.json()["uid"]}


def test_list_tasks_rejects_malformed_completed_at_param(
    api_server: TestClient,
) -> None:
    """Bad input is rejected at the API edge with 422, not passed
    through to crash the facade.
    """
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/tasks?completed_at_start=not-a-date",
        headers=_auth(token),
    )
    assert resp.status_code == 422


@pytest.mark.integration
def test_list_tasks_filters_by_completed_at_round_trip(
    api_server_real: TestClient,
) -> None:
    """End-to-end against real Radicale: PATCH to COMPLETED writes
    the iCal COMPLETED property, and the new query params round-trip
    it back through the facade's filter.
    """

    token = _login(api_server_real)
    headers = _auth(token)

    def _create_and_complete(title: str) -> str:
        task = api_server_real.post(
            "/api/v1/productivity/tasks",
            json={"title": title},
            headers=headers,
        ).json()
        # Stamp a known completed_at via the PATCH path by going
        # through update_task, then sleep-free backdating is not
        # possible from the wire. Use the wire "now" value the
        # server writes and query around it.
        api_server_real.patch(
            f"/api/v1/productivity/tasks/{task['uid']}",
            json={"status": "completed"},
            headers=headers,
        )
        return task["uid"]

    in_uid = _create_and_complete("in")
    # The completion happens at wall-clock now; query a window that
    # surrounds it. We can't pick a deterministic date without a
    # wire-side override, so use a very wide window.
    resp = api_server_real.get(
        "/api/v1/productivity/tasks"
        "?status=completed"
        "&completed_at_start=2020-01-01T00:00:00.000Z"
        "&completed_at_end=2099-01-01T00:00:00.000Z",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    uids = {item["uid"] for item in body["items"]}
    assert in_uid in uids

    # And a window that excludes "now" returns no rows for this task.
    resp_empty = api_server_real.get(
        "/api/v1/productivity/tasks?completed_at_start=1970-01-01T00:00:00.000Z&completed_at_end=1970-01-02T00:00:00.000Z",
        headers=headers,
    )
    assert resp_empty.status_code == 200
    assert all(item["uid"] != in_uid for item in resp_empty.json()["items"])


@pytest.mark.integration
def test_list_tasks_assigned_date_window_returns_task_created_today(
    api_server_real: TestClient,
) -> None:
    """Regression: a task assigned today must be returned by the today
    window, even though it was created after 00:00 UTC.

    The CalDAV time-range is a pre-filter: pushing the assigned-date
    window into it made Radicale match the task's CREATED timestamp
    instead, which dropped every task created later that day.
    """
    from datetime import UTC, datetime

    token = _login(api_server_real)
    headers = _auth(token)
    today = datetime.now(UTC).date()

    created = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "assigned today", "assigned_date": today.isoformat()},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    uid = created.json()["uid"]

    resp = api_server_real.get(
        f"/api/v1/productivity/tasks?status=needs-action&assigned_date_start={today}&assigned_date_end={today}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert uid in {item["uid"] for item in body["items"]}


@pytest.mark.integration
def test_list_tasks_assigned_date_window_ignores_creation_time(
    api_server_real: TestClient,
) -> None:
    """The window follows the assignment date, not the creation date.

    The task is assigned yesterday but stored today, so its CREATED
    timestamp is later than its assigned date. It must still be found
    by the yesterday window: the CalDAV time-range must not filter on
    CREATED.
    """
    from datetime import UTC, datetime, timedelta

    token = _login(api_server_real)
    headers = _auth(token)
    today = datetime.now(UTC).date()
    yesterday = today - timedelta(days=1)

    created = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "assigned yesterday", "assigned_date": yesterday.isoformat()},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    uid = created.json()["uid"]

    # The yesterday window holds the task: its assignment date is in
    # the window, its creation date is not.
    resp = api_server_real.get(
        f"/api/v1/productivity/tasks?assigned_date_start={yesterday}&assigned_date_end={yesterday}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert uid in {item["uid"] for item in resp.json()["items"]}

    # A window that spans both days holds it too.
    resp = api_server_real.get(
        f"/api/v1/productivity/tasks?assigned_date_start={yesterday}&assigned_date_end={today}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert uid in {item["uid"] for item in resp.json()["items"]}

    # A window that ends before the assignment date does not hold it,
    # even though the task was created recently.
    older = yesterday - timedelta(days=1)
    resp = api_server_real.get(
        f"/api/v1/productivity/tasks?assigned_date_start={older}&assigned_date_end={older}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert uid not in {item["uid"] for item in resp.json()["items"]}


@pytest.mark.integration
def test_list_tasks_deadline_window_includes_a_deadline_on_the_last_day(
    api_server_real: TestClient,
) -> None:
    """Boundary guard: a task due on the last day of the window, at
    18:00, must be returned.

    Radicale's DUE-only branch matches the deadline against the range
    end, so a range ending at midnight of that day drops the task.
    The server-side range is widened by a day for that reason.
    """
    token = _login(api_server_real)
    headers = _auth(token)

    created = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "due on the last day", "hard_deadline": "2026-11-07T18:00:00Z"},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    uid = created.json()["uid"]

    resp = api_server_real.get(
        "/api/v1/productivity/tasks?hard_deadline_start=2026-11-01T00:00:00.000Z&hard_deadline_end=2026-11-07T00:00:00.000Z",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert uid in {item["uid"] for item in body["items"]}


@pytest.mark.integration
def test_list_tasks_deadline_window_includes_a_deadline_at_the_window_start(
    api_server_real: TestClient,
) -> None:
    """Boundary guard: a task due exactly at the first instant of the
    window must be returned.

    Radicale's DUE-only branch tests ``range_start < due`` strictly,
    so a range starting at the deadline itself drops the task. The
    server-side range starts a day earlier for that reason.
    """
    token = _login(api_server_real)
    headers = _auth(token)

    created = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "due at the window start", "hard_deadline": "2026-11-01T00:00:00Z"},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    uid = created.json()["uid"]

    resp = api_server_real.get(
        "/api/v1/productivity/tasks?hard_deadline_start=2026-11-01T00:00:00.000Z&hard_deadline_end=2026-11-07T00:00:00.000Z",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert uid in {item["uid"] for item in body["items"]}


# ---------------------------------------------------------------------------
# Journals
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_journal_crud_round_trip(api_server_real: TestClient) -> None:
    token = _login(api_server_real)

    created = api_server_real.post(
        "/api/v1/productivity/journals",
        json={
            "type": "misc",
            "date": "2026-09-07",
            "title": "smoke",
            "content": "body",
        },
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    entry = created.json()
    assert entry["uid"]
    assert entry["type"] == "misc"
    assert entry["title"] == "smoke"

    fetched = api_server_real.get(
        f"/api/v1/productivity/journals/{entry['uid']}",
        headers=_auth(token),
    ).json()
    assert fetched["content"] == "body"
    assert fetched["type"] == "misc"

    patched = api_server_real.patch(
        f"/api/v1/productivity/journals/{entry['uid']}",
        json={"title": "renamed"},
        headers=_auth(token),
    ).json()
    assert patched["title"] == "renamed"

    listing = api_server_real.get(
        "/api/v1/productivity/journals",
        headers=_auth(token),
    ).json()
    uids = [j["uid"] for j in listing["items"]]
    assert entry["uid"] in uids

    deleted = api_server_real.delete(
        f"/api/v1/productivity/journals/{entry['uid']}",
        headers=_auth(token),
    )
    assert deleted.status_code == 204


@pytest.mark.integration
def test_journal_with_project_id_creates_footer(api_server_real: TestClient) -> None:
    """Round-trip project_id via the > Project: {name} footer."""
    token = _login(api_server_real)
    project = api_server_real.post(
        "/api/v1/productivity/projects",
        json={"name": "footer-test"},
        headers=_auth(token),
    ).json()

    entry = api_server_real.post(
        "/api/v1/productivity/journals",
        json={
            "type": "project",
            "date": "2026-09-07",
            "content": "work notes",
            "project_id": project["uid"],
        },
        headers=_auth(token),
    ).json()
    assert entry["project_id"] == project["uid"]

    # The body has the footer stripped for the wire response; the
    # stored file keeps it.
    assert "> Project: footer-test" not in entry["content"]

    # And it's recoverable on read.
    fetched = api_server_real.get(
        f"/api/v1/productivity/journals/{entry['uid']}",
        headers=_auth(token),
    ).json()
    assert fetched["project_id"] == project["uid"]


@pytest.mark.integration
def test_journal_clear_project_id_strips_footer(api_server_real: TestClient) -> None:
    token = _login(api_server_real)
    project = api_server_real.post(
        "/api/v1/productivity/projects",
        json={"name": "strip-test"},
        headers=_auth(token),
    ).json()

    entry = api_server_real.post(
        "/api/v1/productivity/journals",
        json={
            "type": "project",
            "date": "2026-09-07",
            "content": "x",
            "project_id": project["uid"],
        },
        headers=_auth(token),
    ).json()

    cleared = api_server_real.patch(
        f"/api/v1/productivity/journals/{entry['uid']}",
        json={"project_id": None},
        headers=_auth(token),
    ).json()
    assert cleared["project_id"] is None


@pytest.mark.integration
def test_journal_task_id_survives_markdown_round_trip(api_server_real: TestClient) -> None:
    """The task link is stored as ``task-id`` in the entry frontmatter."""
    token = _login(api_server_real)
    task = api_server_real.post(
        "/api/v1/productivity/tasks",
        json={"title": "linked-task"},
        headers=_auth(token),
    ).json()

    entry = api_server_real.post(
        "/api/v1/productivity/journals",
        json={
            "type": "task",
            "date": "2026-09-07",
            "title": "notes",
            "content": "task notes",
            "task_id": task["uid"],
        },
        headers=_auth(token),
    ).json()
    assert entry["task_id"] == task["uid"]

    # The markdown file holds the link in the frontmatter.
    journal_dir = Path(os.environ["XDG_DATA_HOME"]) / "genesis" / "journals" / "default"
    raw = (journal_dir / f"{entry['uid']}.md").read_text()
    assert f"task-id: {task['uid']}" in raw
    assert "type: task" in raw

    # And it comes back on read and on the task-filtered list.
    fetched = api_server_real.get(
        f"/api/v1/productivity/journals/{entry['uid']}",
        headers=_auth(token),
    ).json()
    assert fetched["task_id"] == task["uid"]

    listing = api_server_real.get(
        f"/api/v1/productivity/journals?task_id={task['uid']}",
        headers=_auth(token),
    ).json()
    assert listing["total"] == 1
    assert listing["items"][0]["uid"] == entry["uid"]


# ---------------------------------------------------------------------------
# Batch task update (ADR-036)
# ---------------------------------------------------------------------------


def test_task_batch_update_applies_every_item(api_server: TestClient) -> None:
    """One request updates every item and reports no error."""
    token = _login(api_server)
    headers = _auth(token)
    first = api_server.post("/api/v1/productivity/tasks", json={"title": "one"}, headers=headers).json()
    second = api_server.post("/api/v1/productivity/tasks", json={"title": "two"}, headers=headers).json()

    resp = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={
            "items": [
                {"uid": first["uid"], "status": "in-progress"},
                {"uid": second["uid"], "title": "renamed"},
            ]
        },
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["errors"] == []
    assert [item["uid"] for item in body["items"]] == [first["uid"], second["uid"]]
    assert body["items"][0]["status"] == "in-progress"
    assert body["items"][1]["title"] == "renamed"


def test_task_batch_update_stops_at_the_first_failure(api_server: TestClient) -> None:
    """The failing item is reported; the items before it stay applied."""
    token = _login(api_server)
    headers = _auth(token)
    first = api_server.post("/api/v1/productivity/tasks", json={"title": "one"}, headers=headers).json()

    resp = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={
            "items": [
                {"uid": first["uid"], "status": "in-progress"},
                {"uid": "does-not-exist", "status": "in-progress"},
                {"uid": first["uid"], "title": "never applied"},
            ]
        },
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert [item["uid"] for item in body["items"]] == [first["uid"]]
    assert body["errors"] == [{"uid": "does-not-exist", "detail": "Task not found"}]

    # The applied item stays applied, the later one was never touched.
    fetched = api_server.get(f"/api/v1/productivity/tasks/{first['uid']}", headers=headers).json()
    assert fetched["status"] == "in-progress"
    assert fetched["title"] == "one"


def test_task_batch_update_refuses_a_series_owned_field(api_server: TestClient) -> None:
    """The refusal carries the same message the single-item path returns."""
    token = _login(api_server)
    headers = _auth(token)
    created = api_server.post(
        "/api/v1/productivity/tasks",
        json={
            "title": "Pay rent",
            "assigned_date": "2026-11-21",
            "recurrence": {"frequency": "monthly", "interval": 1, "anchor": "assigned_date"},
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    occurrence_uid = created.json()["uid"]

    single = api_server.patch(
        f"/api/v1/productivity/tasks/{occurrence_uid}",
        json={"assigned_date": "2026-12-21"},
        headers=headers,
    )
    assert single.status_code == 409, single.text

    batch = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={"items": [{"uid": occurrence_uid, "assigned_date": "2026-12-21"}]},
        headers=headers,
    )
    assert batch.status_code == 200, batch.text
    body = batch.json()
    assert body["items"] == []
    assert len(body["errors"]) == 1
    assert body["errors"][0]["uid"] == occurrence_uid
    assert body["errors"][0]["detail"] == single.json()["detail"]


def test_task_batch_update_with_no_items(api_server: TestClient) -> None:
    """An empty batch is a no-op."""
    token = _login(api_server)

    resp = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={"items": []},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert resp.json() == {"items": [], "errors": []}


def test_task_batch_update_does_not_change_the_single_item_path(api_server: TestClient) -> None:
    """PATCH /tasks/{uid} keeps its own contract."""
    token = _login(api_server)
    headers = _auth(token)
    task = api_server.post("/api/v1/productivity/tasks", json={"title": "one"}, headers=headers).json()

    resp = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"status": "in-progress"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "in-progress"

    missing = api_server.patch(
        "/api/v1/productivity/tasks/does-not-exist",
        json={"status": "in-progress"},
        headers=headers,
    )
    assert missing.status_code == 404


@pytest.mark.integration
def test_task_batch_update_round_trips_through_radicale(api_server_real: TestClient) -> None:
    """The batch endpoint writes every item to the real storage."""
    token = _login(api_server_real)
    headers = _auth(token)
    uids = []
    for index in range(3):
        created = api_server_real.post(
            "/api/v1/productivity/tasks",
            json={"title": f"batch {index}"},
            headers=headers,
        )
        assert created.status_code == 201, created.text
        uids.append(created.json()["uid"])

    resp = api_server_real.patch(
        "/api/v1/productivity/tasks/batch",
        json={"items": [{"uid": uid, "status": "in-progress"} for uid in uids]},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["errors"] == []
    assert [item["uid"] for item in body["items"]] == uids

    for uid in uids:
        fetched = api_server_real.get(f"/api/v1/productivity/tasks/{uid}", headers=headers).json()
        assert fetched["status"] == "in-progress"


def _track_shutdown(monkeypatch: pytest.MonkeyPatch, modules: list) -> list[str]:
    """Make every module's ``_facade`` record a shutdown of the facade."""
    from genesis.api.routers import productivity as productivity_router

    calls: list[str] = []
    original_facade = productivity_router._facade

    def _tracking_facade(subject: str):
        facade = original_facade(subject)
        original_shutdown = facade.shutdown

        def _shutdown() -> None:
            calls.append("shutdown")
            original_shutdown()

        facade.shutdown = _shutdown  # type: ignore[method-assign]
        return facade

    for module in modules:
        monkeypatch.setattr(module, "_facade", _tracking_facade)
    return calls


@pytest.mark.parametrize(
    ("path", "method"),
    [
        ("/api/v1/productivity/tasks", "GET"),
        ("/api/v1/productivity/contacts", "GET"),
        ("/api/v1/game/character", "GET"),
    ],
)
def test_a_request_does_not_shut_the_facade_down(
    api_server: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    method: str,
) -> None:
    """The cached facade is shared: a request must not stop it.

    Shutting it down stopped the shared Radicale server and the shared
    focus scheduler, and neither was ever restarted, so the focus
    notifications died after the first request, and a contacts or game
    request could kill the API-owned Radicale. Every router shares the
    one cached facade, so no router may shut it down. ADR-036.
    """
    from genesis.api.routers import contacts as contacts_router
    from genesis.api.routers import game as game_router
    from genesis.api.routers import productivity as productivity_router

    calls = _track_shutdown(monkeypatch, [productivity_router, contacts_router, game_router])

    token = _login(api_server)
    resp = api_server.request(method, path, headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert calls == []


def test_a_profile_request_does_not_shut_the_facade_down(
    api_server: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The profile router shares the cached facade too.

    It used to build a facade of its own per request and shut it down
    at the end of the request, which stopped the API-owned Radicale.
    """
    from genesis.api.routers import profile as profile_router

    calls = _track_shutdown(monkeypatch, [profile_router])

    token = _login(api_server)
    resp = api_server.get("/api/v1/profile", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert calls == []


# ---------------------------------------------------------------------------
# The batch delete (the literal path, before the {uid} path)
# ---------------------------------------------------------------------------


def test_batch_delete_removes_several_tasks(api_server: TestClient) -> None:
    token = _login(api_server)
    uids = []
    for index in range(5):
        response = api_server.post(
            "/api/v1/productivity/tasks",
            json={"title": f"Doomed {index}"},
            headers=_auth(token),
        )
        assert response.status_code == 201, response.text
        uids.append(response.json()["uid"])

    response = api_server.request(
        "DELETE",
        "/api/v1/productivity/tasks/batch",
        json={"uids": uids},
        headers=_auth(token),
    )

    assert response.status_code == 204, response.text
    for uid in uids:
        assert api_server.get(f"/api/v1/productivity/tasks/{uid}", headers=_auth(token)).status_code == 404


def test_batch_delete_reports_a_refused_item(api_server: TestClient) -> None:
    token = _login(api_server)
    kept = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Doomed"},
        headers=_auth(token),
    ).json()

    response = api_server.request(
        "DELETE",
        "/api/v1/productivity/tasks/batch",
        json={"uids": [kept["uid"], "no-such-task"]},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    # The valid uid is deleted, the unknown one is refused, and the
    # refusal is reported per item.
    assert body["items"] == [kept["uid"]]
    assert [error["uid"] for error in body["errors"]] == ["no-such-task"]
    assert api_server.get(f"/api/v1/productivity/tasks/{kept['uid']}", headers=_auth(token)).status_code == 404


def test_batch_delete_rejects_an_empty_uid_list(api_server: TestClient) -> None:
    token = _login(api_server)
    response = api_server.request(
        "DELETE",
        "/api/v1/productivity/tasks/batch",
        json={"uids": []},
        headers=_auth(token),
    )
    assert response.status_code == 422, response.text


# ---------------------------------------------------------------------------
# The date-only deadline
# ---------------------------------------------------------------------------


def test_task_create_accepts_a_deadline_date(api_server: TestClient) -> None:
    token = _login(api_server)
    response = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "With a deadline", "hard_deadline_date": "2026-09-05"},
        headers=_auth(token),
    )

    assert response.status_code == 201, response.text
    # The day is snapped to the end of the day, so two tasks with the
    # same calendar date share the same stored value.
    assert response.json()["hard_deadline"] == "2026-09-05T23:59:59.000Z"


def test_task_update_sets_and_clears_a_deadline_date(api_server: TestClient) -> None:
    token = _login(api_server)
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Deadline"},
        headers=_auth(token),
    ).json()

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"hard_deadline_date": "2026-10-01"},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["hard_deadline"] == "2026-10-01T23:59:59.000Z"

    cleared = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"hard_deadline_date": None},
        headers=_auth(token),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["hard_deadline"] is None


def test_task_update_rejects_both_deadline_spellings(api_server: TestClient) -> None:
    token = _login(api_server)
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Deadline"},
        headers=_auth(token),
    ).json()

    response = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"hard_deadline": "2026-10-01T12:00:00.000Z", "hard_deadline_date": "2026-10-01"},
        headers=_auth(token),
    )
    assert response.status_code == 422, response.text


# ---------------------------------------------------------------------------
# The recurrence preview
# ---------------------------------------------------------------------------


def test_recurrence_preview_returns_the_next_occurrence(api_server: TestClient) -> None:
    token = _login(api_server)
    response = api_server.post(
        "/api/v1/productivity/recurrences/preview",
        json={
            "frequency": "monthly",
            "interval": 1,
            "anchor": "assigned_date",
            "anchor_date": "2026-01-31",
            "count": 3,
        },
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["next_occurrence_date"] == "2026-02-28"
    assert body["occurrence_dates"] == ["2026-02-28", "2026-03-31", "2026-04-30"]


# ---------------------------------------------------------------------------
# The project summary
# ---------------------------------------------------------------------------


def test_the_project_summary_answers_with_the_counts_and_the_progress(api_server: TestClient) -> None:
    token = _login(api_server)
    project = api_server.post(
        "/api/v1/productivity/projects",
        json={"name": "A project", "description": "The work"},
        headers=_auth(token),
    ).json()
    first = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "One", "project_id": project["uid"]},
        headers=_auth(token),
    ).json()
    api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Two", "project_id": project["uid"]},
        headers=_auth(token),
    )
    api_server.patch(
        f"/api/v1/productivity/tasks/{first['uid']}",
        json={"status": "completed"},
        headers=_auth(token),
    )

    response = api_server.get(
        f"/api/v1/productivity/projects/{project['uid']}/summary",
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["uid"] == project["uid"]
    assert body["name"] == "A project"
    assert body["description"] == "The work"
    assert body["total_tasks"] == 2
    assert body["completed_tasks"] == 1
    assert body["open_tasks"] == 1
    assert body["canceled_tasks"] == 0
    assert body["progress"] == 0.5


def test_the_project_summary_of_a_project_without_tasks_has_no_progress(api_server: TestClient) -> None:
    token = _login(api_server)
    project = api_server.post(
        "/api/v1/productivity/projects",
        json={"name": "Empty"},
        headers=_auth(token),
    ).json()

    response = api_server.get(
        f"/api/v1/productivity/projects/{project['uid']}/summary",
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total_tasks"] == 0
    assert body["progress"] == 0.0


def test_the_project_summary_of_an_unknown_project_is_a_404(api_server: TestClient) -> None:
    token = _login(api_server)

    response = api_server.get(
        "/api/v1/productivity/projects/p-missing/summary",
        headers=_auth(token),
    )

    assert response.status_code == 404, response.text


# ---------------------------------------------------------------------------
# Tags, backlog and activity events (ADR-047)
# ---------------------------------------------------------------------------


def _create_task(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    response = client.post("/api/v1/productivity/tasks", json={"title": "A task", **fields}, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def _task_uid(client: TestClient, token: str, **fields: object) -> str:
    return str(_create_task(client, token, **fields)["uid"])


def _create_project(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    response = client.post("/api/v1/productivity/projects", json={"name": "A project", **fields}, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def test_post_task_records_a_created_event(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Recorded")

    events = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    assert events.status_code == 200
    body = events.json()
    assert body["total"] == 1
    created = [e for e in body["items"] if e["kind"] == "created"]
    assert len(created) == 1
    assert created[0]["task_id"] == task["uid"]


def test_status_transition_records_status_changed(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Moving")

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"status": "in-progress"},
        headers=_auth(token),
    )
    assert patched.status_code == 200

    events = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    kinds = [e["kind"] for e in events.json()["items"]]
    assert "created" in kinds
    assert "status_changed" in kinds


def test_append_and_read_a_task_event(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Appendable")

    appended = api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "Wrote the migration", "kind": "progress"},
        headers=_auth(token),
    )
    assert appended.status_code == 201, appended.text
    body = appended.json()
    assert body["kind"] == "progress"
    assert body["text"] == "Wrote the migration"
    assert body["task_id"] == task["uid"]

    listed = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    assert listed.status_code == 200
    assert any(e["uid"] == body["uid"] for e in listed.json()["items"])


def test_append_event_to_missing_task_is_404(api_server: TestClient) -> None:
    token = _login(api_server)
    response = api_server.post(
        "/api/v1/productivity/tasks/t-nope123/events",
        json={"text": "hello"},
        headers=_auth(token),
    )
    assert response.status_code == 404


def test_append_event_with_empty_text_is_422(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Empty")
    response = api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": ""},
        headers=_auth(token),
    )
    assert response.status_code == 422


def test_append_event_with_lifecycle_kind_is_422(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Lifecycle")
    response = api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "sneaky", "kind": "created"},
        headers=_auth(token),
    )
    assert response.status_code == 422


def test_project_events_round_trip(api_server: TestClient) -> None:
    token = _login(api_server)
    project = _create_project(api_server, token, name="With events")

    appended = api_server.post(
        f"/api/v1/productivity/projects/{project['uid']}/events",
        json={"text": "Kicked off", "kind": "note"},
        headers=_auth(token),
    )
    assert appended.status_code == 201, appended.text
    assert appended.json()["project_id"] == project["uid"]

    listed = api_server.get(
        f"/api/v1/productivity/projects/{project['uid']}/events",
        headers=_auth(token),
    )
    assert listed.status_code == 200
    kinds = [e["kind"] for e in listed.json()["items"]]
    assert "created" in kinds
    assert "note" in kinds


def test_list_tasks_filters_by_tag(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(api_server, token, title="Tagged", tags=["se", "ready"])
    _create_task(api_server, token, title="Untagged")

    response = api_server.get("/api/v1/productivity/tasks?tag=se", headers=_auth(token))
    assert response.status_code == 200
    items = response.json()["items"]
    assert [t["title"] for t in items] == ["Tagged"]
    # The tags come back alphabetically: the write order is not the
    # API's business (ADR-051).
    assert items[0]["tags"] == ["ready", "se"]


def test_the_tag_filter_is_repeatable_and_means_any_of(api_server: TestClient) -> None:
    """The `tag` filter is repeatable: a task is kept when it carries
    at least one of the tags (ADR-048, ADR-051)."""
    token = _login(api_server)
    _create_task(api_server, token, title="Se", tags=["se"])
    _create_task(api_server, token, title="Ready", tags=["ready"])
    _create_task(api_server, token, title="Planned", tags=["planned"])
    _create_task(api_server, token, title="Untagged")

    response = api_server.get(
        "/api/v1/productivity/tasks?tag=se&tag=ready",
        headers=_auth(token),
    )

    assert response.status_code == 200
    titles = sorted(t["title"] for t in response.json()["items"])
    assert titles == ["Ready", "Se"]


def test_the_tag_filter_is_combined_with_the_other_filters(api_server: TestClient) -> None:
    """The filters combine with an AND between the fields."""
    token = _login(api_server)
    _create_task(api_server, token, title="Open and tagged", tags=["se"])
    _create_task(api_server, token, title="Done and tagged", tags=["se"], status="completed")

    response = api_server.get(
        "/api/v1/productivity/tasks?tag=se&status=needs-action",
        headers=_auth(token),
    )

    assert response.status_code == 200
    assert [t["title"] for t in response.json()["items"]] == ["Open and tagged"]


def test_an_empty_tag_filter_is_no_tag_filter(api_server: TestClient) -> None:
    """An empty tag is no tag: `?tag=` means no tag filter.

    The value is dropped, the way it was dropped before the parameter
    became repeatable. The real server answers the pre-filter "X-TAGS
    contains ''" with a 500, so the empty value must never reach it.
    """
    token = _login(api_server)
    _create_task(api_server, token, title="Tagged", tags=["se"])
    _create_task(api_server, token, title="Untagged")

    response = api_server.get("/api/v1/productivity/tasks?tag=", headers=_auth(token))

    assert response.status_code == 200
    titles = sorted(t["title"] for t in response.json()["items"])
    assert titles == ["Tagged", "Untagged"]


def test_an_empty_tag_does_not_silence_the_other_tags(api_server: TestClient) -> None:
    """An empty tag beside a real one is ignored; the real one
    filters."""
    token = _login(api_server)
    _create_task(api_server, token, title="Tagged", tags=["se"])
    _create_task(api_server, token, title="Untagged")

    response = api_server.get("/api/v1/productivity/tasks?tag=&tag=se", headers=_auth(token))

    assert response.status_code == 200
    assert [t["title"] for t in response.json()["items"]] == ["Tagged"]


def test_the_tags_endpoint_lists_the_tags_in_play(api_server: TestClient) -> None:
    """The vocabulary is the whole user's: the tags of every task,
    with the number of tasks that carry each one (ADR-051)."""
    token = _login(api_server)
    _create_task(api_server, token, title="One", tags=["se", "ready"])
    _create_task(api_server, token, title="Two", tags=["se"])
    _create_task(api_server, token, title="Three")

    response = api_server.get("/api/v1/productivity/tags", headers=_auth(token))

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "total", "offset", "limit"}
    # The count descending, then the tag ascending.
    assert body["items"] == [
        {"tag": "se", "count": 2},
        {"tag": "ready", "count": 1},
    ]
    assert body["total"] == 2


def test_the_tags_endpoint_sorts_by_the_tag(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(api_server, token, title="One", tags=["se", "ready"])

    response = api_server.get("/api/v1/productivity/tags?sort=tag:asc", headers=_auth(token))

    assert response.status_code == 200
    assert [item["tag"] for item in response.json()["items"]] == ["ready", "se"]


def test_the_tags_endpoint_filters_by_the_free_text(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(api_server, token, title="One", tags=["se", "ready"])

    response = api_server.get("/api/v1/productivity/tags?q=rea", headers=_auth(token))

    assert response.status_code == 200
    assert [item["tag"] for item in response.json()["items"]] == ["ready"]


def test_recurrent_task_keeps_its_tags(api_server: TestClient) -> None:
    """A recurrent creation keeps its tags on the first occurrence.

    The recurrence engine builds the first occurrence from the series
    template, and the template owns no tags (ADR-033), so the tags
    ride on the write that applies the status (ADR-047).
    """
    token = _login(api_server)
    created = _create_task(
        api_server,
        token,
        title="Recurring tagged",
        tags=["se", "ready"],
        assigned_date="2026-11-21",
        recurrence={"frequency": "monthly", "interval": 1, "anchor": "assigned_date"},
    )
    assert created["tags"] == ["ready", "se"]

    fetched = api_server.get(f"/api/v1/productivity/tasks/{created['uid']}", headers=_auth(token))
    assert fetched.status_code == 200
    assert fetched.json()["tags"] == ["ready", "se"]

    listing = api_server.get("/api/v1/productivity/tasks?tag=se", headers=_auth(token))
    assert listing.status_code == 200
    assert [t["uid"] for t in listing.json()["items"]] == [created["uid"]]


def test_a_tag_with_a_comma_is_rejected(api_server: TestClient) -> None:
    """The comma separates the tags in the storage encoding, so a tag
    that carries one is refused instead of being split in two
    (ADR-047)."""
    token = _login(api_server)

    created = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Bad tag", "tags": ["se,ready"]},
        headers=_auth(token),
    )
    assert created.status_code == 422
    assert "comma" in created.text

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{_create_task(api_server, token, title='Patchable')['uid']}",
        json={"tags": ["se,ready"]},
        headers=_auth(token),
    )
    assert patched.status_code == 422
    assert "comma" in patched.text

    project = api_server.post(
        "/api/v1/productivity/projects",
        json={"name": "Bad tag", "tags": ["se,ready"]},
        headers=_auth(token),
    )
    assert project.status_code == 422
    assert "comma" in project.text


def test_a_backlog_state_with_a_comma_is_rejected(api_server: TestClient) -> None:
    """The backlog states ride in the same comma-separated encoding,
    so a state that carries a comma is refused (ADR-047)."""
    token = _login(api_server)

    created = api_server.post(
        "/api/v1/productivity/projects",
        json={"name": "SE backlog", "backlog": {"type": "se", "states": ["ready,doing"]}},
        headers=_auth(token),
    )
    assert created.status_code == 422
    assert "comma" in created.text


def test_list_projects_filters_by_is_backlog(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_project(
        api_server,
        token,
        name="SE backlog",
        backlog={"type": "se", "states": ["ready", "doing"]},
    )
    _create_project(api_server, token, name="Ordinary")

    response = api_server.get("/api/v1/productivity/projects?is_backlog=true", headers=_auth(token))
    assert response.status_code == 200
    items = response.json()["items"]
    assert [p["name"] for p in items] == ["SE backlog"]
    assert items[0]["backlog"] == {"type": "se", "states": ["ready", "doing"]}


def test_list_projects_filters_by_backlog_type(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_project(
        api_server,
        token,
        name="SE backlog",
        backlog={"type": "se", "states": ["ready", "doing"]},
    )
    _create_project(
        api_server,
        token,
        name="Content backlog",
        backlog={"type": "cc", "states": ["draft"]},
    )
    _create_project(api_server, token, name="Ordinary")

    response = api_server.get("/api/v1/productivity/projects?backlog_type=se", headers=_auth(token))
    assert response.status_code == 200
    items = response.json()["items"]
    assert [p["name"] for p in items] == ["SE backlog"]

    response = api_server.get("/api/v1/productivity/projects?backlog_type=cc", headers=_auth(token))
    assert response.status_code == 200
    assert [p["name"] for p in response.json()["items"]] == ["Content backlog"]

    response = api_server.get("/api/v1/productivity/projects?backlog_type=nope", headers=_auth(token))
    assert response.status_code == 200
    assert response.json()["items"] == []


def test_patch_tags_on_task_and_project(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Patchable")
    project = _create_project(api_server, token, name="Patchable project")

    patched_task = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"tags": ["in-review"]},
        headers=_auth(token),
    )
    assert patched_task.status_code == 200
    assert patched_task.json()["tags"] == ["in-review"]

    cleared_task = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"tags": []},
        headers=_auth(token),
    )
    assert cleared_task.json()["tags"] == []

    patched_project = api_server.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"tags": ["backlog"]},
        headers=_auth(token),
    )
    assert patched_project.status_code == 200
    assert patched_project.json()["tags"] == ["backlog"]


def test_project_batch_update_applies_every_item(api_server: TestClient) -> None:
    """One request updates every project and reports no error."""
    token = _login(api_server)
    headers = _auth(token)
    first = _create_project(api_server, token, name="One")
    second = _create_project(api_server, token, name="Two")

    response = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={
            "items": [
                {"uid": first["uid"], "status": "in-progress"},
                {"uid": second["uid"], "name": "Renamed"},
            ]
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["errors"] == []
    assert [item["uid"] for item in body["items"]] == [first["uid"], second["uid"]]
    assert body["items"][0]["status"] == "in-progress"
    assert body["items"][1]["name"] == "Renamed"


def test_project_batch_update_stops_at_the_first_failure(api_server: TestClient) -> None:
    """The failing item is reported; the items before it stay applied."""
    token = _login(api_server)
    headers = _auth(token)
    first = _create_project(api_server, token, name="One")

    response = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={
            "items": [
                {"uid": first["uid"], "status": "in-progress"},
                {"uid": "does-not-exist", "status": "in-progress"},
                {"uid": first["uid"], "name": "never applied"},
            ]
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["uid"] for item in body["items"]] == [first["uid"]]
    assert body["errors"] == [{"uid": "does-not-exist", "detail": "Project not found"}]

    # The applied item stays applied, the later one was never touched.
    fetched = api_server.get(f"/api/v1/productivity/projects/{first['uid']}", headers=headers).json()
    assert fetched["status"] == "in-progress"
    assert fetched["name"] == "One"


def test_project_batch_update_of_a_missing_project_is_reported(api_server: TestClient) -> None:
    """A project that is not there is refused, and the batch says so."""
    token = _login(api_server)

    response = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={"items": [{"uid": "does-not-exist", "status": "completed"}]},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["items"] == []
    assert body["errors"] == [{"uid": "does-not-exist", "detail": "Project not found"}]


def test_project_batch_update_with_no_items(api_server: TestClient) -> None:
    """An empty batch is a no-op."""
    token = _login(api_server)

    response = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={"items": []},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"items": [], "errors": []}


def test_null_backlog_clears_the_designation(api_server: TestClient) -> None:
    token = _login(api_server)
    project = _create_project(
        api_server,
        token,
        name="Temporary backlog",
        backlog={"type": "se", "states": []},
    )

    cleared = api_server.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"backlog": None},
        headers=_auth(token),
    )
    assert cleared.status_code == 200
    assert cleared.json()["backlog"] is None


# ---------------------------------------------------------------------------
# Integration: tags and activity events against a real Radicale
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_tag_filter_round_trips_through_real_radicale(api_server_real: TestClient) -> None:
    """The X-TAGS contains push-filter and the client-side exact match
    work against a real server, including components that carry no
    X-TAGS property at all."""
    token = _login(api_server_real)

    tagged = _create_task(api_server_real, token, title="Tagged task", tags=["se", "ready"])
    untagged = _create_task(api_server_real, token, title="Untagged task")

    listing = api_server_real.get("/api/v1/productivity/tasks?tag=se", headers=_auth(token))
    assert listing.status_code == 200, listing.text
    titles = [t["title"] for t in listing.json()["items"]]
    assert "Tagged task" in titles
    assert "Untagged task" not in titles

    fetched = api_server_real.get(
        f"/api/v1/productivity/tasks/{tagged['uid']}",
        headers=_auth(token),
    )
    assert fetched.status_code == 200
    assert fetched.json()["tags"] == ["ready", "se"]

    assert untagged["uid"]


@pytest.mark.integration
def test_an_empty_tag_filter_does_not_crash_the_real_radicale(api_server_real: TestClient) -> None:
    """The real server answers the pre-filter "X-TAGS contains ''"
    with a 500, so an empty tag must never reach it.

    The mock backend cannot see this: it answers an empty tag with
    zero rows, a different wrong answer. Only the real server shows
    the crash, so the twin of the API test lives here.
    """
    token = _login(api_server_real)
    _create_task(api_server_real, token, title="Tagged task", tags=["se"])
    _create_task(api_server_real, token, title="Untagged task")

    listing = api_server_real.get("/api/v1/productivity/tasks?tag=", headers=_auth(token))
    assert listing.status_code == 200, listing.text
    titles = [t["title"] for t in listing.json()["items"]]
    assert "Tagged task" in titles
    assert "Untagged task" in titles

    # An empty tag beside a real one is ignored; the real one filters.
    filtered = api_server_real.get("/api/v1/productivity/tasks?tag=&tag=se", headers=_auth(token))
    assert filtered.status_code == 200, filtered.text
    filtered_titles = [t["title"] for t in filtered.json()["items"]]
    assert "Tagged task" in filtered_titles
    assert "Untagged task" not in filtered_titles


@pytest.mark.integration
def test_recurrent_task_keeps_its_tags_through_real_radicale(api_server_real: TestClient) -> None:
    """The tags of a recurrent creation land on the first occurrence
    and the tag filter finds it, against a real server (ADR-047)."""
    token = _login(api_server_real)

    created = _create_task(
        api_server_real,
        token,
        title="Recurring tagged",
        tags=["se", "ready"],
        assigned_date="2026-11-21",
        recurrence={"frequency": "monthly", "interval": 1, "anchor": "assigned_date"},
    )
    assert created["tags"] == ["ready", "se"]

    fetched = api_server_real.get(
        f"/api/v1/productivity/tasks/{created['uid']}",
        headers=_auth(token),
    )
    assert fetched.status_code == 200
    assert fetched.json()["tags"] == ["ready", "se"]

    listing = api_server_real.get("/api/v1/productivity/tasks?tag=se", headers=_auth(token))
    assert listing.status_code == 200, listing.text
    assert created["uid"] in [t["uid"] for t in listing.json()["items"]]


@pytest.mark.integration
def test_activity_events_round_trip_through_real_radicale(api_server_real: TestClient) -> None:
    """The activity collection is MKCALENDARed lazily, the created
    event is recorded, and a manual append reads back. Ordering is
    pinned by giving the two events explicit, distinct timestamps.
    """
    from datetime import UTC, datetime, timedelta

    from genesis.entities import ActivityEventCreate, ActivityEventKind

    token = _login(api_server_real)

    task = _create_task(api_server_real, token, title="Recorded task")
    task_uid = str(task["uid"])

    # Append manual events with explicit timestamps ahead of the
    # created event (which is recorded at the wall clock), so the
    # newest-first order of the log is pinned.
    from genesis.core.facade import Facade

    real_facade = Facade("default")
    base = datetime.now(UTC) + timedelta(minutes=1)
    real_facade.caldav.create_activity_event(
        ActivityEventCreate(
            kind=ActivityEventKind.NOTE,
            text="Decision made",
            task_id=task_uid,
            occurred_at=base,
        )
    )
    real_facade.caldav.create_activity_event(
        ActivityEventCreate(
            kind=ActivityEventKind.NOTE,
            text="A later note",
            task_id=task_uid,
            occurred_at=base + timedelta(minutes=1),
        )
    )

    listed = api_server_real.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    assert listed.status_code == 200, listed.text
    items = listed.json()["items"]
    assert len(items) == 3
    # Newest first: the two notes, then the automatic created record.
    assert [e["kind"] for e in items] == ["note", "note", "created"]
    assert [e["text"] for e in items] == [
        "A later note",
        "Decision made",
        "Task created: Recorded task",
    ]


@pytest.mark.integration
def test_the_events_of_one_second_keep_their_order(api_server_real: TestClient) -> None:
    """The log's order survives the server's second precision.

    iCalendar stores DTSTART at second precision, so two events of
    the same second tie on it. The moment rides at full precision
    too, and the order is built on that (ADR-047).
    """
    from datetime import UTC, datetime, timedelta

    from genesis.core.facade import Facade
    from genesis.entities import ActivityEventCreate, ActivityEventKind

    token = _login(api_server_real)
    task = _create_task(api_server_real, token, title="Ordered task")
    task_uid = str(task["uid"])

    real_facade = Facade("default")
    base = datetime.now(UTC) + timedelta(minutes=2)
    real_facade.caldav.create_activity_event(
        ActivityEventCreate(
            kind=ActivityEventKind.NOTE,
            text="First of the pair",
            task_id=task_uid,
            occurred_at=base,
        )
    )
    real_facade.caldav.create_activity_event(
        ActivityEventCreate(
            kind=ActivityEventKind.NOTE,
            text="Second of the pair",
            task_id=task_uid,
            occurred_at=base + timedelta(milliseconds=1),
        )
    )

    listed = api_server_real.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    assert listed.status_code == 200, listed.text
    texts = [e["text"] for e in listed.json()["items"]]
    # The two events share their second: the order is the one they
    # were recorded in, not the one their uids happen to have.
    assert texts.index("Second of the pair") < texts.index("First of the pair")


# ---------------------------------------------------------------------------
# The creation is not a transition (ADR-047)
# ---------------------------------------------------------------------------


def _events_of(client: TestClient, token: str, uid: str, kind: str = "tasks") -> list[dict]:
    response = client.get(f"/api/v1/productivity/{kind}/{uid}/events", headers=_auth(token))
    assert response.status_code == 200, response.text
    return list(response.json()["items"])


def _xp_events(client: TestClient, token: str) -> list[dict]:
    response = client.get("/api/v1/game/character/xp-events", headers=_auth(token))
    assert response.status_code == 200, response.text
    return list(response.json()["items"])


def test_a_task_created_completed_earns_no_xp(api_server: TestClient) -> None:
    """The creation is not a completion: it earns no XP.

    The XP belongs to the transition of a task that exists (ADR-040,
    ADR-047).
    """
    token = _login(api_server)
    task = _create_task(api_server, token, title="Born done", status="completed")

    assert task["status"] == "completed"
    assert _xp_events(api_server, token) == []


def test_a_task_created_with_a_status_records_only_the_creation(api_server: TestClient) -> None:
    """The log records what happened: a creation, not a transition."""
    token = _login(api_server)
    task = _create_task(api_server, token, title="Born in progress", status="in-progress")

    kinds = [e["kind"] for e in _events_of(api_server, token, str(task["uid"]))]
    assert kinds == ["created"]


def test_the_recurrent_create_path_records_the_same_events(api_server: TestClient) -> None:
    """The recurrence path behaves like the plain one."""
    token = _login(api_server)
    created = api_server.post(
        "/api/v1/productivity/tasks",
        json={
            "title": "Rent",
            "assigned_date": "2026-11-21",
            "status": "in-progress",
            "recurrence": {"frequency": "monthly", "interval": 1, "anchor": "assigned_date"},
        },
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["status"] == "in-progress"

    kinds = [e["kind"] for e in _events_of(api_server, token, str(body["uid"]))]
    assert kinds == ["created"]
    assert _xp_events(api_server, token) == []


def test_a_project_created_with_a_status_records_only_the_creation(api_server: TestClient) -> None:
    token = _login(api_server)
    project = _create_project(api_server, token, name="Born done", status="completed")

    assert project["status"] == "completed"
    kinds = [e["kind"] for e in _events_of(api_server, token, str(project["uid"]), kind="projects")]
    assert kinds == ["created"]


def test_the_completion_of_an_existing_task_earns_xp(api_server: TestClient) -> None:
    """The XP stays where it belongs: on the transition."""
    token = _login(api_server)
    task = _create_task(api_server, token, title="Finished later")

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"status": "completed"},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text

    events = _xp_events(api_server, token)
    assert len(events) == 1


def test_the_completed_project_cascade_records_the_task_transitions(api_server: TestClient) -> None:
    """The cascade is part of the write, so the tasks get their event."""
    token = _login(api_server)
    project = _create_project(api_server, token, name="Closed")
    task = _create_task(api_server, token, title="Doomed", project_id=project["uid"])

    patched = api_server.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"status": "completed"},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text

    kinds = [e["kind"] for e in _events_of(api_server, token, str(task["uid"]))]
    assert kinds == ["status_changed", "created"]


def test_starting_a_session_records_the_task_transition(api_server: TestClient) -> None:
    """The task the session is aligned to moves to IN_PROGRESS, and
    the log says so."""
    token = _login(api_server)
    task = _create_task(api_server, token, title="Worked on")

    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countup", "task_id": task["uid"]},
        headers=_auth(token),
    )
    assert started.status_code == 201, started.text

    kinds = [e["kind"] for e in _events_of(api_server, token, str(task["uid"]))]
    assert kinds == ["status_changed", "created"]


# ---------------------------------------------------------------------------
# The event body and the event list (ADR-047, ADR-038)
# ---------------------------------------------------------------------------


def test_an_event_with_whitespace_text_is_422(api_server: TestClient) -> None:
    """A record of nothing is no record."""
    token = _login(api_server)
    task = _create_task(api_server, token, title="Blank")

    response = api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "   "},
        headers=_auth(token),
    )
    assert response.status_code == 422


def test_an_event_text_is_trimmed(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Trimmed")

    response = api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "  wrote the migration  "},
        headers=_auth(token),
    )
    assert response.status_code == 201, response.text
    assert response.json()["text"] == "wrote the migration"


def test_the_event_list_filters_by_text(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Searchable")
    api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "wrote the migration"},
        headers=_auth(token),
    )
    api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "read the ADR"},
        headers=_auth(token),
    )

    response = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events?q=migration",
        headers=_auth(token),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["text"] == "wrote the migration"


def test_the_event_list_sorts_by_the_requested_field(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Sortable")
    api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "second"},
        headers=_auth(token),
    )
    api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "first"},
        headers=_auth(token),
    )

    response = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events?sort=text:asc",
        headers=_auth(token),
    )
    assert response.status_code == 200, response.text
    texts = [e["text"] for e in response.json()["items"]]
    assert texts == sorted(texts)


def test_the_event_list_is_newest_first_by_default(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(api_server, token, title="Ordered")
    api_server.post(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        json={"text": "later"},
        headers=_auth(token),
    )

    response = api_server.get(
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        headers=_auth(token),
    )
    assert response.status_code == 200, response.text
    texts = [e["text"] for e in response.json()["items"]]
    assert texts == ["later", "Task created: Ordered"]
