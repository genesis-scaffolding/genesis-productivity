"""Unit tests for the offline server changes (ADR-060, S1, S2, S3, S5).

Covers client-supplied UIDs and get-or-create on the task and
session creates, the client-supplied start, the 409 mapping for
the task write race, and the replay marker. Backed by the
in-memory mock facade, in the style of
``tests/test_api_focus_sessions.py``.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.mock_caldav import MockCalDAVFacade


def _login(client: TestClient) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_create_task_with_fresh_uid_returns_201_and_stores_it(
    api_server: TestClient,
) -> None:
    token = _login(api_server)
    resp = api_server.post(
        "/api/v1/productivity/tasks",
        json={"uid": "t-abc123", "title": "Offline task"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["uid"] == "t-abc123"

    fetched = api_server.get("/api/v1/productivity/tasks/t-abc123", headers=_auth(token))
    assert fetched.status_code == 200
    assert fetched.json()["title"] == "Offline task"


def test_create_task_with_existing_uid_returns_200_and_creates_nothing(
    api_server: TestClient,
) -> None:
    token = _login(api_server)
    first = api_server.post(
        "/api/v1/productivity/tasks",
        json={"uid": "t-abc123", "title": "Offline task"},
        headers=_auth(token),
    )
    assert first.status_code == 201

    second = api_server.post(
        "/api/v1/productivity/tasks",
        json={"uid": "t-abc123", "title": "Different title"},
        headers=_auth(token),
    )
    assert second.status_code == 200, second.text
    assert second.json()["uid"] == "t-abc123"
    assert second.json()["title"] == "Offline task"

    events = api_server.get("/api/v1/productivity/tasks/t-abc123/events", headers=_auth(token))
    assert events.status_code == 200
    created = [e for e in events.json()["items"] if e["kind"] == "created"]
    assert len(created) == 1


def test_start_session_with_client_uid_and_start(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={
            "uid": "l-abc123",
            "label": "offline work",
            "mode": "countdown",
            "duration_minutes": 25,
            "start": "2026-02-10T09:00:00.000Z",
        },
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["uid"] == "l-abc123"
    assert body["start"].startswith("2026-02-10T09:00:00")
    assert body["due"].startswith("2026-02-10T09:25:00")


def test_start_session_with_existing_uid_returns_200_and_creates_nothing(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, _mock = api_server_with_mock
    token = _login(client)
    first = client.post(
        "/api/v1/productivity/time_log",
        json={"uid": "l-abc123", "label": "work", "mode": "countup"},
        headers=_auth(token),
    )
    assert first.status_code == 201

    second = client.post(
        "/api/v1/productivity/time_log",
        json={"uid": "l-abc123", "label": "work again", "mode": "countup"},
        headers=_auth(token),
    )
    assert second.status_code == 200, second.text
    assert second.json()["uid"] == "l-abc123"
    assert second.json()["label"] == "work"

    active = client.get("/api/v1/productivity/time_log/active", headers=_auth(token))
    assert active.json()["count"] == 1


def test_replayed_start_does_not_notify(api_server_with_mock: tuple[TestClient, MockCalDAVFacade]) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    resp = client.post(
        "/api/v1/productivity/time_log",
        json={"label": "replayed", "mode": "countup", "replay": True},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    assert mock.notify.sends == []


def test_fresh_start_notifies(api_server_with_mock: tuple[TestClient, MockCalDAVFacade]) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    resp = client.post(
        "/api/v1/productivity/time_log",
        json={"label": "live", "mode": "countup"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    assert len(mock.notify.sends) == 1


def test_task_patch_race_is_409_not_500(api_server_with_mock: tuple[TestClient, MockCalDAVFacade], monkeypatch) -> None:
    """The regression test for the 500 (ADR-060 S3).

    The race is forced by making the mock's `update_task` raise
    the same `ETagMismatchError` the CalDAV layer raises on a
    412. Before the fix the route let it escape as a 500.
    """
    from caldav.lib import error as caldav_error

    client, mock = api_server_with_mock
    token = _login(client)
    created = client.post(
        "/api/v1/productivity/tasks",
        json={"title": "Race target"},
        headers=_auth(token),
    )
    assert created.status_code == 201
    uid = created.json()["uid"]

    def racing_update(_uid, _update):
        raise caldav_error.ETagMismatchError(f"ETag mismatch on {uid}")

    monkeypatch.setattr(mock, "update_task", racing_update)
    resp = client.patch(
        f"/api/v1/productivity/tasks/{uid}",
        json={"title": "Edited"},
        headers=_auth(token),
    )
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"] == "Task was modified concurrently"
