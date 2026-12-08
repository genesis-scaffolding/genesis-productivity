"""Unit tests for the focus session API endpoints.

Covers start / lodge / stop / discard on the productivity router,
backed by the in-memory mock facade (fast, no Radicale).
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient


def _login(client: TestClient) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def token(api_server: TestClient) -> str:
    return _login(api_server)


def test_start_countdown_session(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countdown", "duration_minutes": 25, "category": "work"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["label"] == "deep work"
    assert body["mode"] == "countdown"
    assert body["status"] == "in-progress"
    assert body["category"] == "work"
    assert body["due"] is not None


def test_start_countup_session(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "open work", "mode": "countup"},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["mode"] == "countup"
    assert body["due"] is None


def test_start_countdown_without_duration_rejected(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "no duration", "mode": "countdown"},
        headers=_auth(token),
    )
    assert resp.status_code == 400


def test_lodge_completed_session(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={
            "label": "morning focus",
            "start": "2026-02-10T09:00:00.000Z",
            "duration_minutes": 25,
            "category": "other",
        },
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["status"] == "completed"
    assert body["mode"] == "countdown"
    assert body["completed_at"] is not None
    assert body["category"] == "other"


def test_lodge_requires_positive_duration(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "bad", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 0},
        headers=_auth(token),
    )
    assert resp.status_code == 422


def test_stop_session_fires_xp(api_server: TestClient, token: str) -> None:
    start = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countdown", "duration_minutes": 25, "category": "work"},
        headers=_auth(token),
    )
    assert start.status_code == 201
    uid = start.json()["uid"]

    stop = api_server.post(f"/api/v1/productivity/time_log/{uid}/stop", json={}, headers=_auth(token))
    assert stop.status_code == 200, stop.text
    body = stop.json()
    assert body["status"] == "completed"
    assert body["completed_at"] is not None

    # The XP event was fired for the stopped session.
    xp = api_server.get("/api/v1/game/character/xp-events", headers=_auth(token))
    assert xp.status_code == 200
    assert any(e.get("source_session_id") == uid for e in xp.json()["items"])


def test_stop_session_accepts_category_override(api_server: TestClient, token: str) -> None:
    start = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "flex", "mode": "countup", "category": "work"},
        headers=_auth(token),
    )
    uid = start.json()["uid"]
    stop = api_server.post(
        f"/api/v1/productivity/time_log/{uid}/stop",
        json={"category": "workout"},
        headers=_auth(token),
    )
    assert stop.status_code == 200
    assert stop.json()["category"] == "workout"


def test_a_stopped_countdown_records_the_elapsed_time(api_server: TestClient, token: str) -> None:
    """The recorded duration is the elapsed time, not the planned one.

    A 25 minute countdown stopped after 3 minutes recorded 25
    minutes: the route wrote the planned end as the actual end.
    """
    start = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countdown", "duration_minutes": 25},
        headers=_auth(token),
    )
    assert start.status_code == 201, start.text
    uid = start.json()["uid"]
    started_at = datetime.fromisoformat(start.json()["start"])
    stopped_at = started_at + timedelta(minutes=3)

    stop = api_server.post(
        f"/api/v1/productivity/time_log/{uid}/stop",
        json={"completed_at": stopped_at.isoformat()},
        headers=_auth(token),
    )

    assert stop.status_code == 200, stop.text
    body = stop.json()
    due = datetime.fromisoformat(body["due"])
    assert due - started_at == timedelta(minutes=3)
    assert datetime.fromisoformat(body["completed_at"]) == stopped_at


def test_stop_completed_session_conflicts(api_server: TestClient, token: str) -> None:
    lodge = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "past", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )
    uid = lodge.json()["uid"]
    stop = api_server.post(f"/api/v1/productivity/time_log/{uid}/stop", json={}, headers=_auth(token))
    assert stop.status_code == 409


def test_stop_missing_session_404(api_server: TestClient, token: str) -> None:
    stop = api_server.post("/api/v1/productivity/time_log/nope123/stop", json={}, headers=_auth(token))
    assert stop.status_code == 404


def test_discard_session(api_server: TestClient, token: str) -> None:
    start = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "throwaway", "mode": "countup"},
        headers=_auth(token),
    )
    uid = start.json()["uid"]
    resp = api_server.delete(f"/api/v1/productivity/time_log/{uid}", headers=_auth(token))
    assert resp.status_code == 204
    gone = api_server.get(f"/api/v1/productivity/time_log/{uid}", headers=_auth(token))
    assert gone.status_code == 404


def test_discard_missing_session_404(api_server: TestClient, token: str) -> None:
    resp = api_server.delete("/api/v1/productivity/time_log/nope123", headers=_auth(token))
    assert resp.status_code == 404


def test_start_with_unknown_task_id_rejected(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "orphan", "mode": "countup", "task_id": "nope123"},
        headers=_auth(token),
    )
    assert resp.status_code == 400
    assert "task_id" in resp.json()["detail"]


def test_lodge_with_unknown_task_id_rejected(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={
            "label": "orphan",
            "start": "2026-02-10T09:00:00.000Z",
            "duration_minutes": 25,
            "task_id": "nope123",
        },
        headers=_auth(token),
    )
    assert resp.status_code == 400


def test_start_with_known_task_id_accepted(api_server: TestClient, token: str) -> None:
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "focus on me"},
        headers=_auth(token),
    ).json()
    resp = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "aligned", "mode": "countup", "task_id": task["uid"]},
        headers=_auth(token),
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["task_id"] == task["uid"]


def test_active_sessions_visible_via_time_log(api_server: TestClient, token: str) -> None:
    api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countdown", "duration_minutes": 25},
        headers=_auth(token),
    )
    api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "done", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )
    resp = api_server.get("/api/v1/productivity/time_log?active_only=true", headers=_auth(token))
    assert resp.status_code == 200
    labels = [e["label"] for e in resp.json()["items"]]
    assert "running" in labels
    assert "done" not in labels


def test_time_log_default_returns_completed_and_in_progress(api_server: TestClient, token: str) -> None:
    """No filters means every entry, not just the completed ones."""
    active = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countup"},
        headers=_auth(token),
    )
    assert active.status_code == 201, active.text
    completed = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "done", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )
    assert completed.status_code == 201, completed.text

    resp = api_server.get("/api/v1/productivity/time_log", headers=_auth(token))
    assert resp.status_code == 200
    items = resp.json()["items"]
    uids = {e["uid"] for e in items}
    assert active.json()["uid"] in uids
    assert completed.json()["uid"] in uids
    assert resp.json()["total"] == 2


def test_time_log_active_only_returns_only_in_progress(api_server: TestClient, token: str) -> None:
    active = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countup"},
        headers=_auth(token),
    )
    completed = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "done", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )

    resp = api_server.get("/api/v1/productivity/time_log?active_only=true", headers=_auth(token))
    assert resp.status_code == 200
    items = resp.json()["items"]
    uids = {e["uid"] for e in items}
    assert uids == {active.json()["uid"]}
    assert all(e["status"] == "in-progress" for e in items)
    assert completed.json()["uid"] not in uids


def test_time_log_status_filter_is_exact_match(api_server: TestClient, token: str) -> None:
    active = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countup"},
        headers=_auth(token),
    )
    completed = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "done", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )

    resp = api_server.get("/api/v1/productivity/time_log?status=completed", headers=_auth(token))
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert {e["uid"] for e in items} == {completed.json()["uid"]}
    assert all(e["status"] == "completed" for e in items)
    assert active.json()["uid"] not in {e["uid"] for e in items}

    resp = api_server.get("/api/v1/productivity/time_log?status=in-progress", headers=_auth(token))
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert {e["uid"] for e in items} == {active.json()["uid"]}
    assert all(e["status"] == "in-progress" for e in items)


# ---------------------------------------------------------------------------
# The active route (the shell clock)
# ---------------------------------------------------------------------------


def test_the_active_route_answers_with_the_running_sessions(api_server: TestClient, token: str) -> None:
    """The clock's route answers with the sessions and their count."""
    resp = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert set(body) == {"sessions", "count"}
    assert body["sessions"] == []
    assert body["count"] == 0


def test_a_session_started_elsewhere_shows_up_in_the_active_route(api_server: TestClient, token: str) -> None:
    """The running session is server state.

    A session started by any client (the CLI, another browser, the
    API itself) is in the active route, because the truth lives in
    the time log and not in the browser.
    """
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Reading", "mode": "countdown", "duration_minutes": 25},
        headers=_auth(token),
    )
    assert started.status_code == 201, started.text

    resp = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["count"] == 1
    session = body["sessions"][0]
    assert session["uid"] == started.json()["uid"]
    assert session["label"] == "Reading"
    assert session["mode"] == "countdown"
    assert session["start"] == started.json()["start"]
    assert session["due"] == started.json()["due"]


def test_the_active_route_leaves_the_completed_sessions_out(api_server: TestClient, token: str) -> None:
    active = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countup"},
        headers=_auth(token),
    )
    completed = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={"label": "done", "start": "2026-02-10T09:00:00.000Z", "duration_minutes": 25},
        headers=_auth(token),
    )

    resp = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["count"] == 1
    assert [session["uid"] for session in body["sessions"]] == [active.json()["uid"]]
    assert completed.json()["uid"] not in {session["uid"] for session in body["sessions"]}


def test_the_active_route_carries_the_aligned_task_title(api_server: TestClient, token: str) -> None:
    """The clock needs one request, so the title travels with it."""
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Write the report"},
        headers=_auth(token),
    ).json()
    api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Report", "mode": "countup", "task_id": task["uid"]},
        headers=_auth(token),
    )

    resp = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    session = resp.json()["sessions"][0]
    assert session["task_id"] == task["uid"]
    assert session["task_title"] == "Write the report"


def test_the_active_route_does_not_read_a_session_whose_uid_is_active(api_server: TestClient, token: str) -> None:
    """The literal path must not be read as a uid (the route order).

    FastAPI matches the routes in declaration order, so a
    ``GET /time_log/active`` declared after ``GET /time_log/{uid}``
    would be a read of the session whose uid is the literal string
    "active".
    """
    resp = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert "sessions" in resp.json()


# ---------------------------------------------------------------------------
# The time log patch
# ---------------------------------------------------------------------------


def test_the_time_log_patch_sets_a_field(api_server: TestClient, token: str) -> None:
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Reading", "mode": "countup"},
        headers=_auth(token),
    )
    uid = started.json()["uid"]

    resp = api_server.patch(
        f"/api/v1/productivity/time_log/{uid}",
        json={"label": "Reading a book", "category": "play"},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["label"] == "Reading a book"
    assert body["category"] == "play"
    # The fields the patch did not mention keep their value.
    assert body["mode"] == "countup"
    assert body["status"] == "in-progress"


def test_the_time_log_patch_clears_a_field(api_server: TestClient, token: str) -> None:
    """An explicit null clears (ADR-038's patch convention)."""
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Write the report"},
        headers=_auth(token),
    ).json()
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Report", "mode": "countup", "task_id": task["uid"]},
        headers=_auth(token),
    )
    uid = started.json()["uid"]

    resp = api_server.patch(
        f"/api/v1/productivity/time_log/{uid}",
        json={"task_id": None},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert resp.json()["task_id"] is None


def test_the_time_log_patch_rejects_an_unknown_key(api_server: TestClient, token: str) -> None:
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Reading", "mode": "countup"},
        headers=_auth(token),
    )

    resp = api_server.patch(
        f"/api/v1/productivity/time_log/{started.json()['uid']}",
        json={"nope": 1},
        headers=_auth(token),
    )

    assert resp.status_code == 422


def test_the_time_log_patch_rejects_a_null_for_a_field_that_cannot_be_empty(api_server: TestClient, token: str) -> None:
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "Reading", "mode": "countup"},
        headers=_auth(token),
    )

    resp = api_server.patch(
        f"/api/v1/productivity/time_log/{started.json()['uid']}",
        json={"label": None},
        headers=_auth(token),
    )

    assert resp.status_code == 422


def test_the_time_log_patch_of_a_missing_session_is_a_404(api_server: TestClient, token: str) -> None:
    resp = api_server.patch(
        "/api/v1/productivity/time_log/nope123",
        json={"label": "Nothing"},
        headers=_auth(token),
    )

    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# The lodge route's complete_task flag
# ---------------------------------------------------------------------------


def test_the_lodge_route_completes_the_aligned_task(api_server: TestClient, token: str) -> None:
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Write the report"},
        headers=_auth(token),
    ).json()

    resp = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={
            "label": "Report",
            "start": "2026-02-10T09:00:00.000Z",
            "duration_minutes": 25,
            "task_id": task["uid"],
            "complete_task": True,
        },
        headers=_auth(token),
    )

    assert resp.status_code == 201, resp.text
    completed = api_server.get(f"/api/v1/productivity/tasks/{task['uid']}", headers=_auth(token))
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"


def test_the_lodge_route_leaves_the_task_open_by_default(api_server: TestClient, token: str) -> None:
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Write the report"},
        headers=_auth(token),
    ).json()

    resp = api_server.post(
        "/api/v1/productivity/time_log/completed",
        json={
            "label": "Report",
            "start": "2026-02-10T09:00:00.000Z",
            "duration_minutes": 25,
            "task_id": task["uid"],
        },
        headers=_auth(token),
    )

    assert resp.status_code == 201, resp.text
    opened = api_server.get(f"/api/v1/productivity/tasks/{task['uid']}", headers=_auth(token))
    assert opened.json()["status"] == "needs-action"


# ---------------------------------------------------------------------------
# The category inference
# ---------------------------------------------------------------------------


def test_the_infer_route_answers_with_the_inferred_category(api_server: TestClient, token: str) -> None:
    """An aligned task means work (the inference's first rule)."""
    task = api_server.post(
        "/api/v1/productivity/tasks",
        json={"title": "Write the report"},
        headers=_auth(token),
    ).json()

    resp = api_server.post(
        "/api/v1/productivity/categories/infer",
        json={"label": "Report", "task_id": task["uid"]},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert resp.json() == {"category": "work"}


def test_the_infer_route_answers_with_null_when_there_is_no_signal(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/categories/infer",
        json={"label": "Zzzz"},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert resp.json() == {"category": None}


def test_the_infer_route_answers_with_the_keyword_category(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/categories/infer",
        json={"label": "Morning gym"},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert resp.json() == {"category": "workout"}


def test_the_infer_route_requires_a_label(api_server: TestClient, token: str) -> None:
    resp = api_server.post(
        "/api/v1/productivity/categories/infer",
        json={"label": ""},
        headers=_auth(token),
    )

    assert resp.status_code == 422


# -----------------------------------------------------------------------------
# Notifications
# -----------------------------------------------------------------------------


def test_starting_a_session_through_the_api_notifies(api_server_with_mock) -> None:
    """The facade owns the side effects of the domain event
    (ADR-040), so the API route notifies without knowing it."""
    client, mock = api_server_with_mock
    token = _login(client)

    resp = client.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countdown", "duration_minutes": 25},
        headers=_auth(token),
    )

    assert resp.status_code == 201, resp.text
    assert mock.notify.sends == [("Focus session started", "deep work", ["hourglass"])]


def test_stopping_a_session_through_the_api_notifies(api_server_with_mock) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    started = client.post(
        "/api/v1/productivity/time_log",
        json={"label": "deep work", "mode": "countdown", "duration_minutes": 25},
        headers=_auth(token),
    )
    uid = started.json()["uid"]
    mock.notify.sends.clear()

    resp = client.post(
        f"/api/v1/productivity/time_log/{uid}/stop",
        json={},
        headers=_auth(token),
    )

    assert resp.status_code == 200, resp.text
    assert mock.notify.sends == [("Focus session finished", "deep work", ["check"])]
