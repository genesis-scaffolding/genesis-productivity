"""Time log entry CRUD operations for CalDAVFacade.

A TimeLogEntry is a VTODO stored in the time_log collection. The same
collection holds both active focus sessions (STATUS != COMPLETED) and
completed historical records (STATUS == COMPLETED). See ADR-014.

Stop flow uses ``stop_time_log_entry`` which mutates the VTODO in place
and PUTs with If-Match so a concurrent stop on another device 412s
cleanly. Discard is a hard DELETE with no audit trail.
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Literal

from caldav.lib import error as caldav_error
from caldav.lib.error import NotFoundError

from ..category.enums import TimeLogCategory
from ..core.focus import session_end
from ..entities import (
    TimeLogEntry,
    TimeLogEntryCreate,
    TimeLogEntryUpdate,
    TimeLogStatus,
)
from ..tz import to_utc_optional
from .ical import (
    calendar_component,
    new_uid,
    now_utc,
    parse_calendar,
    time_log_from_ical,
    time_log_to_ical,
)
from .listing_cache import cached_list_per_item

if TYPE_CHECKING:
    from icalendar import Component

    from .facade import CalDAVFacade


def _populate(component: Component, entry: TimeLogEntry) -> None:
    """Apply TimeLogEntry fields to an existing icalendar Component in place.

    DTSTAMP, CREATED, and LAST-MODIFIED are intentionally not managed here;
    the CalDAV server is responsible for setting them on PUT.
    """

    def set_or_delete(key: str, value: object) -> None:
        if key in component:
            del component[key]
        if value is not None:
            component.add(key, value)

    set_or_delete("uid", entry.uid)
    set_or_delete("summary", entry.label)
    set_or_delete("dtstart", entry.start)
    set_or_delete("due", entry.due)
    set_or_delete("completed", entry.completed_at)
    set_or_delete("status", entry.status.value)
    set_or_delete("x-mode", entry.mode.value)
    set_or_delete("x-task-id", entry.task_id)
    set_or_delete("x-category", entry.category.value)
    set_or_delete("x-last-milestone-minutes", entry.last_milestone_minutes or None)
    set_or_delete("description", entry.description)


def _get_calendar(facade: CalDAVFacade):
    return facade._get_calendar(facade.TIME_LOG_COLLECTION)


def create_time_log_entry(facade: CalDAVFacade, data: TimeLogEntryCreate) -> TimeLogEntry:
    """Create a new time log entry (typically a new focus session).

    ``completed_at`` is taken from ``data`` (defaulting to None for
    active sessions) so retrospective-log callers can submit a
    session that is already finished.

    A client-supplied ``uid`` (ADR-060 S1) makes the create
    get-or-create: an existing entry under that UID is returned
    unchanged, so a replayed start does not duplicate the session.
    """
    if data.uid is not None:
        existing = get_time_log_entry(facade, data.uid)
        if existing is not None:
            return existing
    now = now_utc()
    entry = TimeLogEntry(
        uid=data.uid or new_uid("l"),
        label=data.label,
        start=data.start,
        due=data.due,
        completed_at=data.completed_at,
        status=data.status,
        mode=data.mode,
        task_id=data.task_id,
        category=data.category,
        description=data.description,
        created=now,
        modified=now,
    )
    _get_calendar(facade).save_todo(time_log_to_ical(entry))
    return entry


def get_time_log_entry(facade: CalDAVFacade, uid: str) -> TimeLogEntry | None:
    """Get a time log entry by UID, or None if not found."""
    obj = facade.load_object(facade.TIME_LOG_COLLECTION, uid)
    if obj is None:
        return None
    try:
        return time_log_from_ical(obj.component)
    except Exception:
        return None


def list_time_log(
    facade: CalDAVFacade,
    task_id: str | None = None,
    status: TimeLogStatus | None = None,
    active_only: bool = False,
    sort_by: list[str] | None = None,
    sort_order: str = "asc",
    scope: Literal["all", "completed"] = "completed",
) -> list[TimeLogEntry]:
    """List time log entries.

    Default: completed historical records (STATUS == COMPLETED), newest
    first. Use ``active_only=True`` to get in-progress focus sessions
    (``STATUS != COMPLETED``). ``status`` filters to an exact status
    value when set; ``active_only`` and ``status`` are mutually exclusive.

    ``scope="all"`` lifts the default completed-only filter and returns
    every entry, completed and active alike. Filter precedence is
    ``status`` (exact match) > ``active_only`` (non-completed) >
    ``scope`` (all vs completed only).

    Filter applied server-side:
        - task_id -> X-TASK-ID exact match

    Time log entries have no SUMMARY in the searchable sense for our
    use cases, so no ``search`` parameter.
    """
    if active_only and status is not None:
        raise ValueError("active_only and status are mutually exclusive")

    def _fetch() -> list[TimeLogEntry]:
        cal = _get_calendar(facade)
        searcher = cal.searcher(todo=True, include_completed=True)
        if task_id is not None:
            searcher.add_property_filter("X-TASK-ID", task_id, operator="==")
        if status is not None:
            searcher.add_property_filter("STATUS", status.value, operator="==")

        fetched: list[TimeLogEntry] = []
        for obj in searcher.search():
            try:
                component = obj.icalendar_component
            except NotFoundError:
                continue
            if component.name != "VTODO":
                continue
            try:
                fetched.append(time_log_from_ical(component))
            except Exception:
                continue
        return fetched

    if task_id is None and status is None:
        # The unfiltered listing is the whole collection; serve it
        # from the per-item etag cache (listing_cache) so one write
        # costs one refetch instead of the whole REPORT plus parse.
        # Falls back to the whole-collection cache when the depth-1
        # etag probe is unavailable. The active_only / scope
        # predicates and the sort below are applied on the copy,
        # exactly as list_tasks applies its client-side filters
        # after its cached fetch. Calls with a server-side filter
        # (task_id, status) bypass the cache.
        def _load_item(href: str) -> TimeLogEntry | None:
            response = _get_calendar(facade).client.request(href)
            if response.status >= 400:
                return None
            calendar_doc = parse_calendar(response.raw)
            if calendar_doc is None:
                return None
            component = calendar_component(calendar_doc)
            if component is None or component.name != "VTODO":
                return None
            try:
                return time_log_from_ical(component)
            except Exception:
                return None

        def _seed() -> list[tuple[str, TimeLogEntry]]:
            # One whole-collection REPORT, as _fetch, but keeping
            # the href of each parsed object so the per-item cache
            # can be seeded from it on a cold fill instead of one
            # direct GET per member. Skips unparseable objects
            # exactly as _fetch does.
            cal = _get_calendar(facade)
            searcher = cal.searcher(todo=True, include_completed=True)
            pairs: list[tuple[str, TimeLogEntry]] = []
            for obj in searcher.search():
                try:
                    component = obj.icalendar_component
                except NotFoundError:
                    continue
                if component.name != "VTODO":
                    continue
                try:
                    pairs.append((str(obj.url), time_log_from_ical(component)))
                except Exception:
                    continue
            return pairs

        entries = list(cached_list_per_item(facade, facade.TIME_LOG_COLLECTION, _fetch, _load_item, seed=_seed))
    else:
        entries = _fetch()

    if status is None:
        if active_only:
            entries = [e for e in entries if e.status != TimeLogStatus.COMPLETED]
        elif scope == "completed":
            # Default semantic: completed historical records only.
            entries = [e for e in entries if e.status == TimeLogStatus.COMPLETED]

    if sort_by:
        for key in reversed(sort_by):
            entries.sort(
                key=lambda e, k=key: getattr(e, k, "") or "",
                reverse=(sort_order == "desc"),
            )
    elif active_only:
        entries.sort(key=lambda e: (e.start, e.uid))
    else:
        entries.sort(key=lambda e: (e.start, e.uid), reverse=True)
    return entries


def update_time_log_entry(facade: CalDAVFacade, uid: str, data: TimeLogEntryUpdate) -> TimeLogEntry | None:
    """Update an existing time log entry in place. All fields optional.

    Prefer ``stop_time_log_entry`` for the stop flow because it
    guarantees a single PUT round-trip with If-Match for race
    protection; this is for ad-hoc edits.
    """
    obj = facade.load_object(facade.TIME_LOG_COLLECTION, uid)
    if obj is None:
        return None

    try:
        entry = time_log_from_ical(obj.component)
    except Exception:
        return None

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(entry, key, value)
    entry.modified = now_utc()

    _populate(obj.component, entry)
    obj.save()
    return entry


def stop_time_log_entry(
    facade: CalDAVFacade,
    uid: str,
    *,
    completed_at: datetime | None,
    category: TimeLogCategory | None = None,
) -> TimeLogEntry | None:
    """Mark a time log entry as COMPLETED with the canonical end times.

    Issues a single PUT. The caldav library sends If-Match with the
    object etag automatically (set by ``object_by_uid``), so a
    concurrent stop on another device 412s and raises
    ``ETagMismatchError``; this function returns None in that case.
    The losing device's caller should refetch.

    DUE is the session's end, by ADR-014's rule: the stop moment, or
    the countdown's target when the target came first
    (``genesis.core.focus.session_end``). COMPLETED is the stop
    moment (usually ``now``). ``category``, when given, overrides
    whatever the entry currently has (the focus page sends the
    resolved category the user accepted).

    Returns the updated entry, or None on 404 (already gone) or 412
    (concurrent stop won).
    """
    obj = facade.load_object(facade.TIME_LOG_COLLECTION, uid)
    if obj is None:
        return None

    try:
        entry = time_log_from_ical(obj.component)
    except Exception:
        return None

    entry.due = session_end(entry.start, entry.due, completed_at)
    entry.completed_at = to_utc_optional(completed_at)
    entry.status = TimeLogStatus.COMPLETED
    if category is not None:
        entry.category = category
    entry.modified = now_utc()

    _populate(obj.component, entry)
    try:
        obj.save()
    except caldav_error.ETagMismatchError:
        return None
    return entry


def delete_time_log_entry(facade: CalDAVFacade, uid: str) -> bool:
    """Delete a time log entry."""
    obj = facade.load_object(facade.TIME_LOG_COLLECTION, uid)
    if obj is None:
        return False
    obj.delete()
    return True
