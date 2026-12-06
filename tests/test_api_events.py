"""Unit tests for the calendar event endpoint.

Drives the FastAPI :class:`TestClient` through the standard
``api_server`` fixture (mock-backed, no real Radicale). The events
are the shadow events of the tasks with a ``scheduled_start``, which
is how the calendar gets its rows.

The window is half-open: ``[start, end)``. An event that ends exactly
at the window's start is outside it, and so is an event that starts
exactly at the window's end.
"""

from __future__ import annotations

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def authed_client(api_server: TestClient) -> Generator[TestClient, None, None]:
    """Yield a TestClient with a valid bearer token."""
    response = api_server.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    api_server.headers["Authorization"] = f"Bearer {token}"
    yield api_server


def _schedule_task(
    client: TestClient,
    *,
    title: str,
    start: str,
    duration: int = 60,
    description: str | None = None,
) -> dict[str, object]:
    """Create a task with a scheduled start; it owns a shadow event."""
    body: dict[str, object] = {
        "title": title,
        "scheduled_start": start,
        "duration_minutes": duration,
    }
    if description is not None:
        body["description"] = description
    response = client.post("/api/v1/productivity/tasks", json=body)
    assert response.status_code == 201, response.text
    return response.json()


# =============================================================================
# The envelope and the convention
# =============================================================================


class TestEventEnvelope:
    def test_the_list_answers_with_the_envelope(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Standup", start="2026-09-07T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events")

        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"items", "total", "offset", "limit"}
        assert body["total"] == 1
        assert body["limit"] == 50
        assert body["offset"] == 0

    def test_the_event_carries_every_field(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Standup", start="2026-09-07T09:00:00Z")

        item = authed_client.get("/api/v1/productivity/events").json()["items"][0]

        for key in (
            "uid",
            "summary",
            "start",
            "end",
            "location",
            "description",
            "status",
            "task_id",
            "created",
            "modified",
        ):
            assert key in item, f"missing key: {key}"
        assert item["summary"] == "Standup"
        assert item["status"] == "confirmed"
        assert item["start"].startswith("2026-09-07T09:00:00")

    def test_the_route_requires_auth(self, api_server: TestClient) -> None:
        api_server.headers.pop("Authorization", None)

        response = api_server.get("/api/v1/productivity/events")

        assert response.status_code == 401


# =============================================================================
# The window
# =============================================================================


class TestEventWindow:
    def test_the_window_keeps_the_events_inside_it(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Inside", start="2026-09-09T09:00:00Z")
        _schedule_task(authed_client, title="Outside", start="2026-10-01T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events?start=2026-09-07T00:00:00Z&end=2026-09-14T00:00:00Z")

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 1
        assert body["items"][0]["summary"] == "Inside"

    def test_the_window_is_half_open(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Edge", start="2026-09-14T00:00:00Z")

        response = authed_client.get("/api/v1/productivity/events?start=2026-09-07T00:00:00Z&end=2026-09-14T00:00:00Z")

        assert response.status_code == 200
        assert response.json()["total"] == 0

    def test_an_event_that_ends_before_the_window_is_outside_it(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Early", start="2026-09-06T09:00:00Z", duration=30)

        response = authed_client.get("/api/v1/productivity/events?start=2026-09-07T00:00:00Z&end=2026-09-14T00:00:00Z")

        assert response.status_code == 200
        assert response.json()["total"] == 0

    def test_an_event_that_spans_the_window_is_inside_it(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Long", start="2026-09-06T09:00:00Z", duration=60 * 24 * 3)

        response = authed_client.get("/api/v1/productivity/events?start=2026-09-07T00:00:00Z&end=2026-09-14T00:00:00Z")

        assert response.status_code == 200
        assert response.json()["total"] == 1

    def test_no_window_means_every_event(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="One", start="2026-09-07T09:00:00Z")
        _schedule_task(authed_client, title="Two", start="2027-01-04T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events")

        assert response.status_code == 200
        assert response.json()["total"] == 2


# =============================================================================
# The filters and the sort
# =============================================================================


class TestEventFilters:
    def test_the_free_text_filter_matches_the_summary(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Standup", start="2026-09-07T09:00:00Z")
        _schedule_task(authed_client, title="Review", start="2026-09-08T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events?q=standup")

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 1
        assert body["items"][0]["summary"] == "Standup"

    def test_the_free_text_filter_matches_nothing_when_it_matches_nothing(self, authed_client: TestClient) -> None:
        _schedule_task(
            authed_client,
            title="Meeting",
            start="2026-09-07T09:00:00Z",
            description="the budget review",
        )

        response = authed_client.get("/api/v1/productivity/events?q=zzz")

        assert response.status_code == 200
        assert response.json()["total"] == 0

    def test_the_status_filter_keeps_the_matching_events(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Standup", start="2026-09-07T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events?status=confirmed")

        assert response.status_code == 200
        assert response.json()["total"] == 1

        response = authed_client.get("/api/v1/productivity/events?status=canceled")

        assert response.status_code == 200
        assert response.json()["total"] == 0

    def test_the_default_sort_is_the_start(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Third", start="2026-09-09T09:00:00Z")
        _schedule_task(authed_client, title="First", start="2026-09-07T09:00:00Z")
        _schedule_task(authed_client, title="Second", start="2026-09-08T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events")

        assert response.status_code == 200
        summaries = [item["summary"] for item in response.json()["items"]]
        assert summaries == ["First", "Second", "Third"]

    def test_the_sort_parameter_is_honoured(self, authed_client: TestClient) -> None:
        _schedule_task(authed_client, title="Beta", start="2026-09-09T09:00:00Z")
        _schedule_task(authed_client, title="Alpha", start="2026-09-07T09:00:00Z")

        response = authed_client.get("/api/v1/productivity/events?sort=summary:asc")

        assert response.status_code == 200
        summaries = [item["summary"] for item in response.json()["items"]]
        assert summaries == ["Alpha", "Beta"]

    def test_an_unknown_sort_field_is_a_422(self, authed_client: TestClient) -> None:
        response = authed_client.get("/api/v1/productivity/events?sort=nope")

        assert response.status_code == 422

    def test_the_page_is_the_slice_of_the_whole(self, authed_client: TestClient) -> None:
        for index in range(3):
            _schedule_task(
                authed_client,
                title=f"Event {index}",
                start=f"2026-09-0{index + 7}T09:00:00Z",
            )

        response = authed_client.get("/api/v1/productivity/events?limit=2&offset=1")

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 3
        assert len(body["items"]) == 2
        assert body["items"][0]["summary"] == "Event 1"
