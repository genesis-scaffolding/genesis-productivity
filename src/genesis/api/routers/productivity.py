"""Productivity endpoints: projects, tasks, journals.

The wire model in :mod:`genesis.api.schemas` is the agent extension's
contract. Each handler:
  1. Validates the bearer token (via the ``current_subject`` dep).
  2. Builds an in-process :class:`Facade` (which starts Radicale on
     demand).
  3. Calls the matching entity method.
  4. Translates the entity model to the wire model.

The Streamlit frontend does not call this router; it uses
``Facade`` directly.

Recurrent tasks (ADR-033) add the recurrence payload to task
creation, a ``series_uid`` filter to the task list, and four series
endpoints: ``GET /recurrences``, ``GET /recurrences/{uid}``,
``PATCH /recurrences/{uid}`` (the series edit), and
``POST /recurrences/{uid}/cancel``.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Any

from caldav.lib import error as caldav_error
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import JSONResponse

from ...category.facade import CategoryFacade
from ...core.deadlines import snap_deadline_date
from ...core.facade import Facade
from ...core.sorting import TASK_TABLE_DEFAULT_SORT
from ...entities import (
    SERIES_STATUSES,
    BacklogSpec,
    ProjectCreate,
    ProjectUpdate,
    RecurrenceAnchor,
    RecurrenceFrequency,
    RecurrenceRule,
    SeriesSummary,
    SeriesUpdate,
    TaskCreate,
    TaskStatus,
    TaskUpdate,
    TimeLogEntryUpdate,
    TimeLogStatus,
    occurrence_date,
    occurrence_role,
    series_status,
)
from ...journal.facade import Entry, EntryType
from ...stats import (
    Period as StatsPeriod,
)
from ...stats import (
    bounds_for,
    compute_scorecard,
    compute_window,
    days_for_window,
    duration_seconds,
    earliest_activity_day,
    fetch_collections,
    window_for,
)
from ...stats.scorecard import ScorecardBucket
from ...stats.store import hourly_buckets
from ...tz import to_local
from ..auth import current_subject
from ..facades import _facade as _shared_facade
from ..facades import _facade_cache_clear as _clear_facade_cache
from ..query import (
    ACTIVITY_EVENT_SORT_FIELDS,
    EVENT_SORT_FIELDS,
    JOURNAL_SORT_FIELDS,
    PROJECT_SORT_FIELDS,
    SERIES_SORT_FIELDS,
    TAG_SORT_FIELDS,
    TASK_SORT_FIELDS,
    TIME_LOG_SORT_FIELDS,
    CollectionParams,
    SortDirection,
    SortLevel,
    collection_params,
    paginate,
    resolve_collection,
    sort_items,
)
from ..schemas import (
    COLLECTION_DESCRIPTION,
    PATCH_DESCRIPTION,
    PROJECT_STATUS_TO_WIRE,
    TASK_STATUS_TO_WIRE,
    ActiveSessionOut,
    ActiveSessionsOut,
    ActivityEventCreateIn,
    ActivityEventKindWire,
    ActivityEventListOut,
    ActivityEventOut,
    BacklogOut,
    BatchErrorOut,
    ByCategoryOut,
    ByTaskOut,
    CancelSeriesOut,
    CategoryInferIn,
    CategoryInferOut,
    DailyPointOut,
    EventListOut,
    EventOut,
    EventStatusWire,
    FocusSessionLodgeIn,
    FocusSessionStartIn,
    FocusSessionStopIn,
    JournalEntryCreateIn,
    JournalEntryOut,
    JournalEntryUpdateIn,
    JournalListOut,
    JournalPeriodOut,
    KpisOut,
    ProjectBatchUpdateIn,
    ProjectBatchUpdateOut,
    ProjectCreateIn,
    ProjectListOut,
    ProjectOut,
    ProjectSummaryOut,
    ProjectUpdateIn,
    RecentSessionOut,
    RecurrenceAnchorWire,
    RecurrenceFrequencyWire,
    RecurrencePreviewIn,
    RecurrencePreviewOut,
    RecurrenceSeriesListOut,
    RecurrenceSeriesOut,
    RecurrenceSeriesSummaryOut,
    RecurrenceSeriesUpdateIn,
    RecurrenceSeriesUpdateOut,
    RecurrenceTemplateOut,
    ScorecardBucketOut,
    ScorecardCycleOut,
    ScorecardDayOut,
    ScorecardOut,
    ScorecardRollingOut,
    ScorecardSleepNightOut,
    ScorecardWeekOut,
    ScorecardWindowDayOut,
    ScorecardWindowOut,
    SeriesFutureOccurrenceOut,
    StatisticsOut,
    StatisticsPeriod,
    Status,
    TagCountOut,
    TagListOut,
    TaskBatchDeleteIn,
    TaskBatchDeleteOut,
    TaskBatchUpdateIn,
    TaskBatchUpdateOut,
    TaskCreateIn,
    TaskListOut,
    TaskOut,
    TaskRecurrenceOut,
    TaskUpdateIn,
    TimeLogCategory,
    TimeLogEntryOut,
    TimeLogEntryUpdateIn,
    TimeLogListOut,
    wire_to_project_status,
    wire_to_task_status,
)
from ..schemas import (
    TimeLogMode as TimeLogModeWire,
)
from ..schemas import (
    TimeLogStatus as TimeLogStatusWire,
)
from ..tags import sorted_tags

router = APIRouter(prefix="/productivity", tags=["productivity"])

_PROJECT_FOOTER_RE = re.compile(r"^> Project: (.+)$", re.MULTILINE)

# ---------------------------------------------------------------------------
# Per-subject facade cache
# ---------------------------------------------------------------------------
#
# The cache itself lives in ``genesis.api.facades``, so that every
# router shares one cache: the configuration router drops the cached
# facade of a subject after it writes the configuration file, so the
# new values take effect on the next request (ADR-035's staleness).
# The helpers stay module attributes because the routers and the
# tests reach for them by name.

_facade = _shared_facade
_facade_cache_clear = _clear_facade_cache


def _server_range(
    hard_deadline_start: datetime | None,
    hard_deadline_end: datetime | None,
    scheduled_start_start: datetime | None,
    scheduled_start_end: datetime | None,
) -> tuple[datetime | None, datetime | None]:
    """Build the CalDAV pre-filter window (UTC) for the task list.

    Returns ``(start, end)`` for ``CalDAVFacade.list_tasks``. The
    window is a *superset* of the requested predicate; the exact
    per-field filter is applied client-side by the caller.

    Only the deadline and scheduled-start windows take part.
    ``assigned_date`` is a plain date stored as the custom
    ``X-ASSIGNED-DATE`` property, which the RFC 4791 time-range
    never inspects; a task with neither DTSTART nor DUE falls back
    to its CREATED timestamp in the range match. Pushing an
    assigned-date window in would therefore filter on creation
    time, not on the assignment date.

    The two windows are combined as a union envelope: one CalDAV
    time-range cannot express a conjunction of per-field windows,
    so the envelope is sent as a superset and the caller enforces
    the conjunction. It is widened by one day on each side because
    the client-side filter compares whole calendar days while the
    range match is half-open (RFC 4791 9.9).
    """
    starts = [b.date() for b in (hard_deadline_start, scheduled_start_start) if b is not None]
    ends = [b.date() for b in (hard_deadline_end, scheduled_start_end) if b is not None]
    if not starts and not ends:
        return None, None
    lo = min(starts) if starts else None
    hi = max(ends) if ends else None
    start = datetime.combine(lo - timedelta(days=1), time.min, tzinfo=UTC) if lo is not None else None
    end = datetime.combine(hi + timedelta(days=2), time.min, tzinfo=UTC) if hi is not None else None
    return start, end


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _project_to_wire(project) -> ProjectOut:
    return ProjectOut(
        uid=project.uid,
        name=project.name,
        description=project.description,
        status=PROJECT_STATUS_TO_WIRE.get(project.status, Status.NEEDS_ACTION),
        start_date=project.start_date,
        deadline=project.deadline,
        tags=sorted_tags(project.tags),
        backlog=BacklogOut(type=project.backlog.type, states=list(project.backlog.states)) if project.backlog else None,
        created=project.created,
        modified=project.modified,
    )


def _task_to_wire(task, series=None) -> TaskOut:
    return TaskOut(
        uid=task.uid,
        title=task.title,
        description=task.description,
        status=TASK_STATUS_TO_WIRE.get(task.status, Status.NEEDS_ACTION),
        assigned_date=task.assigned_date,
        hard_deadline=task.hard_deadline,
        scheduled_start=task.scheduled_start,
        duration_minutes=task.scheduled_duration,
        priority=task.priority,
        project_id=task.project_id,
        completed_at=task.completed_at,
        created=task.created,
        modified=task.modified,
        tags=sorted_tags(task.tags),
        recurrence=_task_recurrence_to_wire(task, series),
    )


def _activity_event_to_wire(event) -> ActivityEventOut:
    return ActivityEventOut(
        uid=event.uid,
        kind=ActivityEventKindWire(event.kind.value),
        text=event.text,
        task_id=event.task_id,
        project_id=event.project_id,
        occurred_at=event.occurred_at,
        created=event.created,
    )


def _activity_event_items(
    facade: Facade,
    *,
    task_id: str | None = None,
    project_id: str | None = None,
    kinds: list[str] | None = None,
    q: str | None = None,
    sort: tuple[SortLevel, ...] = (),
) -> list[ActivityEventOut]:
    """Build the rows of one activity event list.

    The log of one entity, filtered by kind and by free text, in the
    requested order. The default order is newest first: the log is
    append-only, and the newest record is the one the reader wants
    to see (ADR-038, convention Q).
    """
    events = facade.caldav.list_activity_events(task_id=task_id, project_id=project_id)
    if kinds:
        events = [e for e in events if e.kind.value in kinds]
    if q:
        needle = q.lower()
        events = [e for e in events if needle in e.text.lower()]
    items = [_activity_event_to_wire(e) for e in events]
    levels = sort or (SortLevel(field="occurred_at", direction=SortDirection.DESC),)
    return sort_items(items, levels)


def _task_recurrence_to_wire(task, series) -> TaskRecurrenceOut | None:
    """Build the recurrence metadata of one task occurrence.

    ``series`` is the already-loaded series record; ``None`` means the
    task is an ordinary task (or its series is gone).
    """
    if series is None or not getattr(task, "recurrence_series_uid", None):
        return None
    return TaskRecurrenceOut(
        series_uid=series.uid,
        frequency=RecurrenceFrequencyWire(series.rule.frequency.value),
        interval=series.rule.interval,
        anchor=RecurrenceAnchorWire(series.rule.anchor.value),
        start_date=series.start_date,
        end_date=series.end_date,
        occurrence_date=task.recurrence_occurrence,
        recurrence_index=task.recurrence_index,
        materialized_future_count=series.materialized_future_count,
        active=series.active,
        role=occurrence_role(series, task),
    )


def _series_summary_to_wire(summary: SeriesSummary) -> RecurrenceSeriesSummaryOut:
    """Build the wire row of one series summary."""
    return RecurrenceSeriesSummaryOut(
        uid=summary.uid,
        title=summary.title,
        project_id=summary.project_id,
        frequency=RecurrenceFrequencyWire(summary.frequency.value),
        interval=summary.interval,
        anchor=RecurrenceAnchorWire(summary.anchor.value),
        start_date=summary.start_date,
        end_date=summary.end_date,
        materialized_future_count=summary.materialized_future_count,
        active=summary.active,
        stop_reason=summary.stop_reason,
        status=series_status(summary),
        current_task_uid=summary.current_task_uid,
        current_occurrence_date=summary.current_occurrence_date,
        next_occurrence_date=summary.next_occurrence_date,
        open_occurrence_count=summary.open_occurrence_count,
        history_count=summary.history_count,
        created=summary.created,
        modified=summary.modified,
    )


def _series_by_uid(facade: Facade, tasks) -> dict[str, Any]:
    """Load every distinct recurrence series referenced by ``tasks``.

    One fetch per distinct series, not one per task: a list of fifty
    occurrences of one series still costs a single lookup.
    """
    uids = {t.recurrence_series_uid for t in tasks if getattr(t, "recurrence_series_uid", None)}
    series_by_uid: dict[str, Any] = {}
    for uid in uids:
        series = facade.caldav.get_series(uid)
        if series is not None:
            series_by_uid[uid] = series
    return series_by_uid


def _project_name_lookup(facade: Facade) -> dict[str, str]:
    """Map project UID -> name for resolving journal footers."""
    return {p.uid: p.name for p in facade.caldav.list_projects()}


def _parse_project_footer(body: str, project_names: dict[str, str]) -> tuple[str | None, str]:
    """Strip ``> Project: <name>`` footer from a journal body.

    Returns ``(project_uid, body_without_footer)``. If the footer
    references a project name not in the current project set, the
    project uid is ``None`` but the footer is still stripped.
    """
    match = _PROJECT_FOOTER_RE.search(body)
    if not match:
        return None, body
    name = match.group(1).strip()
    body_without = (body[: match.start()] + body[match.end() :]).rstrip("\n")
    uid = next((uid for uid, n in project_names.items() if n == name), None)
    return uid, body_without


def _apply_project_footer(body: str, project_uid: str | None, project_names: dict[str, str]) -> str:
    """Strip any existing footer, optionally re-add one for ``project_uid``."""
    _, stripped = _parse_project_footer(body, project_names)
    if project_uid is None:
        return stripped
    name = project_names.get(project_uid, project_uid)
    return stripped.rstrip("\n") + f"\n\n> Project: {name}\n"


def _journal_to_wire(entry: Entry, project_names: dict[str, str]) -> JournalEntryOut:
    project_uid, content = _parse_project_footer(entry.content, project_names)
    return JournalEntryOut(
        uid=entry.uid,
        type=entry.type,
        date=entry.date,
        reference_date=entry.reference_date,
        title=entry.title,
        content=content,
        project_id=project_uid,
        task_id=entry.task_id,
        created=entry.created,
        modified=entry.modified,
    )


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------


@router.get(
    "/projects",
    response_model=ProjectListOut,
    description=f"List the projects.\n\n{COLLECTION_DESCRIPTION}",
)
def list_projects(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    project_status: Annotated[list[Status] | None, Query(alias="status")] = None,
    tag: Annotated[str | None, Query(description="Keep only the projects that carry this tag.")] = None,
    is_backlog: Annotated[
        bool | None,
        Query(description="Keep only the projects that do (true) or do not (false) carry a backlog designation."),
    ] = None,
    backlog_type: Annotated[
        str | None,
        Query(description="Keep only the projects whose backlog designation names this kind (the backlog kind)."),
    ] = None,
) -> ProjectListOut:
    """List the projects. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=PROJECT_SORT_FIELDS)
    facade = _facade(subject)
    statuses = [wire_to_project_status(s) for s in project_status] if project_status else None
    all_projects = facade.caldav.list_projects(
        status=statuses[0] if statuses and len(statuses) == 1 else None,
        search=query.q,
        tag=tag,
        is_backlog=is_backlog,
        backlog_type=backlog_type,
    )
    if statuses and len(statuses) > 1:
        all_projects = [p for p in all_projects if p.status in statuses]
    items = [_project_to_wire(p) for p in all_projects]
    items = sort_items(items, query.sort)
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return ProjectListOut(
        items=page,
        total=total,
        offset=offset,
        limit=limit,
    )


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(
    body: ProjectCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ProjectOut:
    """Create a project."""
    facade = _facade(subject)
    project = facade.create_project(
        ProjectCreate(
            name=body.name,
            description=body.description,
            start_date=body.start_date,
            deadline=body.deadline,
            tags=list(body.tags) if body.tags is not None else [],
            backlog=BacklogSpec(type=body.backlog.type, states=list(body.backlog.states)) if body.backlog else None,
        ),
        # The status is part of the creation: the project was never
        # in another state, so its log records the creation and not
        # a status transition (ADR-048).
        status=wire_to_project_status(body.status),
    )
    return _project_to_wire(project)


@router.get("/projects/{uid}", response_model=ProjectOut)
def read_project(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> ProjectOut:
    """Read one project."""
    facade = _facade(subject)
    project = facade.caldav.get_project(uid)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return _project_to_wire(project)


@router.get("/projects/{uid}/summary", response_model=ProjectSummaryOut)
def read_project_summary(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> ProjectSummaryOut:
    """The project's task counts and its progress.

    A derived resource: the counts come from the project's own tasks
    and the progress is the share of them that are completed. A
    project without tasks has a progress of 0.0.
    """
    facade = _facade(subject)
    project = facade.caldav.get_project(uid)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")

    tasks = facade.caldav.list_tasks(project_id=uid)
    completed = sum(1 for task in tasks if task.status == TaskStatus.COMPLETED)
    canceled = sum(1 for task in tasks if task.status == TaskStatus.CANCELED)
    total = len(tasks)
    progress = completed / total if total else 0.0

    return ProjectSummaryOut(
        uid=project.uid,
        name=project.name,
        description=project.description,
        status=PROJECT_STATUS_TO_WIRE.get(project.status, Status.NEEDS_ACTION),
        start_date=project.start_date,
        deadline=project.deadline,
        tags=sorted_tags(project.tags),
        backlog=BacklogOut(type=project.backlog.type, states=list(project.backlog.states)) if project.backlog else None,
        total_tasks=total,
        open_tasks=total - completed - canceled,
        completed_tasks=completed,
        canceled_tasks=canceled,
        progress=progress,
    )


def _project_update_kwargs(body: ProjectUpdateIn) -> dict[str, Any]:
    """Build the entity-level update kwargs from a wire project update.

    A field that was not sent keeps the project's current value. A
    field that was sent as ``null`` is cleared: the entity layer
    treats "set this field to None" as a clear (ADR-038, convention
    P).
    """
    values = body.patch()
    kwargs: dict[str, Any] = {}
    if "name" in values:
        kwargs["name"] = values["name"]
    if "description" in values:
        kwargs["description"] = values["description"]
    if "start_date" in values:
        kwargs["start_date"] = values["start_date"]
    if "deadline" in values:
        kwargs["deadline"] = values["deadline"]
    if "status" in values:
        kwargs["status"] = wire_to_project_status(values["status"])
    if "tags" in values:
        kwargs["tags"] = list(values["tags"]) if values["tags"] is not None else []
    if "backlog" in values:
        value = values["backlog"]
        kwargs["backlog"] = BacklogSpec(type=value.type, states=list(value.states)) if value else None
    return kwargs


@router.patch(
    "/projects/batch",
    response_model=ProjectBatchUpdateOut,
    description=(
        "Apply a batch of project updates in one request.\n\n"
        "The items are applied in order. The first failing item stops the batch and is "
        "reported in `errors`; the items applied before it stay applied. The batch is not "
        "atomic.\n\n"
        f"{PATCH_DESCRIPTION}"
    ),
)
def batch_update_projects(
    body: ProjectBatchUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ProjectBatchUpdateOut:
    """Apply a batch of project updates in one request.

    The route is declared **before** ``PATCH /projects/{uid}``: FastAPI
    matches the routes in declaration order, so a literal path
    declared after the ``{uid}`` route would be read as the uid of a
    project named "batch" (ADR-038, the route-ordering rule).

    The patch convention (ADR-038) applies to every item of the
    batch, with no exception.

    Every item is the same facade call the single-item route makes,
    so a project that goes to ``completed`` or ``canceled`` still
    cascades to its open tasks (ADR-022) and still records its
    ``status_changed`` event (ADR-048).
    """
    facade = _facade(subject)
    items: list[ProjectOut] = []
    errors: list[BatchErrorOut] = []
    for entry in body.items:
        kwargs = _project_update_kwargs(entry)
        try:
            if kwargs:
                project = facade.update_project(entry.uid, ProjectUpdate(**kwargs))
            else:
                project = facade.caldav.get_project(entry.uid)
        except ValueError as exc:
            errors.append(BatchErrorOut(uid=entry.uid, detail=str(exc)))
            break
        if project is None:
            errors.append(BatchErrorOut(uid=entry.uid, detail="Project not found"))
            break
        items.append(_project_to_wire(project))
    return ProjectBatchUpdateOut(items=items, errors=errors)


@router.patch(
    "/projects/{uid}",
    response_model=ProjectOut,
    description=f"Patch one project.\n\n{PATCH_DESCRIPTION}",
)
def update_project(
    uid: str,
    body: ProjectUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ProjectOut:
    """Patch one project. The patch convention (ADR-038) applies."""
    facade = _facade(subject)
    update_kwargs = _project_update_kwargs(body)

    if update_kwargs:
        project = facade.update_project(uid, ProjectUpdate(**update_kwargs))
    else:
        project = facade.caldav.get_project(uid)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return _project_to_wire(project)


@router.delete("/projects/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> None:
    """Delete one project. Its tasks are not deleted with it."""
    facade = _facade(subject)
    if not facade.caldav.delete_project(uid):
        raise HTTPException(status_code=404, detail="Project not found")


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------


@router.get(
    "/tasks",
    response_model=TaskListOut,
    description=(
        "List the tasks.\n\n"
        "The default sort is the shared task table sort: `assigned_date` ascending, "
        "`priority` descending, `created` ascending.\n\n"
        "The presence filters: `has_project` and `has_series`. "
        "`has_project=true` keeps the tasks that are linked to a project, "
        "`has_project=false` keeps the tasks that are not; "
        "`has_series=true` keeps the occurrences of a recurrence series, "
        "`has_series=false` keeps the ordinary tasks that belong to no series. "
        "An absent parameter filters nothing, and the filters are combined with "
        "the other ones (an AND).\n\n"
        'The `tag` filter is repeatable and means "any of": a task is kept when '
        "it carries at least one of the tags.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_tasks(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    task_status: Annotated[list[Status] | None, Query(alias="status")] = None,
    project_id: Annotated[str | None, Query()] = None,
    # ``assigned_date`` is a calendar-day field on the entity, so the
    # matching query param is also a date. Pydantic rejects datetime
    # inputs here with a 422. The other two are full datetimes.
    assigned_date_start: Annotated[date | None, Query()] = None,
    assigned_date_end: Annotated[date | None, Query()] = None,
    hard_deadline_start: Annotated[datetime | None, Query()] = None,
    hard_deadline_end: Annotated[datetime | None, Query()] = None,
    scheduled_start_start: Annotated[datetime | None, Query()] = None,
    scheduled_start_end: Annotated[datetime | None, Query()] = None,
    completed_at_start: Annotated[datetime | None, Query()] = None,
    completed_at_end: Annotated[datetime | None, Query()] = None,
    series_uid: Annotated[str | None, Query()] = None,
    tag: Annotated[
        list[str] | None,
        Query(
            description=(
                "Keep only the tasks that carry one of these tags. The tags are an OR. An empty tag is no tag."
            ),
        ),
    ] = None,
    # The presence filters ask about a link, not about a value: a
    # task with no project and a task with no series are the rows the
    # equality filters cannot reach.
    has_project: Annotated[bool | None, Query()] = None,
    has_series: Annotated[bool | None, Query()] = None,
) -> TaskListOut:
    """List the tasks. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=TASK_SORT_FIELDS)
    facade = _facade(subject)
    statuses = [wire_to_task_status(s) for s in task_status] if task_status else None
    server_start, server_end = _server_range(
        hard_deadline_start, hard_deadline_end, scheduled_start_start, scheduled_start_end
    )
    all_tasks = facade.caldav.list_tasks(
        project_id=project_id,
        status=statuses[0] if statuses and len(statuses) == 1 else None,
        start=server_start,
        end=server_end,
        completed_at_start=completed_at_start,
        completed_at_end=completed_at_end,
        series_uid=series_uid,
        # An empty tag is no tag: `?tag=` means no tag filter, the way
        # it did before the parameter became repeatable.
        tags=[value for value in (tag or []) if value],
    )
    if statuses and len(statuses) > 1:
        all_tasks = [t for t in all_tasks if t.status in statuses]

    # The CalDAV SUMMARY filter only matches the iCal SUMMARY
    # field. For a useful free-text filter we extend the
    # match to also cover the description. Done client-side here
    # so the iCal-side SUMMARY filter doesn't pre-truncate the
    # candidate set.
    if query.q:
        needle = query.q.lower()
        all_tasks = [
            t
            for t in all_tasks
            if needle in t.title.lower() or (t.description is not None and needle in t.description.lower())
        ]

    # The CalDAV time-range is only a pre-filter: it matches the
    # component's DTSTART/DUE span, never a single property such as
    # X-ASSIGNED-DATE, and it cannot express a conjunction of
    # per-field windows. The AND of the three windows below is
    # therefore applied client-side here, and this block is the
    # source of truth for the result.
    def in_range(
        dt: date | datetime | None,
        start: date | datetime | None,
        end: date | datetime | None,
    ) -> bool:
        if dt is None:
            return start is None and end is None
        # Normalize all three to ``date`` so a calendar-day bound
        # on one side compares cleanly against either a ``date``
        # field (assigned_date) or a ``datetime`` field
        # (hard_deadline / scheduled_start) on the other.
        d = dt.date() if isinstance(dt, datetime) else dt
        if start:
            s = start.date() if isinstance(start, datetime) else start
            if d < s:
                return False
        if end:
            e = end.date() if isinstance(end, datetime) else end
            if d > e:
                return False
        return True

    if (
        assigned_date_start
        or assigned_date_end
        or hard_deadline_start
        or hard_deadline_end
        or scheduled_start_start
        or scheduled_start_end
    ):
        filtered = []
        for t in all_tasks:
            if not in_range(t.assigned_date, assigned_date_start, assigned_date_end):
                continue
            if not in_range(t.hard_deadline, hard_deadline_start, hard_deadline_end):
                continue
            if not in_range(t.scheduled_start, scheduled_start_start, scheduled_start_end):
                continue
            filtered.append(t)
        all_tasks = filtered

    # The presence filters ask about the *absence* of a link, and the
    # CalDAV property filter can only match a value a task has. The
    # two are therefore applied here, next to the windows above and
    # before the page is cut.
    #
    # The rule is the same for both: the link is there or it is not,
    # and "it is there" means the field is set. A task whose series
    # is gone still counts as an occurrence: the link is in the
    # stored data, and that is what the filter asks about.
    if has_project is not None or has_series is not None:
        filtered = []
        for t in all_tasks:
            if has_project is not None and (t.project_id is not None) != has_project:
                continue
            if has_series is not None and (getattr(t, "recurrence_series_uid", None) is not None) != has_series:
                continue
            filtered.append(t)
        all_tasks = filtered

    series_by_uid = _series_by_uid(facade, all_tasks)
    items = [_task_to_wire(t, series_by_uid.get(t.recurrence_series_uid or "")) for t in all_tasks]
    items = sort_items(items, query.sort if query.sort else _default_task_sort())
    page, total, offset, limit = paginate(items, query.offset, query.limit)

    return TaskListOut(
        items=page,
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get(
    "/tags",
    response_model=TagListOut,
    description=(
        "List the tags in play.\n\n"
        "The distinct tags of the user's tasks, with the number of tasks that carry each one. "
        "The vocabulary is the whole user's: it does not shrink with the filter of the task list. "
        "The default sort is the count descending, then the tag ascending.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_tags(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
) -> TagListOut:
    """List the tags in play. The collection convention (ADR-038) applies.

    The endpoint is about the tasks' tags: the projects' tags are not
    in it. It walks the tasks the same way the task list does, so
    the vocabulary is the reader's whole tag set and not the tags of
    the page on screen.
    """
    query = resolve_collection(params, allowed_sort_fields=TAG_SORT_FIELDS)
    facade = _facade(subject)

    counts: dict[str, int] = {}
    for task in facade.caldav.list_tasks():
        for tag in task.tags:
            counts[tag] = counts.get(tag, 0) + 1

    items = [TagCountOut(tag=tag, count=count) for tag, count in counts.items()]
    if query.q:
        needle = query.q.lower()
        items = [item for item in items if needle in item.tag.lower()]
    items = sort_items(items, query.sort if query.sort else _default_tag_sort())
    page, total, offset, limit = paginate(items, query.offset, query.limit)

    return TagListOut(
        items=page,
        total=total,
        offset=offset,
        limit=limit,
    )


def _default_tag_sort() -> tuple[SortLevel, ...]:
    """The default order of the tags in play.

    The count descending (the tag that is in play the most comes
    first), then the tag ascending (two tags with the same count are
    ordered by their text, so the order is total).
    """
    return (
        SortLevel(field="count", direction=SortDirection.DESC),
        SortLevel(field="tag", direction=SortDirection.ASC),
    )


def _resolve_deadline(
    deadline: datetime | None,
    deadline_date: date | None,
) -> datetime | None:
    """Resolve the two spellings of the deadline into one value.

    ``hard_deadline`` is the stored datetime and ``hard_deadline_date``
    is the calendar day. They are one field, never two: sending both
    is a 422, and the calendar day is snapped to the end of the day
    by the shared helper (``genesis.core.deadlines``).
    """
    if deadline is not None and deadline_date is not None:
        raise HTTPException(
            status_code=422,
            detail="send either hard_deadline or hard_deadline_date, not both",
        )
    if deadline_date is not None:
        return snap_deadline_date(deadline_date)
    return deadline


@router.post("/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    body: TaskCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TaskOut | JSONResponse:
    """Create a task, optionally as an occurrence of a recurrence series.

    A task with a `recurrence` object becomes the current occurrence
    of a new series, and the series materializes its future
    occurrences (ADR-033).
    """
    facade = _facade(subject)
    data = TaskCreate(
        uid=body.uid,
        title=body.title,
        description=body.description,
        hard_deadline=_resolve_deadline(body.hard_deadline, body.hard_deadline_date),
        assigned_date=body.assigned_date,
        scheduled_start=body.scheduled_start,
        scheduled_duration=body.duration_minutes,
        priority=body.priority,
        project_id=body.project_id,
        tags=list(body.tags) if body.tags is not None else [],
    )
    if body.recurrence is not None:
        return _create_recurrent_task(facade, body, data)
    # Get-or-create (ADR-060 S1): a client-supplied uid that already
    # names a task returns it unchanged with 200, not a second
    # create. The domain facade's `create_task` does the get-or-create
    # and records no second `created` event.
    existing = facade.caldav.get_task(body.uid) if body.uid is not None else None
    if existing is not None:
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content=_task_to_wire(existing).model_dump(mode="json"),
        )
    # The facade is the domain method for a task creation: it records
    # the created activity event alongside the write (ADR-040, ADR-048).
    task = facade.create_task(data, status=wire_to_task_status(body.status))
    return _task_to_wire(task)


def _create_recurrent_task(facade: Facade, body: TaskCreateIn, data: TaskCreate) -> TaskOut:
    """Create a recurrent task and return its current occurrence.

    The core facade resolves the materialized horizon: an explicit
    count wins, otherwise the per-user global default applies
    (ADR-033). The facade records the ``created`` activity event for
    the current occurrence, the same event a plain creation gets, and
    applies the requested status as part of the creation (ADR-048).
    """
    recurrence = body.recurrence
    assert recurrence is not None
    try:
        created = facade.create_recurrent_task(
            data,
            frequency=recurrence.frequency.value,
            interval=recurrence.interval,
            anchor=recurrence.anchor.value,
            materialized_future_count=recurrence.materialized_future_count,
            end_date=recurrence.end_date,
            status=wire_to_task_status(body.status),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    task = created.task
    if task.status != TaskStatus.NEEDS_ACTION:
        return _task_to_wire(task, facade.caldav.get_series(created.series.uid))
    return _task_to_wire(task, created.series)


@router.get("/tasks/{uid}", response_model=TaskOut)
def read_task(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> TaskOut:
    """Read one task, with its recurrence block when it has one."""
    facade = _facade(subject)
    task = facade.caldav.get_task(uid)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    series = facade.caldav.get_series(task.recurrence_series_uid) if task.recurrence_series_uid else None
    return _task_to_wire(task, series)


def _task_update_kwargs(body: TaskUpdateIn) -> dict[str, Any]:
    """Build the entity-level update kwargs from a wire task update.

    A field that was not sent keeps the task's current value. A
    field that was sent as ``null`` is cleared: the entity layer
    treats "set this field to None" as a clear (ADR-038, convention
    P).
    """
    values = body.patch()
    kwargs: dict[str, Any] = {}
    if "title" in values:
        kwargs["title"] = values["title"]
    if "description" in values:
        kwargs["description"] = values["description"]
    if "assigned_date" in values:
        kwargs["assigned_date"] = values["assigned_date"]
    if "hard_deadline" in values and "hard_deadline_date" in values:
        raise HTTPException(
            status_code=422,
            detail="send either hard_deadline or hard_deadline_date, not both",
        )
    if "hard_deadline_date" in values:
        kwargs["hard_deadline"] = snap_deadline_date(values["hard_deadline_date"])
    elif "hard_deadline" in values:
        kwargs["hard_deadline"] = values["hard_deadline"]
    if "scheduled_start" in values:
        kwargs["scheduled_start"] = values["scheduled_start"]
    if "duration_minutes" in values:
        kwargs["scheduled_duration"] = values["duration_minutes"]
    if "priority" in values:
        kwargs["priority"] = values["priority"]
    if "project_id" in values:
        kwargs["project_id"] = values["project_id"]
    if "tags" in values:
        kwargs["tags"] = list(values["tags"]) if values["tags"] is not None else []
    if "status" in values:
        kwargs["status"] = wire_to_task_status(values["status"])
    return kwargs


def _default_task_sort() -> tuple[SortLevel, ...]:
    """The shared task table sort, as the API's sort levels.

    The Streamlit table and the API's task list use one definition
    (ADR-038).
    """
    return tuple(
        SortLevel(
            field=level.field,
            direction=SortDirection.DESC if level.descending else SortDirection.ASC,
            missing_sorts_last=level.missing_sorts_last,
        )
        for level in TASK_TABLE_DEFAULT_SORT
    )


@router.patch(
    "/tasks/batch",
    response_model=TaskBatchUpdateOut,
    description=(
        "Apply a batch of task updates in one request.\n\n"
        "The items are applied in order. The first failing item stops the batch and is "
        "reported in `errors`; the items applied before it stay applied. The batch is not "
        "atomic.\n\n"
        "A write that changes a series-owned field of an occurrence is refused with the "
        "same message the single-item path returns in its 409.\n\n"
        f"{PATCH_DESCRIPTION}"
    ),
)
def batch_update_tasks(
    body: TaskBatchUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TaskBatchUpdateOut:
    """Apply a batch of task updates in one request.

    The patch convention (ADR-038) applies to every item of the
    batch, with no exception.
    """
    facade = _facade(subject)
    items: list[TaskOut] = []
    errors: list[BatchErrorOut] = []
    for entry in body.items:
        kwargs = _task_update_kwargs(entry)
        try:
            task = facade.update_task(entry.uid, TaskUpdate(**kwargs))
        except ValueError as exc:
            errors.append(BatchErrorOut(uid=entry.uid, detail=str(exc)))
            break
        if task is None:
            errors.append(BatchErrorOut(uid=entry.uid, detail="Task not found"))
            break
        series = facade.caldav.get_series(task.recurrence_series_uid) if task.recurrence_series_uid else None
        items.append(_task_to_wire(task, series))
    return TaskBatchUpdateOut(items=items, errors=errors)


@router.delete(
    "/tasks/batch",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        200: {
            "model": TaskBatchDeleteOut,
            "description": "Some items were refused; the refusals are listed in `errors`.",
        },
        204: {"description": "Every task of the batch was deleted."},
    },
)
def batch_delete_tasks(
    body: TaskBatchDeleteIn,
    subject: Annotated[str, Depends(current_subject)],
) -> Response:
    """Delete several tasks in one request.

    The route is declared **before** ``DELETE /tasks/{uid}``: FastAPI
    matches the routes in declaration order, so a literal path
    declared after the ``{uid}`` route would be read as the uid of a
    task named "batch" (ADR-038, the route-ordering rule).

    The deletion is not atomic: every uid is attempted and a uid that
    cannot be deleted is reported per item. A batch where every task
    was deleted answers 204; a batch with a refused item answers 200
    with the deleted uids and the refusals.
    """
    facade = _facade(subject)
    deleted: list[str] = []
    errors: list[BatchErrorOut] = []
    for uid in body.uids:
        try:
            removed = facade.delete_task(uid)
        except ValueError as exc:
            errors.append(BatchErrorOut(uid=uid, detail=str(exc)))
            continue
        if not removed:
            errors.append(BatchErrorOut(uid=uid, detail="Task not found"))
            continue
        deleted.append(uid)
    if not errors:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    payload = TaskBatchDeleteOut(items=deleted, errors=errors)
    return JSONResponse(status_code=200, content=payload.model_dump(mode="json"))


@router.patch(
    "/tasks/{uid}",
    response_model=TaskOut,
    description=f"Patch one task.\n\n{PATCH_DESCRIPTION}",
)
def update_task(
    uid: str,
    body: TaskUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TaskOut:
    """Patch one task. The patch convention (ADR-038) applies."""
    facade = _facade(subject)
    kwargs = _task_update_kwargs(body)

    if not kwargs:
        existing = facade.caldav.get_task(uid)
        if existing is None:
            raise HTTPException(status_code=404, detail="Task not found")
        existing_series = (
            facade.caldav.get_series(existing.recurrence_series_uid) if existing.recurrence_series_uid else None
        )
        return _task_to_wire(existing, existing_series)

    # The completion intent and the XP event live in the facade
    # method now (ADR-040): the route does not decide whether a
    # task write earns a reward.
    try:
        task = facade.update_task(uid, TaskUpdate(**kwargs))
    except ValueError as exc:
        # The series owns the schedule of its occurrences: a write
        # that changes a series-owned field of an occurrence is
        # refused with 409 and the message names the series.
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except caldav_error.ETagMismatchError as exc:
        # The write lost the If-Match race (ADR-060 S3): a
        # concurrent writer changed the task first. That is a
        # conflict, not a server crash, so it is a 409.
        raise HTTPException(status_code=409, detail="Task was modified concurrently") from exc
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    series = facade.caldav.get_series(task.recurrence_series_uid) if task.recurrence_series_uid else None
    return _task_to_wire(task, series)


# ---------------------------------------------------------------------------
# Activity events (ADR-048)
# ---------------------------------------------------------------------------


@router.get(
    "/tasks/{uid}/events",
    response_model=ActivityEventListOut,
    description=(
        "List the activity events of one task.\n\n"
        "Events are append-only: there is no update and no delete. "
        "Filter by `kind` (repeatable). The default order is newest "
        "first.\n\n"
        "The automatic lifecycle records (created, status_changed) ride "
        "along with the writes that own them; progress and note records "
        "are appended through the POST endpoint.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_task_events(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    kind: Annotated[list[ActivityEventKindWire] | None, Query()] = None,
) -> ActivityEventListOut:
    """List the activity events of one task. The collection convention (ADR-038) applies."""
    facade = _facade(subject)
    if facade.caldav.get_task(uid) is None:
        raise HTTPException(status_code=404, detail="Task not found")
    query = resolve_collection(params, allowed_sort_fields=ACTIVITY_EVENT_SORT_FIELDS)
    items = _activity_event_items(
        facade,
        task_id=uid,
        kinds=[k.value for k in kind] if kind else None,
        q=query.q,
        sort=query.sort,
    )
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return ActivityEventListOut(items=page, total=total, offset=offset, limit=limit)


@router.post(
    "/tasks/{uid}/events",
    response_model=ActivityEventOut,
    status_code=status.HTTP_201_CREATED,
    description=(
        "Append a progress or note record to one task.\n\n"
        "This is the call an agent makes instead of appending bullets "
        "to the task description. The text cannot be empty. The kind "
        "is limited to `progress` and `note`: the lifecycle kinds "
        "(`created`, `status_changed`) are recorded by the system."
    ),
)
def create_task_event(
    uid: str,
    body: ActivityEventCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ActivityEventOut:
    """Append one activity event to a task."""
    facade = _facade(subject)
    if facade.caldav.get_task(uid) is None:
        raise HTTPException(status_code=404, detail="Task not found")
    try:
        event = facade.record_activity(task_id=uid, text=body.text, kind=body.kind.value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _activity_event_to_wire(event)


@router.get(
    "/projects/{uid}/events",
    response_model=ActivityEventListOut,
    description=(
        "List the activity events of one project.\n\n"
        "Events are append-only: there is no update and no delete. "
        "Filter by `kind` (repeatable). The default order is newest "
        "first.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_project_events(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    kind: Annotated[list[ActivityEventKindWire] | None, Query()] = None,
) -> ActivityEventListOut:
    """List the activity events of one project. The collection convention (ADR-038) applies."""
    facade = _facade(subject)
    if facade.caldav.get_project(uid) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    query = resolve_collection(params, allowed_sort_fields=ACTIVITY_EVENT_SORT_FIELDS)
    items = _activity_event_items(
        facade,
        project_id=uid,
        kinds=[k.value for k in kind] if kind else None,
        q=query.q,
        sort=query.sort,
    )
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return ActivityEventListOut(items=page, total=total, offset=offset, limit=limit)


@router.post(
    "/projects/{uid}/events",
    response_model=ActivityEventOut,
    status_code=status.HTTP_201_CREATED,
    description=(
        "Append a progress or note record to one project.\n\n"
        "The text cannot be empty. The kind is limited to `progress` "
        "and `note`: the lifecycle kinds (`created`, `status_changed`) "
        "are recorded by the system."
    ),
)
def create_project_event(
    uid: str,
    body: ActivityEventCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> ActivityEventOut:
    """Append one activity event to a project."""
    facade = _facade(subject)
    if facade.caldav.get_project(uid) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        event = facade.record_activity(project_id=uid, text=body.text, kind=body.kind.value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _activity_event_to_wire(event)


# ---------------------------------------------------------------------------
# Recurrence series (ADR-033)
# ---------------------------------------------------------------------------


def _series_update_from_wire(body: RecurrenceSeriesUpdateIn) -> SeriesUpdate:
    """Translate the wire series-update payload into the domain model.

    A field that was not sent keeps the series' current value; a
    field that was sent as ``null`` clears it.
    """
    values = body.patch()
    kwargs: dict[str, Any] = {}
    if "frequency" in values:
        kwargs["frequency"] = RecurrenceFrequency(values["frequency"].value)
    if "interval" in values:
        kwargs["interval"] = values["interval"]
    if "anchor" in values:
        kwargs["anchor"] = RecurrenceAnchor(values["anchor"].value)
    if "start_date" in values:
        kwargs["start_date"] = values["start_date"]
    if "end_date" in values:
        kwargs["end_date"] = values["end_date"]
    if "title" in values:
        kwargs["title"] = values["title"]
    if "description" in values:
        kwargs["description"] = values["description"]
    if "project_id" in values:
        kwargs["project_id"] = values["project_id"]
    if "priority" in values:
        kwargs["priority"] = values["priority"]
    if "duration_minutes" in values:
        kwargs["scheduled_duration"] = values["duration_minutes"]
    if "materialized_future_count" in values:
        kwargs["materialized_future_count"] = values["materialized_future_count"]
    return SeriesUpdate(**kwargs)


@router.get(
    "/recurrences",
    response_model=RecurrenceSeriesListOut,
    description=(
        "List every recurrence series.\n\n"
        "The discovery path: an agent that knows nothing about the series finds them "
        "here, with their rule, their dates, their horizon, their status, and their next "
        "occurrence.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_recurrence_series(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    series_status: Annotated[
        list[str] | None,
        Query(
            alias="status",
            description=(
                "The statuses of the series to return. Repeatable. "
                "One of: " + ", ".join(status.lower() for status in SERIES_STATUSES) + ". "
                "Absent means every status."
            ),
        ),
    ] = None,
) -> RecurrenceSeriesListOut:
    """List every recurrence series. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=SERIES_SORT_FIELDS)
    facade = _facade(subject)
    summaries = facade.caldav.list_series_summaries()
    items = [_series_summary_to_wire(summary) for summary in summaries]
    if query.q:
        needle = query.q.lower()
        items = [i for i in items if needle in (i.title or "").lower()]
    if series_status:
        # The status filter is a multi-select: the parameter is
        # repeatable and the answer is the union of the statuses
        # (ADR-038, convention Q: "equality, many values"). One
        # value still means one status.
        wanted = {value.strip().lower() for value in series_status}
        known = {status.lower() for status in SERIES_STATUSES}
        unknown = wanted - known
        if unknown:
            raise HTTPException(
                status_code=400,
                detail=f"unknown series status: {sorted(unknown)[0]}",
            )
        items = [i for i in items if i.status.lower() in wanted]
    items = sort_items(items, query.sort)
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return RecurrenceSeriesListOut(items=page, total=total, offset=offset, limit=limit)


@router.post("/recurrences/preview", response_model=RecurrencePreviewOut)
def preview_recurrence(
    body: RecurrencePreviewIn,
    subject: Annotated[str, Depends(current_subject)],
) -> RecurrencePreviewOut:
    """Preview the occurrence dates of a recurrence rule.

    The rule is applied to the anchor date, so the client can show the
    user what the recurrence will do before it creates anything. The
    rule itself is the same one the series is created with, so the
    preview and the series cannot drift.
    """
    rule = RecurrenceRule(
        frequency=RecurrenceFrequency(body.frequency.value),
        interval=body.interval,
        anchor=RecurrenceAnchor(body.anchor.value),
    )
    dates = [occurrence_date(body.anchor_date, rule, count) for count in range(1, body.count + 1)]
    return RecurrencePreviewOut(next_occurrence_date=dates[0], occurrence_dates=dates)


@router.get("/recurrences/{series_uid}", response_model=RecurrenceSeriesOut)
def read_recurrence_series(
    series_uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> RecurrenceSeriesOut:
    """Inspect one recurrence series."""
    facade = _facade(subject)
    state = facade.caldav.get_series_state(series_uid)
    if state is None:
        raise HTTPException(status_code=404, detail="Recurrence series not found")
    return RecurrenceSeriesOut(
        uid=state.uid,
        frequency=RecurrenceFrequencyWire(state.frequency.value),
        interval=state.interval,
        anchor=RecurrenceAnchorWire(state.anchor.value),
        start_date=state.start_date,
        end_date=state.end_date,
        materialized_future_count=state.materialized_future_count,
        active=state.active,
        stop_reason=state.stop_reason,
        current_task_uid=state.current_task_uid,
        next_occurrence_date=state.next_occurrence_date,
        future_occurrences=[
            SeriesFutureOccurrenceOut(
                uid=occurrence.uid,
                index=occurrence.index,
                occurrence_date=occurrence.occurrence_date,
            )
            for occurrence in state.future_occurrences
        ],
        template=RecurrenceTemplateOut(
            title=state.template.title,
            description=state.template.description,
            project_id=state.template.project_id,
            priority=state.template.priority,
            scheduled_duration=state.template.scheduled_duration,
            deadline_local_time=(
                state.template.deadline_local_time.isoformat() if state.template.deadline_local_time else None
            ),
            scheduled_local_time=(
                state.template.scheduled_local_time.isoformat() if state.template.scheduled_local_time else None
            ),
            assigned_offset_days=state.template.assigned_offset_days,
            deadline_offset_days=state.template.deadline_offset_days,
            scheduled_offset_days=state.template.scheduled_offset_days,
        ),
    )


@router.patch(
    "/recurrences/{series_uid}",
    response_model=RecurrenceSeriesUpdateOut,
    description=(
        "Apply a series edit.\n\n"
        "The series edit is the only way to change the schedule of a recurrent task: it "
        "re-derives the open occurrences of the series and never touches the completed "
        "history.\n\n"
        "A cancelled series is final (409). An invalid anchor or an end date before the "
        "start date is a 422.\n\n"
        f"{PATCH_DESCRIPTION}"
    ),
)
def update_recurrence_series(
    series_uid: str,
    body: RecurrenceSeriesUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> RecurrenceSeriesUpdateOut:
    """Apply a series edit.

    The patch convention (ADR-038) applies: every field of the body
    is optional and an unset field keeps the current value.
    """
    facade = _facade(subject)
    series = facade.caldav.get_series(series_uid)
    if series is None:
        raise HTTPException(status_code=404, detail="Recurrence series not found")
    if series.stop_reason == "cancelled":
        raise HTTPException(status_code=409, detail="Recurrence series is cancelled and cannot be changed")
    try:
        result = facade.caldav.update_series(series_uid, _series_update_from_wire(body))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return RecurrenceSeriesUpdateOut(
        series_uid=result.series_uid,
        active=result.active,
        end_date=result.end_date,
        materialized_future_count=result.materialized_future_count,
        current_task_uid=result.current_task_uid,
        next_occurrence_date=result.next_occurrence_date,
        updated_task_uids=result.updated_task_uids,
        created_task_uids=result.created_task_uids,
        canceled_task_uids=result.canceled_task_uids,
    )


@router.post("/recurrences/{series_uid}/cancel", response_model=CancelSeriesOut)
def cancel_recurrence_series(
    series_uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> CancelSeriesOut:
    """Cancel a recurrence series.

    Every open occurrence after the current one is cancelled; the
    current occurrence and the completed history stay. The action is
    idempotent.
    """
    facade = _facade(subject)
    if facade.caldav.get_series(series_uid) is None:
        raise HTTPException(status_code=404, detail="Recurrence series not found")
    try:
        result = facade.caldav.cancel_series(series_uid)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return CancelSeriesOut(
        series_uid=result.series_uid,
        canceled_uids=result.canceled_uids,
        active=result.active,
    )


@router.delete("/tasks/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
    cancel_series: Annotated[bool, Query()] = False,
) -> None:
    """Delete one occurrence.

    The occurrence is removed for good: the series keeps running and
    its next occurrence stays scheduled. With ``cancel_series=true``
    the series is cancelled in the same call.
    """
    facade = _facade(subject)
    if not facade.delete_task(uid, cancel_series=cancel_series):
        raise HTTPException(status_code=404, detail="Task not found")


# ---------------------------------------------------------------------------
# Journals
# ---------------------------------------------------------------------------


@router.get(
    "/journals",
    response_model=JournalListOut,
    description=(
        "List the journal entries.\n\n"
        "The `type` filter is repeatable: `?type=daily&type=weekly` answers with the "
        "entries of either type.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_journals(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    entry_types: Annotated[list[str] | None, Query(alias="type")] = None,
    project_id: Annotated[str | None, Query()] = None,
    task_id: Annotated[str | None, Query()] = None,
    reference_date_start: Annotated[str | None, Query(alias="date_start")] = None,
    reference_date_end: Annotated[str | None, Query(alias="date_end")] = None,
) -> JournalListOut:
    """List the journal entries. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=JOURNAL_SORT_FIELDS, default_order="desc")
    facade = _facade(subject)
    project_names = _project_name_lookup(facade)
    all_entries = facade.journal.list_entries()

    if entry_types:
        # The type filter is a multi-select: the parameter is
        # repeatable and the answer is the union of the types
        # (ADR-038, convention Q: "equality, many values"). One
        # value still means one type.
        wanted: set[EntryType] = set()
        for raw in entry_types:
            try:
                wanted.add(EntryType(raw))
            except ValueError as e:
                raise HTTPException(status_code=400, detail=f"unknown entry_type: {raw}") from e
        all_entries = [e for e in all_entries if e.type in wanted]

    if reference_date_start:
        start = datetime.fromisoformat(reference_date_start).date()
        all_entries = [
            e for e in all_entries if (e.reference_date if e.reference_date is not None else e.date) >= start
        ]
    if reference_date_end:
        end = datetime.fromisoformat(reference_date_end).date()
        all_entries = [e for e in all_entries if (e.reference_date if e.reference_date is not None else e.date) <= end]

    if query.q:
        needle = query.q.lower()
        all_entries = [e for e in all_entries if (e.title and needle in e.title.lower()) or needle in e.content.lower()]

    if project_id:
        name_to_match = next((n for uid, n in project_names.items() if uid == project_id), None)
        if name_to_match is None:
            all_entries = []
        else:
            needle = f"> Project: {name_to_match}"
            all_entries = [e for e in all_entries if needle in e.content]

    all_wire = [_journal_to_wire(e, project_names) for e in all_entries]
    if project_id is not None:
        all_wire = [i for i in all_wire if i.project_id == project_id]
    if task_id is not None:
        # Exact match on the stored task UID. The link lives in the
        # entry frontmatter, not in the body, so no name lookup is
        # needed here.
        all_wire = [i for i in all_wire if i.task_id == task_id]
    all_wire = sort_items(all_wire, query.sort)
    page, total, offset, limit = paginate(all_wire, query.offset, query.limit)
    return JournalListOut(
        items=page,
        total=total,
        offset=offset,
        limit=limit,
    )


@router.post("/journals", response_model=JournalEntryOut, status_code=status.HTTP_201_CREATED)
def create_journal(
    body: JournalEntryCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> JournalEntryOut:
    """Create a journal entry.

    The date is the entry's creation date and is not editable
    afterwards. A `task_id` or a `project_id` links the entry to that
    task or project.
    """
    facade = _facade(subject)
    project_names = _project_name_lookup(facade)
    content = body.content
    if body.project_id is not None:
        if body.project_id not in project_names:
            raise HTTPException(
                status_code=400,
                detail=f"unknown project_id: {body.project_id}",
            )
        content = _apply_project_footer(content, body.project_id, project_names)

    task_id = body.task_id
    if task_id is not None and facade.caldav.get_task(task_id) is None:
        raise HTTPException(
            status_code=400,
            detail=f"unknown task_id: {task_id}",
        )

    entry = Entry(
        date=body.date,
        reference_date=body.reference_date,
        title=body.title,
        type=body.type,
        task_id=task_id,
        content=content,
    )
    try:
        facade.journal.save_entry(entry)
    except ValueError as exc:
        # Periodic uniqueness (or explicit reference_date mismatch).
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    saved = facade.journal.get_entry(entry.uid)
    if saved is None:
        raise HTTPException(status_code=500, detail="Failed to read back created entry")
    return _journal_to_wire(saved, project_names)


@router.get("/journals/period", response_model=JournalPeriodOut)
def read_journal_period(
    subject: Annotated[str, Depends(current_subject)],
    entry_type: Annotated[EntryType, Query(alias="type")] = EntryType.DAILY,
    on_date: Annotated[date | None, Query(alias="date")] = None,
) -> JournalPeriodOut:
    """The entry that owns a period.

    The period anchor is normalized by the journal facade: the day
    itself for a daily or a briefing entry, the Monday of the week
    for a weekly one, the first of the month for a monthly one and
    January 1 for a yearly one.

    The entry is ``None`` when the period has no entry yet, so the
    caller can create one.

    This route is declared **before** ``GET /journals/{uid}``:
    FastAPI matches the routes in declaration order, so a
    ``/journals/period`` declared after it would be read as the entry
    whose uid is the literal string "period" (ADR-038, the
    route-ordering rule).
    """
    facade = _facade(subject)
    # The day is resolved per request: a default evaluated when the
    # module was imported would freeze the "today" of the server's
    # start-up.
    the_day = on_date if on_date is not None else date.today()
    entry = facade.journal.find_for_period(entry_type, the_day)
    project_names = _project_name_lookup(facade)
    return JournalPeriodOut(
        type=entry_type,
        date=the_day,
        reference_date=entry.reference_date if entry is not None else None,
        entry=_journal_to_wire(entry, project_names) if entry is not None else None,
    )


@router.get("/journals/{uid}", response_model=JournalEntryOut)
def read_journal(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> JournalEntryOut:
    """Read one journal entry."""
    facade = _facade(subject)
    entry = facade.journal.get_entry(uid)
    if entry is None:
        raise HTTPException(status_code=404, detail="Journal entry not found")
    return _journal_to_wire(entry, _project_name_lookup(facade))


@router.patch(
    "/journals/{uid}",
    response_model=JournalEntryOut,
    description=f"Patch one journal entry.\n\n{PATCH_DESCRIPTION}",
)
def update_journal(
    uid: str,
    body: JournalEntryUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> JournalEntryOut:
    """Patch one journal entry. The patch convention (ADR-038) applies."""
    facade = _facade(subject)
    existing = facade.journal.get_entry(uid)
    if existing is None:
        raise HTTPException(status_code=404, detail="Journal entry not found")

    project_names = _project_name_lookup(facade)
    values = body.patch()

    title = values["title"] if "title" in values else existing.title
    content = values["content"] if "content" in values else existing.content
    # ``date`` and ``reference_date`` are creation-time only. The
    # update wire model intentionally does not accept them; using
    # ``existing`` keeps the period anchor stable across edits.
    type_ = existing.type

    if "project_id" in values:
        new_uid: str | None = values["project_id"]
        if new_uid is not None and new_uid not in project_names:
            raise HTTPException(
                status_code=400,
                detail=f"unknown project_id: {new_uid}",
            )
        content = _apply_project_footer(content, new_uid, project_names)

    # The task link is preserved when the field is omitted. Only a
    # newly supplied UID is validated, so an entry that points at a
    # deleted task can still be edited.
    task_id = existing.task_id
    if "task_id" in values:
        task_id = values["task_id"]
        if task_id is not None and facade.caldav.get_task(task_id) is None:
            raise HTTPException(
                status_code=400,
                detail=f"unknown task_id: {task_id}",
            )

    entry = Entry(
        uid=uid,
        date=existing.date,
        reference_date=existing.reference_date,
        title=title,
        type=type_,
        task_id=task_id,
        content=content,
    )
    try:
        facade.journal.save_entry(entry)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    saved = facade.journal.get_entry(uid)
    if saved is None:
        raise HTTPException(status_code=500, detail="Failed to read back updated entry")
    return _journal_to_wire(saved, project_names)


@router.delete("/journals/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_journal(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> None:
    """Delete one journal entry."""
    facade = _facade(subject)
    if not facade.journal.delete_entry(uid):
        raise HTTPException(status_code=404, detail="Journal entry not found")


# ---------------------------------------------------------------------------
# Time log (read-only)
# ---------------------------------------------------------------------------


def _time_log_to_wire(entry) -> TimeLogEntryOut:
    return TimeLogEntryOut.model_validate(entry)


@router.get(
    "/time_log",
    response_model=TimeLogListOut,
    description=(
        "List the time log entries.\n\n"
        "With no filters the endpoint returns every entry, completed and in-progress "
        "alike. `active_only=true` narrows the result to in-progress sessions, and "
        "`status=X` exact-matches one status value. Sending no filter is therefore not "
        "the same as asking for completed records only: pass `status=completed` for "
        "that.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_time_log(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    task_id: Annotated[str | None, Query()] = None,
    time_log_status: Annotated[list[Status] | None, Query(alias="status")] = None,
    active_only: Annotated[bool, Query()] = False,
) -> TimeLogListOut:
    """List the time log entries. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=TIME_LOG_SORT_FIELDS)
    facade = _facade(subject)
    statuses = [wire_to_task_status(s) for s in time_log_status] if time_log_status else None
    # No explicit filter means "everything"; the caldav default
    # (completed only) stays untouched for its internal callers.
    scope = "all" if not active_only and statuses is None else "completed"
    all_entries = facade.caldav.list_time_log(
        task_id=task_id,
        status=statuses[0] if statuses and len(statuses) == 1 else None,
        active_only=active_only,
        scope=scope,
    )
    if statuses and len(statuses) > 1:
        all_entries = [e for e in all_entries if e.status in statuses]
    items = [_time_log_to_wire(e) for e in all_entries]
    if query.q:
        needle = query.q.lower()
        items = [i for i in items if needle in i.label.lower()]
    items = sort_items(items, query.sort)
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return TimeLogListOut(
        items=page,
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get("/time_log/active", response_model=ActiveSessionsOut)
def list_active_time_log(
    subject: Annotated[str, Depends(current_subject)],
) -> ActiveSessionsOut:
    """The running focus sessions.

    The clock's route. It answers with exactly what the clock needs:
    the running sessions (a time log entry whose status is not
    ``completed``), newest first, and the number of them. It is not
    the list endpoint with a different name: the list endpoint is a
    page of the full payload, and the clock polls it on every route
    of the app every five seconds.

    The route is declared **before** ``GET /time_log/{uid}`` on
    purpose: FastAPI matches the routes in declaration order, so a
    literal route declared after a ``{uid}`` route is unreachable
    and "active" would be read as a uid.
    """
    facade = _facade(subject)
    entries = facade.caldav.list_time_log(active_only=True, scope="all")
    # The most recent session first: the clock shows the newest one.
    entries.sort(key=lambda entry: (entry.start, entry.uid), reverse=True)
    sessions = [_active_session_to_wire(facade, entry) for entry in entries]
    return ActiveSessionsOut(sessions=sessions, count=len(sessions))


def _active_session_to_wire(facade: Facade, entry) -> ActiveSessionOut:
    """One running session, in the clock's shape.

    The aligned task's title is resolved here, so the clock needs one
    request and no second lookup. A task that was deleted in the
    meantime leaves the title empty; the uid is still there.
    """
    task_title = None
    if entry.task_id is not None:
        task = facade.caldav.get_task(entry.task_id)
        if task is not None:
            task_title = task.title
    return ActiveSessionOut(
        uid=entry.uid,
        label=entry.label,
        start=entry.start,
        due=entry.due,
        mode=TimeLogModeWire(entry.mode.value),
        status=TimeLogStatusWire(entry.status.value),
        category=entry.category,
        task_id=entry.task_id,
        task_title=task_title,
        description=entry.description,
        last_milestone_minutes=entry.last_milestone_minutes or 0,
    )


@router.get("/time_log/{uid}", response_model=TimeLogEntryOut)
def read_time_log(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> TimeLogEntryOut:
    """Read one time log entry: a logged session, running or finished."""
    facade = _facade(subject)
    entry = facade.caldav.get_time_log_entry(uid)
    if entry is None:
        raise HTTPException(status_code=404, detail="Time log entry not found")
    return _time_log_to_wire(entry)


@router.patch(
    "/time_log/{uid}",
    response_model=TimeLogEntryOut,
    description=(
        "Edit a logged focus session.\n\n"
        "The label, the start, the status, the mode and the category cannot be emptied.\n\n"
        f"{PATCH_DESCRIPTION}"
    ),
)
def update_time_log(
    uid: str,
    body: TimeLogEntryUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TimeLogEntryOut:
    """Edit a logged focus session. The patch convention (ADR-038) applies."""
    facade = _facade(subject)
    if facade.caldav.get_time_log_entry(uid) is None:
        raise HTTPException(status_code=404, detail="Time log entry not found")
    values = body.patch()
    updated = facade.caldav.update_time_log_entry(uid, TimeLogEntryUpdate(**values))
    if updated is None:
        raise HTTPException(status_code=404, detail="Time log entry not found")
    return _time_log_to_wire(updated)


# ---------------------------------------------------------------------------
# Focus sessions (start / stop / lodge / discard)
# ---------------------------------------------------------------------------


def _ensure_task_exists(facade: Facade, task_id: str | None) -> None:
    """400 when a provided ``task_id`` does not name a real task.

    Omitted task ids pass through; the storage layer does no FK
    validation, so a dangling id would silently round-trip forever.
    """
    if task_id is not None and facade.caldav.get_task(task_id) is None:
        raise HTTPException(status_code=400, detail=f"unknown task_id: {task_id}")


@router.post("/time_log", response_model=TimeLogEntryOut, status_code=status.HTTP_201_CREATED)
def start_focus_session(
    body: FocusSessionStartIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TimeLogEntryOut | JSONResponse:
    """Start a new focus session (countdown or countup).

    Countdown sessions auto-stop when the due time passes (the
    server-side focus scheduler). An aligned task is flipped to
    IN_PROGRESS. A provided ``task_id`` must name an existing task
    (400 otherwise).

    A client-supplied ``uid`` makes the start get-or-create
    (ADR-060 S1): an existing entry returns 200 with the current
    resource. A client-supplied ``start`` records the real start
    (S2), and a replayed start does not fire the notification (S5).
    """
    facade = _facade(subject)
    _ensure_task_exists(facade, body.task_id)
    # Get-or-create: a client-supplied uid that already names an
    # entry returns it unchanged with 200, not a second session.
    if body.uid is not None:
        existing = facade.caldav.get_time_log_entry(body.uid)
        if existing is not None:
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content=_time_log_to_wire(existing).model_dump(mode="json"),
            )
    try:
        entry = facade.start_session(
            label=body.label,
            mode=body.mode.value,
            duration_minutes=body.duration_minutes,
            category=body.category.value if body.category is not None else None,
            task_id=body.task_id,
            description=body.description,
            uid=body.uid,
            start=body.start,
            replay=body.replay,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _time_log_to_wire(entry)


@router.post("/time_log/completed", response_model=TimeLogEntryOut, status_code=status.HTTP_201_CREATED)
def lodge_completed_focus_session(
    body: FocusSessionLodgeIn,
    subject: Annotated[str, Depends(current_subject)],
) -> TimeLogEntryOut:
    """Lodge a completed focus session (retrospective logging).

    Records a session that has already finished, e.g. to backfill a
    session the user did not track live. Fires the XP event for the
    session duration. A provided ``task_id`` must name an existing
    task (400 otherwise).

    ``complete_task`` completes the aligned task as well, in the same
    request: the user says the work is done when they log it.
    """
    facade = _facade(subject)
    _ensure_task_exists(facade, body.task_id)
    entry = facade.lodge_completed_session(
        label=body.label,
        start=body.start,
        duration_minutes=body.duration_minutes,
        category=body.category.value if body.category is not None else None,
        task_id=body.task_id,
        description=body.description,
    )
    if body.complete_task and body.task_id is not None:
        facade.complete_task(body.task_id)
    return _time_log_to_wire(entry)


@router.post("/time_log/{uid}/stop", response_model=TimeLogEntryOut)
def stop_focus_session(
    uid: str,
    body: FocusSessionStopIn | None,
    subject: Annotated[str, Depends(current_subject)],
) -> TimeLogEntryOut:
    """Stop a running focus session and fire its XP event.

    Returns 409 when the session was stopped concurrently by
    another device (If-Match race loss).
    """
    facade = _facade(subject)
    existing = facade.caldav.get_time_log_entry(uid)
    if existing is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if existing.status == TimeLogStatus.COMPLETED:
        raise HTTPException(status_code=409, detail="Session already completed")
    completed_at = body.completed_at if body is not None and body.completed_at is not None else datetime.now(UTC)
    # The category is passed as the enum, not as its string: the
    # domain writes it onto the entry, and the iCal layer reads
    # ``entry.category.value``.
    category = body.category if body is not None else None
    updated = facade.stop_session(
        uid,
        completed_at=completed_at,
        category=category,
    )
    if updated is None:
        raise HTTPException(status_code=409, detail="Session was modified concurrently")
    return _time_log_to_wire(updated)


@router.delete("/time_log/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def discard_focus_session(
    uid: str,
    subject: Annotated[str, Depends(current_subject)],
) -> None:
    """Delete a running focus session without recording it."""
    facade = _facade(subject)
    existing = facade.caldav.get_time_log_entry(uid)
    if existing is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if not facade.discard_session(uid):
        raise HTTPException(status_code=404, detail="Session not found")


# ---------------------------------------------------------------------------
# Category inference
# ---------------------------------------------------------------------------


@router.post("/categories/infer", response_model=CategoryInferOut)
def infer_session_category(
    body: CategoryInferIn,
    subject: Annotated[str, Depends(current_subject)],
) -> CategoryInferOut:
    """The category a session would be saved as.

    The inference is the domain's (ADR-014's category rules): an
    aligned task means ``work``, then the history of the same label,
    then the keyword rules. The answer is ``null`` when there is no
    confident signal; the caller decides the fallback (the focus page
    falls back to ``personal``).
    """
    facade = _facade(subject)
    inferred = CategoryFacade(facade.caldav).infer(body.label, body.task_id)
    return CategoryInferOut(category=inferred)


# ---------------------------------------------------------------------------
# Statistics (read-only)
# ---------------------------------------------------------------------------


@router.get("/statistics", response_model=StatisticsOut)
def get_statistics(
    subject: Annotated[str, Depends(current_subject)],
    period: Annotated[StatisticsPeriod, Query()] = StatisticsPeriod.THIS_WEEK,
    week: Annotated[date | None, Query()] = None,
    month: Annotated[str | None, Query()] = None,
    top_n: Annotated[int, Query(ge=1, le=100)] = 10,
    recent_limit: Annotated[int, Query(ge=1, le=200)] = 20,
) -> StatisticsOut:
    """Pre-computed statistics rollup for completed focus sessions.

    Mirrors the Statistics page (KPIs, daily activity, by-task,
    recent sessions). ``period`` filters every section of the
    response; there is no period-independent section. Default is
    ``this-week`` to match the UI. ``top_n`` and ``recent_limit``
    override the default 10/20 caps for the by-task and
    recent-sessions lists.

    The scorecard carries the now part (today, the current work week,
    the streak, the trailing seven nights) and the window the page
    asked for: ``week`` anchors a ``this-week`` window to any day of
    it (moved to its Monday), ``month`` anchors a ``this-month``
    window as ``YYYY-MM``. Without an anchor the current week or the
    current month is used, so the old links keep working.
    """
    facade = _facade(subject)
    # The sessions and the tasks, etag-cached: the day rows and the
    # by-task / recent sections all read from these same objects, so a
    # refresh costs two bounded queries, never one per dirty day, and
    # unchanged collections cost a PROPFIND instead of a REPORT.
    completed, tasks = fetch_collections(facade.caldav)
    all_task_titles = {t.uid: t.title for t in tasks}
    today = date.today()

    month_anchor = _parse_month_anchor(month)
    stats_period = StatsPeriod(period.value)
    window = window_for(stats_period, today, week=week, month=month_anchor)
    bounds = bounds_for(window)

    # ---- Day rows: KPIs, daily, by-category, tasks, cycle time, scorecard
    # The day-row window is [first_day, last_day] inclusive. Fixed periods
    # take the window's local span; all-time is bound by the data span
    # (earliest session day to today), matching the old rollup and keeping
    # the read from iterating back to the epoch.
    last_day = to_local(bounds.end).date() - timedelta(days=1) if bounds.end is not None else today
    if period == StatisticsPeriod.ALL_TIME:
        first_day = today
        for e in completed:
            if e.start is not None:
                first_day = min(first_day, to_local(e.start).date())
    else:
        first_day = to_local(bounds.start).date()
    rows = days_for_window(
        facade.configs.paths.data,
        facade.caldav,
        first_day,
        last_day + timedelta(days=1),
        entries=completed,
        tasks=tasks,
    )

    # The scorecard spans the full data range, because a streak and a
    # rolling 30 ignore the selected period: earliest logged activity
    # day to today. No activity means today only.
    scorecard_start = earliest_activity_day(completed) or today
    scorecard_rows = days_for_window(
        facade.configs.paths.data,
        facade.caldav,
        scorecard_start,
        last_day + timedelta(days=1),
        entries=completed,
        tasks=tasks,
    )
    scorecard = compute_scorecard(scorecard_rows, today=today)

    # The window's readings read the day rows of the window (and of the
    # previous window, for the delta). The hourly accumulation buckets
    # are the one reading the day-row cache does not hold: they are
    # split from the completed time log this request already fetched.
    window_rows = days_for_window(
        facade.configs.paths.data,
        facade.caldav,
        window.start - timedelta(days=31),
        window.end + timedelta(days=1),
        entries=completed,
        tasks=tasks,
    )
    buckets = None
    if window.kind == "day":
        buckets = [
            ScorecardBucket(
                day=window.start,
                hour=hour,
                minutes_by_category={cat.value: round(minutes, 1) for cat, minutes in hour_minutes.items()},
            )
            for hour, hour_minutes in hourly_buckets(completed, window.start)
        ]
    window_reading = compute_window(window_rows, window, today=today, buckets=buckets)
    window_out = _window_out(window_reading)

    # ---- by-task and recent: session-shaped, computed from the window's
    # session list (the day rows carry no per-session labels or titles).
    in_period = [
        e
        for e in completed
        if e.start is not None and e.start >= bounds.start and (bounds.end is None or e.start < bounds.end)
    ]
    by_task_map: dict[str, dict] = {}
    for e in in_period:
        if e.task_id is None:
            continue
        secs = duration_seconds(e)
        bucket = by_task_map.get(e.task_id)
        if bucket is None:
            by_task_map[e.task_id] = {
                "title": all_task_titles.get(e.task_id, "(deleted)"),
                "count": 1,
                "total": secs,
            }
        else:
            bucket["count"] += 1
            bucket["total"] += secs
    ranked = sorted(by_task_map.values(), key=lambda b: b["total"], reverse=True)[:top_n]
    by_task = [
        ByTaskOut(
            title=b["title"],
            count=b["count"],
            total_seconds=b["total"],
            avg_seconds=b["total"] / b["count"],
        )
        for b in ranked
    ]
    recent_sorted = sorted(in_period, key=lambda e: e.start, reverse=True)[:recent_limit]
    recent = [
        RecentSessionOut(
            uid=e.uid,
            start=e.start,
            label=e.label,
            task_title=(all_task_titles.get(e.task_id, "(deleted)") if e.task_id is not None else ""),
            mode=e.mode,
            duration_seconds=duration_seconds(e),
            category=e.category,
        )
        for e in recent_sorted
    ]

    # ---- KPIs / daily / by-category from the window's day rows.
    total_seconds = sum(sum(r.minutes_by_category.values()) for r in rows.values())
    total_minutes = round(total_seconds / 60.0, 1)
    session_count = sum(r.session_count for r in rows.values())
    by_category = [
        ByCategoryOut(
            category=cat,
            total_seconds=round(sum(r.minutes_by_category.get(cat, 0.0) for r in rows.values()), 1),
            count=sum(1 for e in in_period if e.category == cat),
        )
        for cat in TimeLogCategory
    ]
    by_category.sort(key=lambda b: b.total_seconds, reverse=True)

    return StatisticsOut(
        period=period,
        kpis=KpisOut(
            total_minutes=total_minutes,
            session_count=session_count,
            avg_minutes=round(total_minutes / session_count, 1) if session_count else 0.0,
            tasks_touched=len({e.task_id for e in in_period if e.task_id is not None}),
            minutes_by_category={
                cat.value: round(sum(r.minutes_by_category.get(cat, 0.0) for r in rows.values()) / 60.0, 1)
                for cat in TimeLogCategory
            },
        ),
        tasks_completed=sum(r.tasks_completed for r in rows.values()),
        tasks_created=sum(r.tasks_created for r in rows.values()),
        cycle_time_median_minutes=window_reading.cycle_time.median_minutes,
        cycle_time_p85_minutes=window_reading.cycle_time.p85_minutes,
        daily=[
            DailyPointOut(
                day=d,
                minutes=round(sum(r.minutes_by_category.values()) / 60.0, 1),
                minutes_by_category={
                    cat.value: round(r.minutes_by_category.get(cat, 0.0) / 60.0, 1) for cat in TimeLogCategory
                },
            )
            for d, r in sorted(rows.items())
        ],
        by_task=by_task,
        by_category=by_category,
        recent=recent,
        scorecard=ScorecardOut(
            as_of=scorecard.as_of,
            day=ScorecardDayOut(**scorecard.day.__dict__),
            current_week=ScorecardWeekOut(**scorecard.current_week.__dict__),
            rolling=ScorecardRollingOut(**scorecard.rolling.__dict__),
            sleep_nights=[ScorecardSleepNightOut(**sn.__dict__) for sn in scorecard.sleep_nights],
            window=window_out,
        ),
    )


def _parse_month_anchor(month: str | None) -> tuple[int, int] | None:
    """Parse a ``YYYY-MM`` month anchor, or ``None`` when absent.

    A malformed value is a 422, not a fallback: a month the caller
    typed is a request the page should not silently reinterpret.
    """
    if month is None:
        return None
    match = re.fullmatch(r"(\d{4})-(\d{2})", month)
    if not match:
        raise HTTPException(status_code=422, detail="month must be YYYY-MM")
    year, month_number = int(match.group(1)), int(match.group(2))
    if not 1 <= month_number <= 12:
        raise HTTPException(status_code=422, detail="month must be YYYY-MM")
    return (year, month_number)


def _window_out(window) -> ScorecardWindowOut:
    """Serialise a :class:`ScorecardWindow` to its wire model."""
    return ScorecardWindowOut(
        kind=window.kind,
        start=window.start,
        end=window.end,
        work_minutes=window.work_minutes,
        work_level=window.work_level,
        work_minutes_per_work_day=window.work_minutes_per_work_day,
        active_days=window.active_days,
        active_days_level=window.active_days_level,
        floor_days=window.floor_days,
        floor_days_level=window.floor_days_level,
        gym_days=window.gym_days,
        gym_days_level=window.gym_days_level,
        learning_days=window.learning_days,
        learning_days_level=window.learning_days_level,
        late_start_days=window.late_start_days,
        median_start_lag_minutes=window.median_start_lag_minutes,
        tasks_completed=window.tasks_completed,
        tasks_completed_level=window.tasks_completed_level,
        family_minutes=window.family_minutes,
        family_level=window.family_level,
        delta_minutes=window.delta_minutes,
        minutes_by_category=window.minutes_by_category,
        work_minutes_total=window.work_minutes_total,
        non_work_minutes_total=window.non_work_minutes_total,
        work_to_life_ratio=window.work_to_life_ratio,
        cycle_time=ScorecardCycleOut(**window.cycle_time.__dict__),
        days=[ScorecardWindowDayOut(**d.__dict__) for d in window.days],
        nights=[ScorecardSleepNightOut(**n.__dict__) for n in window.nights],
        buckets=[
            ScorecardBucketOut(
                day=b.day,
                hour=b.hour,
                minutes_by_category=b.minutes_by_category,
            )
            for b in window.buckets
        ],
    )


# ---------------------------------------------------------------------------
# The calendar events
# ---------------------------------------------------------------------------


def _event_to_wire(event) -> EventOut:
    """Translate an :class:`Event` entity to the wire model."""
    return EventOut(
        uid=event.uid,
        summary=event.summary,
        start=event.start,
        end=event.end,
        location=event.location,
        description=event.description,
        status=EventStatusWire(event.status.value),
        task_id=event.task_id,
        created=event.created,
        modified=event.modified,
    )


def _default_event_sort() -> tuple[SortLevel, ...]:
    """The default sort of the event list: the start, then the uid."""
    return (SortLevel(field="start"), SortLevel(field="uid"))


def _event_overlaps(event, start: datetime | None, end: datetime | None) -> bool:
    """True when the event's span overlaps the half-open window.

    The window is ``[start, end)``: an event that ends exactly at the
    window's start is outside it, and so is an event that starts
    exactly at the window's end. The CalDAV time-range (RFC 4791 9.9)
    is inclusive on both ends, so the window is applied again here and
    is the source of truth for the answer.
    """
    if start is not None and event.end <= start:
        return False
    if end is not None and event.start >= end:
        return False
    return True


@router.get(
    "/events",
    response_model=EventListOut,
    description=(
        "List the calendar events of a window.\n\n"
        "The window is the `start` and `end` pair; both are optional and an absent window "
        "means every event. The window is half-open, so an event that starts exactly at "
        "`end` is outside it.\n\n"
        "The two bounds are the window of the collection itself, not a filter on one field "
        "of an event, so they are named `start` and `end` and not `start_start` and "
        "`start_end`.\n\n"
        "The free-text filter matches the summary and the description. The default sort is "
        "the start, then the uid.\n\n"
        f"{COLLECTION_DESCRIPTION}"
    ),
)
def list_events(
    subject: Annotated[str, Depends(current_subject)],
    params: Annotated[CollectionParams, Depends(collection_params)],
    start: Annotated[
        datetime | None,
        Query(description="The start of the window. The window is half-open: [start, end)."),
    ] = None,
    end: Annotated[
        datetime | None,
        Query(description="The end of the window. The window is half-open: [start, end)."),
    ] = None,
    status: Annotated[
        list[EventStatusWire] | None,
        Query(description="The event statuses. Repeatable. Every status when absent."),
    ] = None,
) -> EventListOut:
    """List the calendar events of a window. The collection convention (ADR-038) applies."""
    query = resolve_collection(params, allowed_sort_fields=EVENT_SORT_FIELDS)
    facade = _facade(subject)
    events = facade.caldav.list_events(start=start, end=end)

    if start is not None or end is not None:
        events = [e for e in events if _event_overlaps(e, start, end)]

    if status:
        wanted = {value.value for value in status}
        events = [e for e in events if e.status.value in wanted]

    if query.q:
        needle = query.q.lower()
        events = [
            e
            for e in events
            if needle in e.summary.lower() or (e.description is not None and needle in e.description.lower())
        ]

    items = [_event_to_wire(e) for e in events]
    items = sort_items(items, query.sort if query.sort else _default_event_sort())
    page, total, offset, limit = paginate(items, query.offset, query.limit)
    return EventListOut(items=page, total=total, offset=offset, limit=limit)
