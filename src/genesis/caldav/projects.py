"""Project CRUD operations for CalDAVFacade.

Projects are stored as VTODOs in the projects collection (see ADR-012).
Each project is a single ical object keyed by UID.

Functions take the facade as the first argument and use its
`_get_calendar` helper to reach the right collection.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from caldav.lib.error import NotFoundError

from ..entities import (
    BacklogSpec,
    Project,
    ProjectCreate,
    ProjectStatus,
    ProjectUpdate,
    TaskStatus,
    TaskUpdate,
)
from .ical import (
    calendar_component,
    new_uid,
    now_utc,
    parse_calendar,
    project_from_ical,
    project_to_ical,
    tags_to_ical,
)
from .listing_cache import cached_list_per_item

if TYPE_CHECKING:
    from icalendar import Component

    from .facade import CalDAVFacade


def _populate(component: Component, project: Project) -> None:
    """Apply project fields to an existing icalendar Component.

    DTSTAMP, CREATED, and LAST-MODIFIED are intentionally not managed here;
    the CalDAV server is responsible for setting them on PUT.

    UID, SUMMARY, STATUS, etc. are managed here as content. delete-then-add
    avoids duplicate properties when the component already contains them.
    """

    def set_or_delete(key: str, value: object) -> None:
        if key in component:
            del component[key]
        if value is not None:
            component.add(key, value)

    set_or_delete("uid", project.uid)
    set_or_delete("summary", project.name)
    set_or_delete("description", project.description)
    set_or_delete("dtstart", project.start_date)
    set_or_delete("due", project.deadline)
    set_or_delete("status", project.status.value)
    set_or_delete("x-tags", tags_to_ical(project.tags) or None)
    if project.backlog is not None:
        set_or_delete("x-backlog-type", project.backlog.type)
        # The states are stored the way the tags are: an empty list
        # is no property at all.
        set_or_delete("x-backlog-states", tags_to_ical(project.backlog.states) or None)
    else:
        set_or_delete("x-backlog-type", None)
        set_or_delete("x-backlog-states", None)


def _get_calendar(facade: CalDAVFacade):
    return facade._get_calendar(facade.PROJECTS_COLLECTION)


def create_project(facade: CalDAVFacade, data: ProjectCreate) -> Project:
    """Create a new project."""
    now = now_utc()
    project = Project(
        uid=new_uid("p"),
        name=data.name,
        description=data.description,
        start_date=data.start_date,
        deadline=data.deadline,
        status=ProjectStatus.NEEDS_ACTION,
        tags=list(data.tags),
        backlog=data.backlog.model_copy(deep=True) if data.backlog is not None else None,
        created=now,
        modified=now,
    )
    _get_calendar(facade).add_todo(project_to_ical(project))
    return project


def get_project(facade: CalDAVFacade, uid: str) -> Project | None:
    """Get a project by UID, or None if not found."""
    obj = facade.load_object(facade.PROJECTS_COLLECTION, uid)
    if obj is None:
        return None
    try:
        return project_from_ical(obj.component)
    except Exception:
        return None


def list_projects(
    facade: CalDAVFacade,
    status: ProjectStatus | None = None,
    search: str | None = None,
    tag: str | None = None,
    is_backlog: bool | None = None,
    backlog_type: str | None = None,
    sort_by: list[str] | None = None,
    sort_order: str = "asc",
) -> list[Project]:
    """List projects with optional filters using server-side calendar-query
    (RFC 4791 REPORT) where possible.

    Filters applied server-side:
        - status -> STATUS exact match
        - search -> SUMMARY substring match (SUMMARY = project name)

    Filters applied client-side:
        - tag -> projects whose ``tags`` carry the tag by exact match.
          Same push-then-verify pattern as the task list: the X-TAGS
          property holds a comma-separated list, so a server-side
          ``contains`` filter is a pre-filter and the exact match is
          applied here.
        - is_backlog -> projects that do (True) or do not (False)
          carry a backlog designation. No server-side property filter:
          the presence of X-BACKLOG-TYPE is not a construct we rely on
          Radicale matching, and the collection is small.
        - backlog_type -> projects whose backlog designation names this
          kind. The kind is the free-form name of the backlog
          (``se``, ``cc``, ``oss``). A project with no designation
          never matches.

    DESCRIPTION substring search is not exposed; see list_events.
    """
    def _fetch() -> list[Project]:
        cal = _get_calendar(facade)
        searcher = cal.searcher(
            todo=True,
            include_completed=True,
        )
        if status is not None:
            searcher.add_property_filter("STATUS", status.value, operator="==")
        if search:
            searcher.add_property_filter("SUMMARY", search, operator="contains")
        if tag:
            searcher.add_property_filter("X-TAGS", tag, operator="contains")

        fetched: list[Project] = []
        for obj in searcher.search():
            try:
                component = obj.icalendar_component
            except NotFoundError:
                continue
            if component.name != "VTODO":
                continue
            try:
                fetched.append(project_from_ical(component))
            except Exception:
                continue
        return fetched

    if status is None and not search and not tag and is_backlog is None and backlog_type is None:
        # The unfiltered listing is the whole collection; serve it
        # from the per-item etag cache (listing_cache) so one write
        # costs one refetch instead of the whole REPORT plus parse.
        # Falls back to the whole-collection cache when the depth-1
        # etag probe is unavailable. The sort below runs on the copy,
        # exactly as list_tasks applies its client-side filters after
        # its cached fetch. Any call with a filter of any kind
        # bypasses the cache.
        def _load_item(href: str) -> Project | None:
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
                return project_from_ical(component)
            except Exception:
                return None

        def _seed() -> list[tuple[str, Project]]:
            # One whole-collection REPORT, as _fetch, but keeping
            # the href of each parsed object so the per-item cache
            # can be seeded from it on a cold fill instead of one
            # direct GET per member. Skips unparseable objects
            # exactly as _fetch does.
            cal = _get_calendar(facade)
            searcher = cal.searcher(
                todo=True,
                include_completed=True,
            )
            pairs: list[tuple[str, Project]] = []
            for obj in searcher.search():
                try:
                    component = obj.icalendar_component
                except NotFoundError:
                    continue
                if component.name != "VTODO":
                    continue
                try:
                    pairs.append((str(obj.url), project_from_ical(component)))
                except Exception:
                    continue
            return pairs

        projects = list(
            cached_list_per_item(
                facade, facade.PROJECTS_COLLECTION, _fetch, _load_item, seed=_seed
            )
        )
    else:
        projects = _fetch()

    if tag:
        projects = [p for p in projects if tag in p.tags]
    if is_backlog is not None:
        projects = [p for p in projects if (p.backlog is not None) is is_backlog]
    if backlog_type is not None:
        projects = [p for p in projects if p.backlog is not None and p.backlog.type == backlog_type]

    if sort_by:
        for key in reversed(sort_by):
            projects.sort(
                key=lambda p, k=key: getattr(p, k, "") or "",
                reverse=(sort_order == "desc"),
            )
    else:
        # Default: stable order by (name, uid) so the projects page has
        # a stable render order.
        projects.sort(key=lambda p: (p.name, p.uid))
    return projects


def update_project(facade: CalDAVFacade, uid: str, data: ProjectUpdate) -> Project | None:
    """Update an existing project.

    Loads the project, mutates the icalendar component in place, and
    saves. Does NOT delete-then-recreate; the caldav library handles
    ETag negotiation on save.

    Transitions to CANCELED or COMPLETED cascade to every open task on
    the project via update_task, which already sets completed_at on the
    COMPLETED branch.
    """
    obj = facade.load_object(facade.PROJECTS_COLLECTION, uid)
    if obj is None:
        return None

    try:
        project = project_from_ical(obj.component)
    except Exception:
        return None

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        # A field that was sent as None is cleared: the project
        # falls back to the empty state of that field (ADR-038,
        # convention P). The status has no empty state.
        if value is None and key == "status":
            continue
        if key == "backlog" and value is not None:
            value = BacklogSpec.model_validate(value)
        if key == "tags" and value is not None:
            value = list(value)
        setattr(project, key, value)
    project.modified = now_utc()

    _populate(obj.component, project)
    obj.save()

    if update_data.get("status") in (ProjectStatus.CANCELED, ProjectStatus.COMPLETED):
        from . import recurrence as _recurrence
        from . import tasks as _tasks

        cascade_status = update_data["status"]
        project_tasks = _tasks.list_tasks(facade, project_id=uid)
        # Deactivate the recurrence series of the project first: the
        # cascade cancels the occurrences, and a live series would
        # otherwise renew itself over cancelled work (ADR-033).
        for series_uid in {t.recurrence_series_uid for t in project_tasks if t.recurrence_series_uid}:
            _recurrence.deactivate_series(_recurrence.CalDAVRecurrenceStore(facade), series_uid)
        for task in project_tasks:
            if task.status in (TaskStatus.NEEDS_ACTION, TaskStatus.IN_PROGRESS):
                _tasks.update_task(facade, task.uid, TaskUpdate(status=cascade_status))

    return project


def delete_project(facade: CalDAVFacade, uid: str) -> bool:
    """Delete a project.

    Clears project_id from any tasks that reference this project and
    from the template of every recurrence series that points at it,
    then removes the project itself. Without the template cleanup the
    next materialized occurrence of such a series would be created
    with a dangling project id (ADR-033).
    """
    obj = facade.load_object(facade.PROJECTS_COLLECTION, uid)
    if obj is None:
        return False

    # Clear project_id on linked tasks before removing the project itself.
    from . import recurrence as _recurrence
    from . import tasks as _tasks

    _tasks._clear_project_id_on_tasks(facade, uid)
    _recurrence.clear_series_project(_recurrence.CalDAVRecurrenceStore(facade), uid)

    obj.delete()
    return True
