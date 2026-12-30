"""Unit tests for the ``/api/v1/productivity/statistics`` endpoint.

Uses the fast ``api_server`` and ``api_server_with_mock`` fixtures
from ``conftest.py``. The endpoint's aggregation logic is
exhaustively covered in ``tests/test_stats.py``; this file covers
wire-shape and auth behaviour.

The ``api_server_with_mock`` fixture exposes the underlying
``MockCalDAVFacade`` so tests can seed time log entries — there is no
``POST /api/v1/productivity/time_log`` endpoint, only the read-only list and
detail endpoints.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

import pytest
from fastapi.testclient import TestClient

from genesis.category.enums import TimeLogCategory
from genesis.entities import (
    TaskCreate,
    TaskStatus,
    TimeLogEntry,
    TimeLogEntryCreate,
    TimeLogMode,
    TimeLogStatus,
)
from tests.mock_caldav import MockCalDAVFacade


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


def _seed_session(
    mock: MockCalDAVFacade,
    *,
    label: str,
    start: datetime,
    duration_minutes: int,
    task_id: str | None = None,
    category: TimeLogCategory = TimeLogCategory.OTHER,
) -> TimeLogEntry:
    return mock.create_time_log_entry(
        TimeLogEntryCreate(
            label=label,
            start=start,
            due=start + timedelta(minutes=duration_minutes),
            status=TimeLogStatus.COMPLETED,
            mode=TimeLogMode.COUNTDOWN,
            task_id=task_id,
            category=category,
        )
    )


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


def test_statistics_requires_bearer_token(api_server: TestClient) -> None:
    resp = api_server.get("/api/v1/productivity/statistics")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Response shape and defaults
# ---------------------------------------------------------------------------


def test_statistics_default_period_is_this_week(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/statistics",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["period"] == "this-week"
    for key in ("kpis", "daily", "by_task", "recent"):
        assert key in body


def test_statistics_with_one_completed_session(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    headers = _auth(token)

    task = mock.create_task(TaskCreate(title="Write spec"))
    # Pin start to today so the session falls in the "this-week" window
    # regardless of when the test runs (a hardcoded date would drift
    # out of the window over time).
    start = datetime.now(UTC).replace(hour=10, minute=0, second=0, microsecond=0)
    _seed_session(
        mock,
        label="Write spec",
        start=start,
        duration_minutes=25,
        task_id=task.uid,
        category=TimeLogCategory.WORK,
    )

    resp = client.get(
        "/api/v1/productivity/statistics?period=this-week",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["kpis"]["session_count"] == 1
    assert body["kpis"]["total_minutes"] == 25.0
    assert body["kpis"]["tasks_touched"] == 1
    assert len(body["by_task"]) == 1
    assert body["by_task"][0]["title"] == "Write spec"
    assert body["by_task"][0]["count"] == 1
    assert body["by_task"][0]["total_seconds"] == 1500.0
    assert len(body["recent"]) == 1
    assert body["recent"][0]["uid"]  # non-empty
    assert body["recent"][0]["label"] == "Write spec"
    assert body["recent"][0]["task_title"] == "Write spec"
    assert body["recent"][0]["mode"] == "countdown"
    assert body["recent"][0]["duration_seconds"] == 1500.0
    # ISO format from UtcDateTime: trailing Z with 3 decimals.
    assert body["recent"][0]["start"].endswith("Z")
    # Category breakdown surfaces the entry's category.
    assert body["kpis"]["minutes_by_category"]["work"] == 25.0
    assert body["kpis"]["minutes_by_category"]["other"] == 0.0
    assert any(b["category"] == "work" and b["total_seconds"] == 1500.0 for b in body["by_category"])
    # Every category is present, with the four unused ones at zero.
    cats = {b["category"] for b in body["by_category"]}
    assert cats == {c.value for c in TimeLogCategory}


# ---------------------------------------------------------------------------
# Period selector
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "period",
    ["today", "this-week", "this-month", "last-30-days", "all-time"],
)
def test_statistics_accepts_each_period_label(api_server: TestClient, period: str) -> None:
    token = _login(api_server)
    resp = api_server.get(
        f"/api/v1/productivity/statistics?period={period}",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["period"] == period


def test_statistics_today_counts_only_todays_sessions(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    today = date.today()
    today_start = datetime.combine(today, time(12), tzinfo=UTC)

    for label, start in (
        ("yesterday", today_start - timedelta(days=1)),
        ("today", today_start),
        ("tomorrow", today_start + timedelta(days=1)),
    ):
        _seed_session(
            mock,
            label=label,
            start=start,
            duration_minutes=25,
        )

    resp = client.get(
        "/api/v1/productivity/statistics?period=today",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["period"] == "today"
    assert body["kpis"]["session_count"] == 1
    assert [session["label"] for session in body["recent"]] == ["today"]


def test_statistics_rejects_unknown_period(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/statistics?period=bogus",
        headers=_auth(token),
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# top_n and recent_limit overrides
# ---------------------------------------------------------------------------


def test_statistics_top_n_caps_by_task(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    base = datetime(2026, 9, 7, 10, 0, tzinfo=UTC)
    for i in range(15):
        task = mock.create_task(TaskCreate(title=f"Task {i}"))
        s = base + timedelta(minutes=i * 30)
        _seed_session(
            mock,
            label=task.title,
            start=s,
            duration_minutes=15,
            task_id=task.uid,
        )

    resp = client.get(
        "/api/v1/productivity/statistics?period=all-time&top_n=3",
        headers=_auth(token),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["by_task"]) == 3


def test_statistics_recent_limit_caps_recent(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    base = datetime(2026, 9, 7, 10, 0, tzinfo=UTC)
    for i in range(25):
        s = base + timedelta(hours=i)
        _seed_session(
            mock,
            label=f"session-{i}",
            start=s,
            duration_minutes=10,
        )

    resp = client.get(
        "/api/v1/productivity/statistics?period=all-time&recent_limit=5",
        headers=_auth(token),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["recent"]) == 5


def test_statistics_top_n_bounds_rejected(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/statistics?top_n=0",
        headers=_auth(token),
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# Empty state
# ---------------------------------------------------------------------------


def test_statistics_empty_when_no_completed_sessions(
    api_server: TestClient,
) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/statistics",
        headers=_auth(token),
    )
    body = resp.json()
    assert body["kpis"]["session_count"] == 0
    assert body["kpis"]["total_minutes"] == 0.0
    assert body["kpis"]["avg_minutes"] == 0.0
    assert body["by_task"] == []
    assert body["recent"] == []
    # Daily still spans the period.
    assert len(body["daily"]) > 0


# ---------------------------------------------------------------------------
# The completed tasks and the recent sessions' categories
# ---------------------------------------------------------------------------


def test_statistics_counts_the_tasks_completed_in_the_period(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """The KPI row's "tasks completed" is the API's own count."""
    client, mock = api_server_with_mock
    token = _login(client)

    done = mock.create_task(TaskCreate(title="Done"))
    done.status = TaskStatus.COMPLETED
    done.completed_at = datetime.now(UTC)
    open_task = mock.create_task(TaskCreate(title="Open"))

    resp = client.get("/api/v1/productivity/statistics?period=this-week", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert resp.json()["tasks_completed"] == 1
    assert open_task.uid not in {done.uid}


def test_statistics_reports_zero_completed_tasks_without_any(
    api_server: TestClient,
) -> None:
    token = _login(api_server)

    resp = api_server.get("/api/v1/productivity/statistics", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    assert resp.json()["tasks_completed"] == 0


def test_statistics_recent_sessions_carry_their_category(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    """Each recent session carries the category it was saved with."""
    client, mock = api_server_with_mock
    token = _login(client)

    start = datetime.now(UTC).replace(hour=9, minute=0, second=0, microsecond=0)
    _seed_session(
        mock,
        label="Morning gym",
        start=start,
        duration_minutes=30,
        category=TimeLogCategory.WORKOUT,
    )

    resp = client.get("/api/v1/productivity/statistics?period=this-week", headers=_auth(token))

    assert resp.status_code == 200, resp.text
    recent = resp.json()["recent"]
    assert len(recent) == 1
    assert recent[0]["category"] == "workout"


# ---------------------------------------------------------------------------
# The window block and the anchors
# ---------------------------------------------------------------------------


def _monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def test_statistics_scorecard_has_the_now_part_and_the_window(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get("/api/v1/productivity/statistics", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    scorecard = resp.json()["scorecard"]
    assert set(scorecard) == {"as_of", "day", "current_week", "rolling", "sleep_nights", "window"}
    assert len(scorecard["sleep_nights"]) == 7
    window = scorecard["window"]
    assert window["kind"] == "week"
    assert window["start"] == _monday_of(date.today()).isoformat()
    assert window["end"] == (_monday_of(date.today()) + timedelta(days=6)).isoformat()
    assert len(window["days"]) == 7
    assert len(window["nights"]) == 7
    assert len(window["buckets"]) == 7
    assert window["buckets"][0]["hour"] is None
    assert "cycle_time" in window and "minutes_by_category" in window
    assert "month" not in scorecard and "life_balance" not in scorecard


def test_statistics_week_anchor_moves_to_its_monday(api_server: TestClient) -> None:
    token = _login(api_server)
    monday = _monday_of(date.today())
    resp = api_server.get(
        f"/api/v1/productivity/statistics?period=this-week&week={monday + timedelta(days=3)}",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    window = resp.json()["scorecard"]["window"]
    assert window["start"] == monday.isoformat()
    assert window["end"] == (monday + timedelta(days=6)).isoformat()
    # The rollup follows the anchored week too.
    assert resp.json()["daily"][0]["day"] == monday.isoformat()


def test_statistics_month_anchor_is_the_calendar_month(api_server: TestClient) -> None:
    token = _login(api_server)
    resp = api_server.get(
        "/api/v1/productivity/statistics?period=this-month&month=2026-12",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    window = resp.json()["scorecard"]["window"]
    assert window["kind"] == "month"
    assert window["start"] == "2026-12-01"
    assert window["end"] == "2026-12-31"
    assert len(window["days"]) == 31
    assert len(window["buckets"]) == 31


def test_statistics_rejects_a_malformed_month_anchor(api_server: TestClient) -> None:
    token = _login(api_server)
    for month in ("2026-13", "December", "2026/12"):
        resp = api_server.get(
            f"/api/v1/productivity/statistics?period=this-month&month={month}",
            headers=_auth(token),
        )
        assert resp.status_code == 422, (month, resp.text)


def test_statistics_today_window_has_24_hourly_buckets(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    today = date.today()
    _seed_session(
        mock,
        label="Morning work",
        start=datetime.combine(today, time(10, 0), tzinfo=UTC),
        duration_minutes=90,
        category=TimeLogCategory.WORK,
    )
    resp = client.get("/api/v1/productivity/statistics?period=today", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    window = resp.json()["scorecard"]["window"]
    assert window["kind"] == "day"
    assert len(window["buckets"]) == 24
    assert [bucket["hour"] for bucket in window["buckets"]] == list(range(24))
    assert window["buckets"][10]["minutes_by_category"]["work"] == 60.0
    assert window["buckets"][11]["minutes_by_category"]["work"] == 30.0
    assert window["buckets"][9]["minutes_by_category"]["work"] == 0.0


def test_statistics_window_days_carry_the_achievement_levels(
    api_server_with_mock: tuple[TestClient, MockCalDAVFacade],
) -> None:
    client, mock = api_server_with_mock
    token = _login(client)
    monday = _monday_of(date.today())
    _seed_session(
        mock,
        label="Deep work",
        start=datetime.combine(monday, time(9, 0), tzinfo=UTC),
        duration_minutes=120,
        category=TimeLogCategory.WORK,
    )
    _seed_session(
        mock,
        label="Gym",
        start=datetime.combine(monday, time(18, 0), tzinfo=UTC),
        duration_minutes=30,
        category=TimeLogCategory.WORKOUT,
    )
    resp = client.get(
        f"/api/v1/productivity/statistics?period=this-week&week={monday}",
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    days = resp.json()["scorecard"]["window"]["days"]
    assert days[0]["day"] == monday.isoformat()
    assert days[0]["work_minutes"] == 120.0
    assert days[0]["work_level"] == "floor"
    assert days[0]["workout_level"] == "met"
    assert days[0]["learning_level"] == "none"
    assert days[0]["sleep_level"] == "short"
    assert days[1]["work_level"] == "missed"
