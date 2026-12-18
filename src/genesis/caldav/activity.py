"""Activity event CRUD operations for CalDAVFacade.

An activity event is a VEVENT stored in the activity collection. They
are immutable facts about what happened to a task or a project:
creation, status transitions, and caller-appended progress or notes.
See ADR-048; the pattern mirrors the XP events of ADR-026.

Events are append-only: there is no update and no delete. Reads
support server-side filters by ``X-TASK-ID``, ``X-PROJECT-ID`` and
``X-KIND`` (all exact match). Range filters on ``DTSTART``
(``occurred_at``).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING

from caldav.lib import error as caldav_error

from ..entities import ActivityEvent, ActivityEventCreate, ActivityEventKind
from .ical import activity_event_from_ical, activity_event_to_ical, new_uid, now_utc

if TYPE_CHECKING:
    from .facade import CalDAVFacade


def _get_calendar(facade: CalDAVFacade):
    return facade._get_calendar(facade.ACTIVITY_COLLECTION)


def create_activity_event(facade: CalDAVFacade, data: ActivityEventCreate) -> ActivityEvent:
    """Create a new activity event.

    Exactly one of ``task_id`` / ``project_id`` is set by the caller;
    this layer does not validate the FK (the facade entry point that
    records manual events does).

    The moment of the event is carried twice: DTSTART holds it at
    the second precision iCalendar stores, and ``X-OCCURRED-AT``
    holds it at full precision. The full-precision property is what
    the order is built on, so two events recorded in the same second
    keep the order they were recorded in. The one-millisecond nudge
    past ``now`` keeps a recorded event strictly after its creation.
    """
    now = now_utc()
    occurred_at = data.occurred_at if data.occurred_at is not None else now + timedelta(milliseconds=1)
    event = ActivityEvent(
        uid=new_uid("a"),
        kind=data.kind,
        text=data.text,
        task_id=data.task_id,
        project_id=data.project_id,
        occurred_at=occurred_at,
        created=now,
    )
    _get_calendar(facade).save_event(activity_event_to_ical(event))
    return event


def get_activity_event(facade: CalDAVFacade, uid: str) -> ActivityEvent | None:
    """Get an activity event by UID, or None if not found."""
    obj = facade.load_object(facade.ACTIVITY_COLLECTION, uid)
    if obj is None:
        return None
    try:
        return activity_event_from_ical(obj.component)
    except Exception:
        return None


def list_activity_events(
    facade: CalDAVFacade,
    *,
    task_id: str | None = None,
    project_id: str | None = None,
    kind: ActivityEventKind | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    sort_by: list[str] | None = None,
    sort_order: str = "desc",
) -> list[ActivityEvent]:
    """List activity events with optional server-side filters.

    ``since`` / ``until`` filter on ``DTSTART`` (the event's
    ``occurred_at``). All other filters are exact-match on the
    custom X- properties. Default sort: newest first.
    """
    cal = _get_calendar(facade)
    searcher = cal.searcher(event=True, start=since, end=until)
    if task_id is not None:
        searcher.add_property_filter("X-TASK-ID", task_id, operator="==")
    if project_id is not None:
        searcher.add_property_filter("X-PROJECT-ID", project_id, operator="==")
    if kind is not None:
        searcher.add_property_filter("X-KIND", kind.value, operator="==")

    try:
        objects = searcher.search()
    except caldav_error.NotFoundError:
        # The collection does not exist on the server yet: a fresh
        # user has no activity events. Treat as an empty result so the
        # caller renders the empty state instead of crashing.
        return []

    events: list[ActivityEvent] = []
    for obj in objects:
        try:
            component = obj.icalendar_component
        except Exception:
            continue
        if component.name != "VEVENT":
            continue
        try:
            event = activity_event_from_ical(component)
        except Exception:
            continue
        events.append(event)

    if sort_by:
        for key in reversed(sort_by):
            events.sort(
                key=lambda e, k=key: getattr(e, k, "") or "",
                reverse=(sort_order == "desc"),
            )
    else:
        # Newest first. The moment carries its full precision (the
        # X-OCCURRED-AT property), so the order is the order the
        # events were recorded in; the uid breaks a tie.
        events.sort(key=lambda e: (e.occurred_at, e.uid), reverse=True)
    return events
