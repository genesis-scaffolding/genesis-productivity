"""Task CRUD operations for CalDAVFacade with shadow VEVENT maintenance.

Tasks are stored as VTODOs in the tasks collection. When a task has
scheduled_start set, a linked VEVENT is maintained in the events
collection (same UID, DTSTART from scheduled_start, DTEND computed from
scheduled_duration with a 30-minute default). The shadow is what makes
time-blocked tasks render as appointments in off-the-shelf CalDAV clients.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING

from caldav.lib.error import NotFoundError

from ..entities import (
    Event,
    EventStatus,
    Task,
    TaskCreate,
    TaskStatus,
    TaskUpdate,
)
from .constants import DEFAULT_SHADOW_DURATION_MINUTES
from .ical import (
    calendar_component,
    event_to_ical,
    new_uid,
    now_utc,
    parse_calendar,
    tags_to_ical,
    task_from_ical,
    task_to_ical,
)
from .listing_cache import cached_list_per_item
from .objects import CalDAVObject

if TYPE_CHECKING:
    from icalendar import Component

    from .facade import CalDAVFacade


# -----------------------------------------------------------------------------
# icalendar populate helpers
# -----------------------------------------------------------------------------


def populate_task(component: Component, task: Task) -> None:
    """Apply task fields to an existing icalendar Component in place.

    DTSTAMP, CREATED, and LAST-MODIFIED are intentionally not managed here;
    the CalDAV server is responsible for setting them on PUT.
    """

    def set_or_delete(key: str, value: object) -> None:
        if key in component:
            del component[key]
        if value is not None:
            component.add(key, value)

    set_or_delete("uid", task.uid)
    set_or_delete("summary", task.title)
    set_or_delete("status", task.status.value)
    set_or_delete("description", task.description)
    set_or_delete("due", task.hard_deadline)
    set_or_delete("x-assigned-date", task.assigned_date)
    set_or_delete("dtstart", task.scheduled_start)
    set_or_delete("x-scheduled-duration", task.scheduled_duration)
    set_or_delete("priority", task.priority)
    set_or_delete("x-project-id", task.project_id)
    if task.recurrence_series_uid:
        set_or_delete("x-recurrence-series-id", task.recurrence_series_uid)
    if task.recurrence_occurrence:
        set_or_delete("x-recurrence-occurrence", task.recurrence_occurrence)
    if task.recurrence_index is not None:
        set_or_delete("x-recurrence-index", task.recurrence_index)
    set_or_delete("x-tags", tags_to_ical(task.tags) or None)
    if task.status == TaskStatus.COMPLETED:
        set_or_delete("completed", task.completed_at or now_utc())
    else:
        set_or_delete("completed", None)


def _populate_shadow(component: Component, shadow: Event) -> None:
    """Apply shadow event fields to an existing icalendar Component in place.

    DTSTAMP, CREATED, and LAST-MODIFIED are intentionally not managed here.
    """

    def set_or_delete(key: str, value: object) -> None:
        if key in component:
            del component[key]
        if value is not None:
            component.add(key, value)

    set_or_delete("uid", shadow.uid)
    set_or_delete("summary", shadow.summary)
    set_or_delete("dtstart", shadow.start)
    set_or_delete("dtend", shadow.end)
    set_or_delete("status", shadow.status.value)
    set_or_delete("location", shadow.location)
    set_or_delete("description", shadow.description)
    set_or_delete("x-task-id", shadow.task_id)


# -----------------------------------------------------------------------------
# Calendar accessors
# -----------------------------------------------------------------------------


def _get_tasks_calendar(facade: CalDAVFacade):
    return facade._get_calendar(facade.TASKS_COLLECTION)


def _get_events_calendar(facade: CalDAVFacade):
    return facade._get_calendar(facade.EVENTS_COLLECTION)


def _try_load_event(facade: CalDAVFacade, uid: str):
    """Return the event object for uid in the events calendar, or None."""
    return facade.load_object(facade.EVENTS_COLLECTION, uid)


# -----------------------------------------------------------------------------
# Public CRUD
# -----------------------------------------------------------------------------


def create_task(facade: CalDAVFacade, data: TaskCreate) -> Task:
    """Create a new task. If scheduled_start is set, the matching shadow
    VEVENT is also created in the events collection.

    A client-supplied ``uid`` (ADR-060 S1) makes the create
    get-or-create: an existing task under that UID is returned
    unchanged, so a replayed create does not duplicate the task.
    """
    if data.uid is not None:
        existing = get_task(facade, data.uid)
        if existing is not None:
            return existing
    now = now_utc()
    task = Task(
        uid=data.uid or new_uid("t"),
        title=data.title,
        description=data.description,
        hard_deadline=data.hard_deadline,
        assigned_date=data.assigned_date,
        scheduled_start=data.scheduled_start,
        scheduled_duration=data.scheduled_duration,
        priority=data.priority,
        status=TaskStatus.NEEDS_ACTION,
        project_id=data.project_id,
        tags=list(data.tags),
        created=now,
        modified=now,
    )

    _get_tasks_calendar(facade).add_todo(task_to_ical(task))
    reconcile_shadow(facade, task)
    return task


def get_task(facade: CalDAVFacade, uid: str) -> Task | None:
    """Get a task by UID, or None if not found."""
    obj = facade.load_object(facade.TASKS_COLLECTION, uid)
    if obj is None:
        return None
    try:
        return task_from_ical(obj.component)
    except Exception:
        return None


def _in_completed_window(
    task: Task,
    start: datetime | None,
    end: datetime | None,
) -> bool:
    """Return True iff task.completed_at is set and falls in [start, end).

    Half-open interval matches the existing facade convention.
    """
    completed = task.completed_at
    if completed is None:
        return False
    if start is not None and completed < start:
        return False
    if end is not None and completed >= end:
        return False
    return True


def list_tasks(
    facade: CalDAVFacade,
    project_id: str | None = None,
    status: TaskStatus | None = None,
    search: str | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    completed_at_start: datetime | None = None,
    completed_at_end: datetime | None = None,
    series_uid: str | None = None,
    tags: list[str] | None = None,
    sort_by: list[str] | None = None,
    sort_order: str = "asc",
) -> list[Task]:
    """List tasks with optional filters using server-side calendar-query
    (RFC 4791 REPORT) where possible.

    Filters applied server-side:
        - project_id -> X-PROJECT-ID exact match
        - series_uid -> X-RECURRENCE-SERIES-ID exact match (ADR-033)
        - status     -> STATUS exact match
        - search     -> SUMMARY substring match
        - start/end  -> VTODO time-range (RFC 4791 §9.9). The range is
          matched against the *component's* time span, not against one
          chosen property: the DTSTART+DUE span when both are present,
          otherwise the DUE instant, otherwise COMPLETED, otherwise
          CREATED (matched as ``[created, +inf)``). It is therefore a
          PRE-FILTER, never a per-property filter: custom properties
          such as ``X-ASSIGNED-DATE`` are never inspected, and one
          range cannot express a conjunction of per-field windows. The
          caller must apply the exact per-field predicate client-side
          (e.g. ``task.scheduled_start in [start, end)``).

    Filters applied client-side:
        - completed_at_start/completed_at_end -> tasks whose
          ``completed_at`` is set and falls in
          ``[completed_at_start, completed_at_end)``. RFC 4791 §9.9
          does not include the COMPLETED property in the time-range
          match, so this filter cannot be pushed server-side. When
          either bound is set, ``status=COMPLETED`` is also pushed to
          the REPORT to bound the candidate set, regardless of the
          caller's ``status`` argument (only COMPLETED tasks have a
          non-null ``completed_at``).
        - tags -> the tasks whose ``tags`` carry one of the tags by
          exact match. The X-TAGS property holds a comma-separated
          list, so the server-side ``contains`` filter is a pre-filter
          (a tag that is a substring of another tag matches it); the
          exact match is applied client-side here. The
          push-then-verify pattern is the completed-at window's. The
          server cannot express "contains any of these", so the
          pre-filter is pushed only when there is one tag; with
          several tags the exact match is verified on the client
          alone. An empty tag is no tag: it is dropped here, because
          the server answers "X-TAGS contains ''" with a 500.

    DESCRIPTION substring search is not exposed; see list_events.

    ``include_completed=True`` is set because the previous full-collection
    walk returned both active and completed tasks.
    """
    completed_window = completed_at_start is not None or completed_at_end is not None
    effective_status = TaskStatus.COMPLETED if completed_window else status

    # An empty tag is no tag at all. The value is dropped here, so
    # the pre-filter never asks the server for "X-TAGS contains ''",
    # which it answers with a 500.
    wanted_tags = [tag for tag in (tags or []) if tag]

    def _fetch() -> list[Task]:
        cal = _get_tasks_calendar(facade)
        searcher = cal.searcher(
            todo=True,
            include_completed=True,
            start=start,
            end=end,
        )
        if project_id is not None:
            searcher.add_property_filter("X-PROJECT-ID", project_id, operator="==")
        if series_uid is not None:
            searcher.add_property_filter("X-RECURRENCE-SERIES-ID", series_uid, operator="==")
        if effective_status is not None:
            searcher.add_property_filter("STATUS", effective_status.value, operator="==")
        if search:
            searcher.add_property_filter("SUMMARY", search, operator="contains")
        if len(wanted_tags) == 1:
            searcher.add_property_filter("X-TAGS", wanted_tags[0], operator="contains")

        fetched: list[Task] = []
        for obj in searcher.search():
            try:
                component = obj.icalendar_component
            except NotFoundError:
                continue
            if component.name != "VTODO":
                continue
            try:
                fetched.append(task_from_ical(component))
            except Exception:
                continue
        return fetched

    if (
        project_id is None
        and series_uid is None
        and effective_status is None
        and not search
        and not wanted_tags
        and start is None
        and end is None
    ):
        # The unfiltered listing is the whole collection; serve it
        # from the per-item etag cache (listing_cache) so one write
        # costs one refetch instead of the whole REPORT plus parse.
        # Falls back to the whole-collection cache when the depth-1
        # etag probe is unavailable.
        def _load_item(href: str) -> Task | None:
            response = _get_tasks_calendar(facade).client.request(href)
            if response.status >= 400:
                return None
            calendar_doc = parse_calendar(response.raw)
            if calendar_doc is None:
                return None
            component = calendar_component(calendar_doc)
            if component is None or component.name != "VTODO":
                return None
            try:
                return task_from_ical(component)
            except Exception:
                return None

        def _seed() -> list[tuple[str, Task]]:
            # One whole-collection REPORT, as _fetch, but keeping
            # the href of each parsed object so the per-item cache
            # can be seeded from it on a cold fill instead of one
            # direct GET per member. Skips unparseable objects
            # exactly as _fetch does.
            cal = _get_tasks_calendar(facade)
            searcher = cal.searcher(
                todo=True,
                include_completed=True,
            )
            pairs: list[tuple[str, Task]] = []
            for obj in searcher.search():
                try:
                    component = obj.icalendar_component
                except NotFoundError:
                    continue
                if component.name != "VTODO":
                    continue
                try:
                    pairs.append((str(obj.url), task_from_ical(component)))
                except Exception:
                    continue
            return pairs

        tasks = list(cached_list_per_item(facade, facade.TASKS_COLLECTION, _fetch, _load_item, seed=_seed))
    else:
        tasks = _fetch()

    if completed_window:
        tasks = [t for t in tasks if _in_completed_window(t, completed_at_start, completed_at_end)]

    if wanted_tags:
        wanted = set(wanted_tags)
        tasks = [t for t in tasks if wanted & set(t.tags)]

    if sort_by:
        for key in reversed(sort_by):
            tasks.sort(
                key=lambda t, k=key: getattr(t, k, "") or "",
                reverse=(sort_order == "desc"),
            )
    else:
        # Default: stable order by (created, uid) so callers get a
        # deterministic result that does not shift across renders when
        # the underlying collection is updated. Radicale's PROPFIND
        # returns items in a non-deterministic order that depends on
        # file write order, which causes data_editor row indices to
        # drift between renders.
        tasks.sort(key=lambda t: (t.created, t.uid))
    return tasks


def update_task(
    facade: CalDAVFacade,
    uid: str,
    data: TaskUpdate,
    *,
    obj: CalDAVObject | None = None,
) -> Task | None:
    """Update an existing task.

    Loads the task, mutates the icalendar component in place, and saves.
    Does NOT delete-then-recreate. The shadow VEVENT is reconciled after
    the task write so the calendar state matches the task state.

    ``obj`` is an already-loaded task object. Passing it in lets a
    caller that has read the task avoid a second lookup (ADR-036).
    """
    if obj is None:
        obj = facade.load_object(facade.TASKS_COLLECTION, uid)
    if obj is None:
        return None

    try:
        task = task_from_ical(obj.component)
    except Exception:
        return None

    apply_task_update(task, data)

    populate_task(obj.component, task)
    obj.save()
    reconcile_shadow(facade, task)
    return task


def delete_task(facade: CalDAVFacade, uid: str, *, obj: CalDAVObject | None = None) -> bool:
    """Delete a task and its shadow VEVENT.

    ``obj`` is an already-loaded task object; see :func:`update_task`.
    """
    if obj is None:
        obj = facade.load_object(facade.TASKS_COLLECTION, uid)
    if obj is None:
        return False

    delete_shadow(facade, uid)

    obj.delete()
    return True


# -----------------------------------------------------------------------------
# Shadow maintenance
# -----------------------------------------------------------------------------


def reconcile_shadow(facade: CalDAVFacade, task: Task) -> None:
    """Create, update, or delete the shadow VEVENT to match the task."""
    if task.scheduled_start is None:
        delete_shadow(facade, task.uid)
        return

    duration = task.scheduled_duration if task.scheduled_duration is not None else DEFAULT_SHADOW_DURATION_MINUTES
    shadow_event = Event(
        uid=task.uid,
        summary=task.title,
        start=task.scheduled_start,
        end=task.scheduled_start + timedelta(minutes=duration),
        status=EventStatus.CONFIRMED,
        task_id=task.uid,
        modified=task.modified,
    )

    existing = _try_load_event(facade, task.uid)
    if existing is not None:
        _populate_shadow(existing.component, shadow_event)
        existing.save()
    else:
        _get_events_calendar(facade).save_event(event_to_ical(shadow_event))


def delete_shadow(facade: CalDAVFacade, uid: str) -> None:
    """Delete the shadow VEVENT of a task, if it has one.

    Used when a task is deleted or when a future occurrence is
    cancelled: the calendar appointment goes away, the task record
    stays.
    """
    shadow = _try_load_event(facade, uid)
    if shadow is not None:
        try:
            shadow.delete()
        except Exception:
            pass


def apply_task_update(task: Task, data: TaskUpdate) -> Task:
    """Apply a :class:`TaskUpdate` to a task entity, in place.

    The entity is mutated and returned. ``clear_*`` flags win over a
    value supplied in the same call. Completing a task stamps
    ``completed_at``; leaving the completed state clears it.
    """
    update_data = data.model_dump(exclude_unset=True)
    clear_scheduled = update_data.pop("clear_scheduled_start", False)
    clear_project = update_data.pop("clear_project_id", False)
    clear_assigned = update_data.pop("clear_assigned_date", False)

    for key, value in update_data.items():
        setattr(task, key, value)

    if clear_scheduled:
        task.scheduled_start = None
    if clear_project:
        task.project_id = None
    if clear_assigned:
        task.assigned_date = None

    if update_data.get("status") == TaskStatus.COMPLETED and task.completed_at is None:
        task.completed_at = now_utc()
    elif "status" in update_data and task.status != TaskStatus.COMPLETED and task.completed_at is not None:
        task.completed_at = None

    task.modified = now_utc()
    return task


# -----------------------------------------------------------------------------
# Cross-module helpers
# -----------------------------------------------------------------------------


def _clear_project_id_on_tasks(facade: CalDAVFacade, project_uid: str) -> None:
    """Clear project_id on every task that references project_uid.

    Called by projects.delete_project when a project is removed.
    """
    for task in list_tasks(facade, project_id=project_uid):
        task.project_id = None
        task.modified = now_utc()
        obj = facade.load_object(facade.TASKS_COLLECTION, task.uid)
        if obj is None:
            continue
        populate_task(obj.component, task)
        try:
            obj.save()
        except Exception:
            continue
