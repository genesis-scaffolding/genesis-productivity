"""Wire-shape Pydantic models for the agent API.

The agent extension speaks these names over HTTP. Internally, the
caller translates to/from the genesis entity models in
``genesis.entities``.

Datetime format: ``YYYY-MM-DDTHH:MM:SS.mmmZ`` (3-decimal, Z suffix).
Implemented as a shared Pydantic annotation so wire datetimes
serialise the same way everywhere.

Note on the journal wire model: the entity calls the calendar day
field ``date`` (see :class:`genesis.journal.facade.Entry`). The wire
model also uses ``date`` for clarity. Because the field name
collides with the ``datetime.date`` class, we annotate with the
fully-qualified ``datetime.date`` everywhere.

Note on the recurrence wire model (ADR-033): a task may carry a
``recurrence`` block. Its fields are the series UID, the rule, the
occurrence date and index of the task, the effective materialized
horizon of the series, whether the series is still active, and the
role of the occurrence in the series. There is no edit scope on a task
update: an occurrence edit touches one occurrence, and the series is
edited through the series endpoints.
"""

import datetime
from datetime import UTC, date
from datetime import datetime as _datetime
from enum import StrEnum
from typing import Annotated, Any, ClassVar

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, PlainSerializer, field_validator

from ..category.enums import TimeLogCategory
from ..entities import ProjectStatus, TaskStatus, TimeLogMode, TimeLogStatus
from ..journal.facade import EntryType
from ..profile import ProfileTarget
from .patch import PatchBody

# ---------------------------------------------------------------------------
# Shared descriptions (ADR-038)
# ---------------------------------------------------------------------------

# The one text every collection endpoint states, so the rules cannot
# drift from one endpoint to the next.
COLLECTION_DESCRIPTION = (
    "The response is the collection envelope: `items`, `total` (the number of rows that match the filters, "
    "before the page is cut), `offset` and `limit`. "
    "Pagination: `limit` (default 50, max 500) and `offset`. "
    "Sorting: the repeatable `sort` parameter, one `field[:asc|desc]` entry per sort level. "
    "Free text: `q`. "
    "The legacy `search_query` and `sort_by` + `order` names still work as deprecated aliases."
)

# The one text every patch endpoint states.
PATCH_DESCRIPTION = (
    "A patch body: a key that is absent is not patched, a key that is present with the value `null` clears "
    "the field, and a key that is present with a value sets it. An unknown key is a 422. The response is the "
    "whole resource after the patch."
)


# ---------------------------------------------------------------------------
# Tag and backlog-state validation (ADR-048)
# ---------------------------------------------------------------------------


def _reject_comma(value: str, what: str) -> str:
    """Refuse a value that carries the separator of the storage encoding.

    The tags ride as one comma-separated ``X-TAGS`` property and the
    backlog states as one comma-separated ``X-BACKLOG-STATES``
    property. A value that carries a comma would be split into two on
    the way in and would come back as two values, so the API refuses
    it instead of losing the difference.
    """
    if "," in value:
        raise ValueError(
            f"a {what} must not contain a comma: the comma separates the values in the storage encoding",
        )
    return value


def _validate_tags(tags: list[str] | None) -> list[str] | None:
    """Validate a tag list. ``None`` means "the field was not sent"."""
    if tags is None:
        return None
    return [_reject_comma(tag, "tag") for tag in tags]


def _validate_states(states: list[str]) -> list[str]:
    """Validate the states of a backlog spec."""
    return [_reject_comma(state, "backlog state") for state in states]


TagList = Annotated[list[str] | None, AfterValidator(_validate_tags)]
"""A tag list. ``None`` means the field was not sent."""

StateList = Annotated[list[str], AfterValidator(_validate_states)]
"""The states of a backlog spec."""


# ---------------------------------------------------------------------------
# Datetime serialization
# ---------------------------------------------------------------------------


def _format_utc_z(dt: _datetime) -> str:
    """Render a tz-aware datetime as ``YYYY-MM-DDTHH:MM:SS.mmmZ``."""
    utc = dt.astimezone(UTC)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


UtcDateTime = Annotated[
    _datetime,
    PlainSerializer(lambda dt: _format_utc_z(dt), when_used="json"),
]


# ---------------------------------------------------------------------------
# Re-exports / wire enums
# ---------------------------------------------------------------------------


class Status(StrEnum):
    """Wire-side mirror of ``TaskStatus``. Values match the iCal form
    so storage and wire stay aligned.
    """

    NEEDS_ACTION = "needs-action"
    IN_PROGRESS = "in-progress"
    COMPLETED = "completed"
    CANCELED = "canceled"


# Map wire enum to entity enum.
STATUS_TO_TASK_ENTITY = {
    Status.NEEDS_ACTION: TaskStatus.NEEDS_ACTION,
    Status.IN_PROGRESS: TaskStatus.IN_PROGRESS,
    Status.COMPLETED: TaskStatus.COMPLETED,
    Status.CANCELED: TaskStatus.CANCELED,
}
STATUS_TO_PROJECT_ENTITY = {
    Status.NEEDS_ACTION: ProjectStatus.NEEDS_ACTION,
    Status.IN_PROGRESS: ProjectStatus.IN_PROGRESS,
    Status.COMPLETED: ProjectStatus.COMPLETED,
    Status.CANCELED: ProjectStatus.CANCELED,
}
TASK_STATUS_TO_WIRE = {v: k for k, v in STATUS_TO_TASK_ENTITY.items()}
PROJECT_STATUS_TO_WIRE = {v: k for k, v in STATUS_TO_PROJECT_ENTITY.items()}


def wire_to_task_status(s: Status) -> TaskStatus:
    return STATUS_TO_TASK_ENTITY[s]


def wire_to_project_status(s: Status) -> ProjectStatus:
    return STATUS_TO_PROJECT_ENTITY[s]


# Wire-side journal type re-exported as a string-valued alias.
# The entity's EntryType values (``daily | weekly | monthly | yearly |
# project | misc``) are the wire values; no mapping is required.
JournalWireType = EntryType


# ---------------------------------------------------------------------------
# Project
# ---------------------------------------------------------------------------


class BacklogIn(BaseModel):
    """The backlog designation of a project (ADR-048).

    ``type`` is the free-form kind of backlog; ``states`` are the
    allowed states (phases). The object is passive: no transition
    rules and no validation against task tags live here.
    """

    type: str = Field(..., min_length=1, description="The free-form kind of backlog, e.g. 'se'.")
    states: StateList = Field(default_factory=list, description="The allowed states (phases), free-form.")


class BacklogOut(BaseModel):
    """The backlog designation of a project, on the wire."""

    type: str
    states: list[str]


class ProjectCreateIn(BaseModel):
    name: str
    description: str | None = None
    status: Status = Status.NEEDS_ACTION
    start_date: datetime.date | None = None
    deadline: datetime.date | None = None
    tags: TagList = None
    backlog: BacklogIn | None = None


class ProjectUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/productivity/projects/{uid}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The
    name and the status cannot be empty.

    ``tags`` is a whole-list replace: an empty list clears the tags,
    and an explicit ``null`` is a 422 (the field is not clearable;
    send an empty list instead). ``backlog`` is clearable: an
    explicit ``null`` removes the backlog designation.
    """

    name: str | None = None
    description: str | None = None
    status: Status | None = None
    start_date: datetime.date | None = None
    deadline: datetime.date | None = None
    tags: TagList = None
    backlog: BacklogIn | None = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset({"description", "start_date", "deadline", "backlog"})


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uid: str
    name: str
    description: str | None
    status: Status
    start_date: datetime.date | None
    deadline: datetime.date | None
    tags: list[str]
    backlog: BacklogOut | None
    created: UtcDateTime | None
    modified: UtcDateTime | None


class ProjectListOut(BaseModel):
    items: list[ProjectOut]
    total: int
    offset: int
    limit: int


class ProjectSummaryOut(BaseModel):
    """The project, with its task counts and its progress.

    The answer of ``GET /api/v1/productivity/projects/{uid}/summary``.
    It is a derived resource: the counts come from the project's tasks
    and the progress is the share of them that are completed.
    """

    uid: str
    name: str
    description: str | None
    status: Status
    start_date: datetime.date | None
    deadline: datetime.date | None
    tags: list[str]
    backlog: BacklogOut | None
    # Every task of the project, whatever its status.
    total_tasks: int
    # The tasks that are neither completed nor canceled.
    open_tasks: int
    completed_tasks: int
    canceled_tasks: int
    # The share of the tasks that are completed, from 0.0 to 1.0. A
    # project without tasks has a progress of 0.0.
    progress: float


# ---------------------------------------------------------------------------
# Task
# ---------------------------------------------------------------------------


class RecurrenceFrequencyWire(StrEnum):
    """Wire-side mirror of the recurrence frequency."""

    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"
    YEARLY = "yearly"


class RecurrenceAnchorWire(StrEnum):
    """Wire-side mirror of the recurrence anchor."""

    ASSIGNED_DATE = "assigned_date"
    HARD_DEADLINE = "hard_deadline"
    SCHEDULED_START = "scheduled_start"


class RecurrenceIn(BaseModel):
    """Recurrence payload of ``POST /api/v1/productivity/tasks``.

    ``materialized_future_count`` is optional: when omitted the server
    resolves the per-user global default
    (``recurrence.default_materialized_future_count``).

    ``end_date`` is optional: it is the last date an occurrence of the
    series may start on. The series stops renewing after it.
    """

    frequency: RecurrenceFrequencyWire
    interval: int = Field(default=1, ge=1)
    anchor: RecurrenceAnchorWire
    materialized_future_count: int | None = Field(default=None, ge=1, le=100)
    end_date: datetime.date | None = None


class TaskRecurrenceOut(BaseModel):
    """Recurrence metadata of one task occurrence."""

    series_uid: str
    frequency: RecurrenceFrequencyWire
    interval: int
    anchor: RecurrenceAnchorWire
    start_date: datetime.date
    end_date: datetime.date | None
    occurrence_date: datetime.date | None
    recurrence_index: int | None
    materialized_future_count: int
    active: bool
    role: str


class SeriesFutureOccurrenceOut(BaseModel):
    """One materialized future occurrence of a series."""

    uid: str
    index: int
    occurrence_date: datetime.date | None


class RecurrenceTemplateOut(BaseModel):
    """The future-occurrence template of a series.

    The dates are expressed as day offsets from the series anchor, so
    a client can reason about the shape of the future occurrences
    without recomputing them.
    """

    title: str
    description: str | None
    project_id: str | None
    priority: int | None
    scheduled_duration: int | None
    deadline_local_time: str | None
    scheduled_local_time: str | None
    assigned_offset_days: int | None
    deadline_offset_days: int | None
    scheduled_offset_days: int | None


class RecurrenceSeriesOut(BaseModel):
    """Inspection state of a recurrence series."""

    uid: str
    frequency: RecurrenceFrequencyWire
    interval: int
    anchor: RecurrenceAnchorWire
    start_date: datetime.date
    end_date: datetime.date | None
    materialized_future_count: int
    active: bool
    stop_reason: str | None
    current_task_uid: str | None
    next_occurrence_date: datetime.date | None
    future_occurrences: list[SeriesFutureOccurrenceOut]
    template: RecurrenceTemplateOut


class RecurrenceSeriesSummaryOut(BaseModel):
    """One row of the recurrence series table."""

    uid: str
    title: str
    project_id: str | None
    frequency: RecurrenceFrequencyWire
    interval: int
    anchor: RecurrenceAnchorWire
    start_date: datetime.date
    end_date: datetime.date | None
    materialized_future_count: int
    active: bool
    stop_reason: str | None
    status: str
    current_task_uid: str | None
    current_occurrence_date: datetime.date | None
    next_occurrence_date: datetime.date | None
    open_occurrence_count: int
    history_count: int
    created: UtcDateTime | None
    modified: UtcDateTime | None


class RecurrenceSeriesListOut(BaseModel):
    """The list of every recurrence series.

    The collection envelope of ADR-038: the items, the total number
    of series, the offset of the page and the size of the page.
    """

    items: list[RecurrenceSeriesSummaryOut]
    total: int
    offset: int
    limit: int


class RecurrenceSeriesUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/productivity/recurrences/{series_uid}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The
    rule of the series, its start date and its horizon cannot be
    empty, and its title cannot be empty either.
    """

    frequency: RecurrenceFrequencyWire | None = None
    interval: int | None = Field(default=None, ge=1)
    anchor: RecurrenceAnchorWire | None = None
    start_date: datetime.date | None = None
    end_date: datetime.date | None = None
    title: str | None = None
    description: str | None = None
    project_id: str | None = None
    priority: int | None = None
    duration_minutes: int | None = None
    materialized_future_count: int | None = Field(default=None, ge=1, le=100)

    clearable_fields: ClassVar[frozenset[str]] = frozenset(
        {"end_date", "description", "project_id", "priority", "duration_minutes"}
    )


class RecurrenceSeriesUpdateOut(BaseModel):
    """Result of a series edit."""

    series_uid: str
    active: bool
    end_date: datetime.date | None
    materialized_future_count: int
    current_task_uid: str | None
    next_occurrence_date: datetime.date | None
    updated_task_uids: list[str]
    created_task_uids: list[str]
    canceled_task_uids: list[str]


class CancelSeriesOut(BaseModel):
    """Result of cancelling a series."""

    series_uid: str
    canceled_uids: list[str]
    active: bool


class RecurrencePreviewIn(BaseModel):
    """The body of ``POST /api/v1/productivity/recurrences/preview``.

    The rule to preview and the day it is anchored on. The preview is
    the next occurrence date of the rule, so a client can show the
    user what a recurrence will do before it creates anything.
    """

    frequency: RecurrenceFrequencyWire
    interval: int = Field(default=1, ge=1)
    anchor: RecurrenceAnchorWire
    anchor_date: datetime.date
    count: int = Field(default=1, ge=1, le=100, description="How many occurrence dates to return.")


class RecurrencePreviewOut(BaseModel):
    """The preview of a recurrence rule.

    ``next_occurrence_date`` is the first occurrence after the anchor
    date; ``occurrence_dates`` holds the requested number of dates.
    """

    next_occurrence_date: datetime.date
    occurrence_dates: list[datetime.date]


class TaskCreateIn(BaseModel):
    uid: str | None = None
    title: str
    description: str | None = None
    status: Status = Status.NEEDS_ACTION
    assigned_date: datetime.date | None = None
    hard_deadline: UtcDateTime | None = None
    hard_deadline_date: datetime.date | None = None
    scheduled_start: UtcDateTime | None = None
    duration_minutes: int | None = None
    priority: int | None = None
    project_id: str | None = None
    tags: TagList = None
    recurrence: RecurrenceIn | None = None


class TaskUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/productivity/tasks/{uid}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The
    title and the status cannot be empty.

    ``tags`` is a whole-list replace: an empty list clears the tags,
    and an explicit ``null`` is a 422 (the field is not clearable;
    send an empty list instead).
    """

    title: str | None = None
    description: str | None = None
    status: Status | None = None
    assigned_date: datetime.date | None = None
    hard_deadline: UtcDateTime | None = None
    hard_deadline_date: datetime.date | None = None
    scheduled_start: UtcDateTime | None = None
    duration_minutes: int | None = None
    priority: int | None = None
    project_id: str | None = None
    tags: TagList = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset(
        {
            "description",
            "assigned_date",
            "hard_deadline",
            "hard_deadline_date",
            "scheduled_start",
            "duration_minutes",
            "priority",
            "project_id",
        }
    )


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uid: str
    title: str
    description: str | None
    status: Status
    assigned_date: datetime.date | None
    hard_deadline: UtcDateTime | None
    scheduled_start: UtcDateTime | None
    duration_minutes: int | None
    priority: int | None
    project_id: str | None
    completed_at: UtcDateTime | None
    created: UtcDateTime | None
    modified: UtcDateTime | None
    tags: list[str]
    recurrence: TaskRecurrenceOut | None = None


class TaskListOut(BaseModel):
    items: list[TaskOut]
    total: int
    offset: int
    limit: int


# ---------------------------------------------------------------------------
# The tags in play (ADR-051)
# ---------------------------------------------------------------------------


class TagCountOut(BaseModel):
    """One tag and the number of tasks that carry it."""

    tag: str
    count: int


class TagListOut(BaseModel):
    """The collection envelope of the tags in play."""

    items: list[TagCountOut]
    total: int
    offset: int
    limit: int


class TaskBatchItemIn(TaskUpdateIn):
    """One task update inside a batch request.

    The fields are the ones of a single task update; ``uid`` names the
    task to update.
    """

    uid: str


class TaskBatchUpdateIn(PatchBody):
    """A batch of task updates, applied in order.

    Every item is a task patch and follows the same rules.
    """

    items: list[TaskBatchItemIn]


class BatchErrorOut(BaseModel):
    """One failed item of a batch request.

    The shape is the same for every entity: the uid of the row that
    was refused and the reason.
    """

    uid: str
    detail: str


# The old name of the shape. It is an alias, so the name in the
# OpenAPI document changed and nothing else in the tree did.
TaskBatchErrorOut = BatchErrorOut


class TaskBatchUpdateOut(BaseModel):
    """The outcome of a batch of task updates.

    ``items`` holds the tasks that were updated; ``errors`` holds the
    item that stopped the batch (at most one).
    """

    items: list[TaskOut]
    errors: list[BatchErrorOut]


class TaskBatchDeleteIn(BaseModel):
    """The body of ``DELETE /api/v1/productivity/tasks/batch``.

    The uids of the tasks to delete. The route is declared before
    ``DELETE /tasks/{uid}``, so the literal path is never read as the
    uid of a task (ADR-038, the route-ordering rule).
    """

    uids: list[str] = Field(..., min_length=1, description="The uids of the tasks to delete.")


class TaskBatchDeleteOut(BaseModel):
    """The outcome of a batch delete.

    ``items`` holds the uids that were deleted; ``errors`` holds the
    items that were refused, one per refused uid.
    """

    items: list[str]
    errors: list[BatchErrorOut]


# ---------------------------------------------------------------------------
# The project batch
# ---------------------------------------------------------------------------


class ProjectBatchItemIn(ProjectUpdateIn):
    """One project update inside a batch request.

    The fields are the ones of a single project update; ``uid`` names
    the project to update.
    """

    uid: str


class ProjectBatchUpdateIn(PatchBody):
    """A batch of project updates, applied in order.

    Every item is a project patch and follows the same rules.
    """

    items: list[ProjectBatchItemIn]


class ProjectBatchUpdateOut(BaseModel):
    """The outcome of a batch of project updates.

    ``items`` holds the projects that were updated; ``errors`` holds
    the item that stopped the batch (at most one).
    """

    items: list[ProjectOut]
    errors: list[BatchErrorOut]


# ---------------------------------------------------------------------------
# Activity events (ADR-048)
# ---------------------------------------------------------------------------


class ActivityEventKindWire(StrEnum):
    """Wire-side mirror of ``ActivityEventKind``."""

    CREATED = "created"
    STATUS_CHANGED = "status_changed"
    PROGRESS = "progress"
    NOTE = "note"


class ActivityEventAppendKindWire(StrEnum):
    """The kinds a caller may append.

    The lifecycle kinds (``created``, ``status_changed``) are
    recorded by the system, so the append body carries only the two
    kinds a caller writes: a progress record and a note. The schema
    and the runtime agree on the two.
    """

    PROGRESS = "progress"
    NOTE = "note"


class ActivityEventOut(BaseModel):
    """One activity event for the wire."""

    uid: str
    kind: ActivityEventKindWire
    text: str
    task_id: str | None
    project_id: str | None
    occurred_at: UtcDateTime
    created: UtcDateTime | None


class ActivityEventListOut(BaseModel):
    """The collection envelope of the activity event list."""

    items: list[ActivityEventOut]
    total: int
    offset: int
    limit: int


class ActivityEventCreateIn(BaseModel):
    """Body of ``POST /api/v1/productivity/tasks/{uid}/events`` and
    ``POST /api/v1/productivity/projects/{uid}/events``.

    ``text`` is the human-readable record. It is trimmed, and a text
    that is empty once trimmed is a 422: a record of nothing is no
    record. ``kind`` is limited to the caller-appended kinds
    (``progress`` and ``note``); the lifecycle kinds
    (``created``, ``status_changed``) are recorded by the system,
    not appended, so the body cannot name them.
    """

    text: str = Field(..., min_length=1, description="The human-readable record.")
    kind: ActivityEventAppendKindWire = Field(
        default=ActivityEventAppendKindWire.PROGRESS,
        description="progress or note. The lifecycle kinds are recorded by the system.",
    )

    @field_validator("text")
    @classmethod
    def _trim_text(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("text cannot be empty")
        return trimmed


# ---------------------------------------------------------------------------
# Journal
# ---------------------------------------------------------------------------


class JournalEntryCreateIn(BaseModel):
    type: JournalWireType
    date: datetime.date
    reference_date: datetime.date | None = None
    title: str | None = None
    content: str
    project_id: str | None = None
    task_id: str | None = None


class JournalEntryUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/productivity/journals/{uid}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The
    content cannot be empty.
    """

    title: str | None = None
    content: str | None = None
    project_id: str | None = None
    task_id: str | None = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset({"title", "project_id", "task_id"})


class JournalEntryOut(BaseModel):
    uid: str
    type: JournalWireType | None
    date: datetime.date
    reference_date: datetime.date | None
    title: str | None
    content: str
    project_id: str | None
    task_id: str | None
    created: UtcDateTime | None
    modified: UtcDateTime | None


class JournalListOut(BaseModel):
    items: list[JournalEntryOut]
    total: int
    offset: int
    limit: int


class JournalPeriodOut(BaseModel):
    """The entry that owns a period, if there is one.

    The answer of ``GET /api/v1/productivity/journals/period``. The
    entry is ``None`` when the period has no entry yet: the caller
    creates one.
    """

    type: JournalWireType
    # The day the lookup asked about.
    date: datetime.date
    # The period anchor the entry is stored under: the day itself for
    # a daily or a briefing entry, the Monday for a weekly one, the
    # first of the month for a monthly one, January 1 for a yearly one.
    reference_date: datetime.date | None
    entry: JournalEntryOut | None


# ---------------------------------------------------------------------------
# Time log
# ---------------------------------------------------------------------------


# The wire enums are the entity enums: StrEnum subclasses compare by
# value, so the domain's TimeLogMode / TimeLogStatus serialize to the
# same wire strings and no second declaration is kept here (two
# distinct enum classes with the same name are not interchangeable in
# type checking).


class TimeLogEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    uid: str
    label: str
    start: UtcDateTime
    due: UtcDateTime | None
    completed_at: UtcDateTime | None
    status: TimeLogStatus
    mode: TimeLogMode
    task_id: str | None
    category: TimeLogCategory = TimeLogCategory.OTHER
    description: str | None
    created: UtcDateTime | None
    modified: UtcDateTime | None
    last_milestone_minutes: int = 0


class TimeLogListOut(BaseModel):
    items: list[TimeLogEntryOut]
    total: int
    offset: int
    limit: int


class TimeLogEntryUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/productivity/time_log/{uid}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The
    label, the start, the status, the mode and the category cannot
    be empty.
    """

    label: str | None = None
    start: UtcDateTime | None = None
    due: UtcDateTime | None = None
    completed_at: UtcDateTime | None = None
    status: TimeLogStatus | None = None
    mode: TimeLogMode | None = None
    task_id: str | None = None
    category: TimeLogCategory | None = None
    description: str | None = None
    last_milestone_minutes: int | None = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset(
        {
            "due",
            "completed_at",
            "task_id",
            "description",
            "last_milestone_minutes",
        }
    )


class ActiveSessionOut(BaseModel):
    """One running focus session.

    The clock's payload. It carries the times the clock needs
    (``start`` and ``due``), the mode that says which direction the
    clock runs in, and the aligned task's title, so the clock needs
    one request and no second lookup.
    """

    uid: str
    label: str
    start: UtcDateTime
    due: UtcDateTime | None
    mode: TimeLogMode
    status: TimeLogStatus
    category: TimeLogCategory = TimeLogCategory.OTHER
    task_id: str | None = None
    task_title: str | None = None
    description: str | None = None
    last_milestone_minutes: int = 0


class ActiveSessionsOut(BaseModel):
    """The running focus sessions.

    ``count`` is the number of running sessions, not the number of
    rows the page shows: the clock shows one pill and a badge.
    """

    sessions: list[ActiveSessionOut]
    count: int


class CategoryInferIn(BaseModel):
    """Body of ``POST /api/v1/productivity/categories/infer``.

    The label of the session that is about to start, and the task it
    is aligned to, if any.
    """

    label: str = Field(..., min_length=1, description="The label of the session.")
    task_id: str | None = Field(None, description="The aligned task uid, if any.")


class CategoryInferOut(BaseModel):
    """The category a session would be saved as.

    ``category`` is ``None`` when the inference has no confident
    signal. The caller decides the fallback (the focus page falls
    back to ``personal``).
    """

    category: TimeLogCategory | None = None


class FocusSessionStartIn(BaseModel):
    """Body for POST /api/v1/productivity/time_log.

    Starts a new focus session. ``mode`` is ``countdown`` (bounded,
    requires ``duration_minutes``) or ``countup`` (unbounded).
    """

    label: str = Field(..., min_length=1, description="Session label.")
    mode: TimeLogMode = Field(..., description="countdown or countup.")
    duration_minutes: int | None = Field(None, ge=1, description="Countdown length. Required for countdown mode.")
    category: TimeLogCategory | None = Field(None, description="Session category.")
    task_id: str | None = Field(None, description="Aligned task uid, if any.")
    description: str | None = Field(None, description="Session notes.")
    uid: str | None = Field(None, description="Client-supplied uid. Get-or-create (ADR-060 S1).")
    start: UtcDateTime | None = Field(None, description="Client-supplied start (ADR-060 S2).")
    replay: bool = Field(False, description="A replayed offline write (ADR-060 S5).")


class FocusSessionLodgeIn(BaseModel):
    """Body for POST /api/v1/productivity/time_log/completed.

    Lodges a completed focus session (retrospective logging). The
    session is recorded as already finished: ``due`` and
    ``completed_at`` are both ``start + duration_minutes``.
    """

    label: str = Field(..., min_length=1, description="Session label.")
    start: UtcDateTime = Field(..., description="Session start (UTC).")
    duration_minutes: int = Field(..., ge=1, description="Session length in minutes.")
    category: TimeLogCategory | None = Field(None, description="Session category.")
    task_id: str | None = Field(None, description="Aligned task uid, if any.")
    description: str | None = Field(None, description="Session notes.")
    complete_task: bool = Field(
        False,
        description="Complete the aligned task when the session is lodged.",
    )


class FocusSessionStopIn(BaseModel):
    """Body for POST /api/v1/productivity/time_log/{uid}/stop.

    All fields optional. Missing ``completed_at`` defaults to now.
    """

    completed_at: UtcDateTime | None = Field(None, description="Stop time. Defaults to now.")
    category: TimeLogCategory | None = Field(None, description="Override the session category.")


# ---------------------------------------------------------------------------
# Statistics
# ---------------------------------------------------------------------------


class StatisticsPeriod(StrEnum):
    """Period selector for the statistics rollup.

    Values match :class:`genesis.stats.Period` exactly. Keeping a
    wire-side enum means the contract is self-describing in OpenAPI
    and decoupled from internal renames.
    """

    TODAY = "today"
    THIS_WEEK = "this-week"
    THIS_MONTH = "this-month"
    LAST_30_DAYS = "last-30-days"
    ALL_TIME = "all-time"


class KpisOut(BaseModel):
    total_minutes: float
    session_count: int
    avg_minutes: float
    tasks_touched: int
    #: Minutes per category, keyed by the category's wire string.
    minutes_by_category: dict[str, float]


class DailyPointOut(BaseModel):
    day: datetime.date
    minutes: float
    #: Minutes per category, keyed by the category's wire string.
    minutes_by_category: dict[str, float]


class ByTaskOut(BaseModel):
    title: str
    count: int
    total_seconds: float
    avg_seconds: float


class ByCategoryOut(BaseModel):
    category: TimeLogCategory
    total_seconds: float
    count: int


class RecentSessionOut(BaseModel):
    uid: str
    start: UtcDateTime
    label: str
    task_title: str
    mode: TimeLogMode
    duration_seconds: float
    category: TimeLogCategory = TimeLogCategory.OTHER


class ScorecardDayOut(BaseModel):
    work_minutes: float
    work_level: str
    sleep_minutes: float
    sleep_level: str
    break_ratio: float
    break_ratio_level: str
    window_utilisation: float
    window_utilisation_level: str
    off_window_minutes: float
    off_window_level: str
    tasks_completed: int
    tasks_completed_level: str


class ScorecardWeekOut(BaseModel):
    work_minutes: float
    work_level: str
    work_minutes_per_work_day: float
    active_days: int
    active_days_level: str
    floor_days: int
    floor_days_level: str
    gym_days: int
    gym_days_level: str
    learning_days: int
    learning_days_level: str
    late_start_days: int
    avg_start_lag_minutes: float
    tasks_completed: int
    week_over_week_delta: float


class ScorecardRollingOut(BaseModel):
    streak: int
    rolling_7_mean: float
    rolling_30_mean: float
    volatility_30d: float


class ScorecardCycleOut(BaseModel):
    completed: int
    median_minutes: float
    p85_minutes: float
    level: str


class ScorecardSleepNightOut(BaseModel):
    night: date
    minutes: float


class ScorecardWindowDayOut(BaseModel):
    day: date
    work_minutes: float
    work_level: str
    sleep_minutes: float
    sleep_level: str
    workout_minutes: float
    workout_level: str
    learning_minutes: float
    learning_level: str
    family_minutes: float
    tasks_completed: int
    tasks_level: str


class ScorecardBucketOut(BaseModel):
    day: date
    hour: int | None = None
    minutes_by_category: dict[str, float]


class ScorecardWindowOut(BaseModel):
    kind: str
    start: date
    end: date
    work_minutes: float
    work_level: str
    work_minutes_per_work_day: float
    active_days: int
    active_days_level: str
    floor_days: int
    floor_days_level: str
    gym_days: int
    gym_days_level: str
    learning_days: int
    learning_days_level: str
    late_start_days: int
    median_start_lag_minutes: float
    tasks_completed: int
    tasks_completed_level: str
    family_minutes: float
    family_level: str
    delta_minutes: float
    minutes_by_category: dict[str, float]
    work_minutes_total: float
    non_work_minutes_total: float
    work_to_life_ratio: float
    cycle_time: ScorecardCycleOut
    days: list[ScorecardWindowDayOut]
    nights: list[ScorecardSleepNightOut]
    buckets: list[ScorecardBucketOut]


class ScorecardOut(BaseModel):
    as_of: date
    day: ScorecardDayOut
    current_week: ScorecardWeekOut
    rolling: ScorecardRollingOut
    sleep_nights: list[ScorecardSleepNightOut]
    window: ScorecardWindowOut


class StatisticsOut(BaseModel):
    period: StatisticsPeriod
    kpis: KpisOut
    tasks_completed: int = 0
    tasks_created: int = 0
    cycle_time_median_minutes: float = 0.0
    cycle_time_p85_minutes: float = 0.0
    daily: list[DailyPointOut]
    by_task: list[ByTaskOut]
    by_category: list[ByCategoryOut]
    recent: list[RecentSessionOut]
    scorecard: ScorecardOut


# ---------------------------------------------------------------------------
# Profile (ADR-025)
# ---------------------------------------------------------------------------


# Wire-side mirror of ProfileTarget. The enum values
# (``profile`` / ``life_story``) are the on-wire strings; the
# Python identifier is ``ProfileWireTarget`` to keep import lines
# short elsewhere.
ProfileWireTarget = ProfileTarget


class ProfileContentOut(BaseModel):
    """Read response: target + path + trimmed content."""

    target: ProfileWireTarget
    path: str
    content: str


class ProfileWriteIn(BaseModel):
    """Overwrite request body."""

    content: str
    note: str | None = None


class ProfileEditIn(BaseModel):
    """Surgical edit request body.

    ``global_replace`` replaces every occurrence; the default is
    first-only (matching the storage layer's contract). Empty
    ``old_text`` is rejected by the storage layer with a 400.
    """

    old_text: str
    new_text: str
    global_replace: bool = False
    note: str | None = None


class ProfileWriteOut(BaseModel):
    """Write / edit response: what was written + whether a snapshot was taken."""

    target: ProfileWireTarget
    path: str
    bytes_written: int
    replacements: int = 0
    snapshot: str | None = Field(
        default=None,
        description=("Filename of the snapshot taken after the write, or None when dedup skipped it."),
    )


class ProfileListRowOut(BaseModel):
    """One row of :class:`ProfileListOut`."""

    target: ProfileWireTarget
    path: str
    exists: bool
    bytes: int


class ProfileListOut(BaseModel):
    rows: list[ProfileListRowOut]
    profile_root: str


class ProfileSnapshotOut(BaseModel):
    """One history row."""

    ts: str
    filename: str
    sha: str | None
    size: int
    command: str | None
    note: str | None


class ProfileHistoryOut(BaseModel):
    target: ProfileWireTarget
    rows: list[ProfileSnapshotOut]
    total: int


class ProfileRestoreIn(BaseModel):
    """Restore request body."""

    version: str = Field(
        description=(
            "Snapshot identifier. Accepts the full UTC timestamp, a unique "
            "prefix of it, the bare .md filename, or the bare .meta.json filename. "
            "Errors on ambiguous prefix."
        ),
    )
    note: str | None = None


class ProfileRestoreOut(BaseModel):
    target: ProfileWireTarget
    applied_filename: str
    applied_size: int
    pre_restore_snapshot: str | None


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class RefreshIn(BaseModel):
    refresh_token: str


# ---------------------------------------------------------------------------
# Game (ADR-026)
# ---------------------------------------------------------------------------


class XpEventKindWire(StrEnum):
    """Wire-side mirror of ``XpEventKind``."""

    GAIN = "gain"
    LOSS = "loss"


class StatOut(BaseModel):
    """One stat in the user's stat config."""

    id: str
    name: str


class StatListOut(BaseModel):
    items: list[StatOut]


class GameStatusOut(BaseModel):
    """Whether the game layer is on.

    The SPA asks before it shows the Character entry in the nav: the
    layer is a deliberate user choice, and the nav entry is hidden
    while it is off (ADR-026).
    """

    enabled: bool


class StatUpdateIn(PatchBody):
    """Body of ``PATCH /api/v1/game/stats/{stat_id}``.

    Every field is optional. An absent field is not patched, an
    explicit ``null`` clears the field and a value sets it. The name
    cannot be empty: a stat without a name has nothing to show.
    """

    name: str | None = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset()


class XpEventOut(BaseModel):
    """One XP event for the wire."""

    uid: str
    stat_id: str
    delta: int
    kind: XpEventKindWire
    source_task_id: str | None
    source_session_id: str | None
    reason: str
    occurred_at: UtcDateTime
    idempotency_key: str


class XpEventListOut(BaseModel):
    items: list[XpEventOut]
    total: int
    offset: int
    limit: int


class XpEventCreateIn(BaseModel):
    """Body for POST /api/v1/game/character/xp-events.

    Exactly one of ``task_id``, ``session_id``, ``reason`` is
    required. ``stat_id`` and ``delta`` are optional; when omitted
    the game facade infers from the source. ``idempotency_key`` is
    optional for task/session (auto-derived) and required for
    reason.
    """

    task_id: str | None = None
    session_id: str | None = None
    reason: str | None = None
    stat_id: str | None = None
    delta: int | None = None
    idempotency_key: str | None = None
    occurred_at: UtcDateTime | None = None


class XpCurvePointOut(BaseModel):
    level: int
    cumulative_xp: int


class XpCurveOut(BaseModel):
    items: list[XpCurvePointOut]


class StatProgressOut(BaseModel):
    stat_id: str
    name: str
    xp: int
    level: int
    label: str
    xp_to_next: int | None = None


class CharacterStateOut(BaseModel):
    progress: list[StatProgressOut]
    recent_events: list[XpEventOut]


# ---------------------------------------------------------------------------
# The calendar events
# ---------------------------------------------------------------------------


class EventStatusWire(StrEnum):
    """Wire-side mirror of ``EventStatus``.

    The values match the iCal form, so storage and wire stay aligned.
    """

    TENTATIVE = "tentative"
    CONFIRMED = "confirmed"
    CANCELED = "canceled"


class EventOut(BaseModel):
    """One calendar event.

    The event's ``start`` and ``end`` are the UTC instants. A shadow
    event (the calendar entry of a task with a ``scheduled_start``)
    carries the ``task_id`` of its task; a standalone event does not.
    """

    uid: str
    summary: str
    start: UtcDateTime
    end: UtcDateTime
    location: str | None
    description: str | None
    status: EventStatusWire
    task_id: str | None
    created: UtcDateTime | None
    modified: UtcDateTime | None


class EventListOut(BaseModel):
    """The collection envelope of the event list."""

    items: list[EventOut]
    total: int
    offset: int
    limit: int


# ---------------------------------------------------------------------------
# Contact (ADR-030)
# ---------------------------------------------------------------------------


class ContactCreateIn(BaseModel):
    """Body for POST /api/v1/productivity/contacts.

    ``name`` is the only required field. Multi-value fields
    default to empty lists so a minimal contact can be created
    without specifying them. Wire-side names match the entity
    field names one-for-one; no translation is needed.
    """

    name: str
    given_name: str | None = None
    family_name: str | None = None
    additional_names: list[str] = []
    name_prefix: str | None = None
    name_suffix: str | None = None
    nickname: str | None = None
    organization: str | None = None
    title: str | None = None
    emails: list[str] = []
    phones: list[str] = []
    urls: list[str] = []
    addresses: list[str] = []
    note: str | None = None
    birthday: datetime.date | None = None


class ContactUpdateIn(PatchBody):
    """Body of PATCH /api/v1/productivity/contacts/{uid}.

    All fields optional. An absent field is not patched, an explicit
    ``null`` clears the field and a value sets it. Multi-value
    fields are replaced wholesale when supplied; a ``null`` clears
    them to an empty list. The name cannot be empty.
    """

    name: str | None = None
    given_name: str | None = None
    family_name: str | None = None
    additional_names: list[str] | None = None
    name_prefix: str | None = None
    name_suffix: str | None = None
    nickname: str | None = None
    organization: str | None = None
    title: str | None = None
    emails: list[str] | None = None
    phones: list[str] | None = None
    urls: list[str] | None = None
    addresses: list[str] | None = None
    note: str | None = None
    birthday: datetime.date | None = None

    clearable_fields: ClassVar[frozenset[str]] = frozenset(
        {
            "given_name",
            "family_name",
            "additional_names",
            "name_prefix",
            "name_suffix",
            "nickname",
            "organization",
            "title",
            "emails",
            "phones",
            "urls",
            "addresses",
            "note",
            "birthday",
        }
    )


class ContactOut(BaseModel):
    """Wire model for a contact. Field names match the entity."""

    uid: str
    name: str
    given_name: str | None
    family_name: str | None
    additional_names: list[str]
    name_prefix: str | None
    name_suffix: str | None
    nickname: str | None
    organization: str | None
    title: str | None
    emails: list[str]
    phones: list[str]
    urls: list[str]
    addresses: list[str]
    note: str | None
    birthday: datetime.date | None
    created: UtcDateTime | None
    modified: UtcDateTime | None


class ContactListOut(BaseModel):
    items: list[ContactOut]
    total: int
    offset: int
    limit: int


# ---------------------------------------------------------------------------
# The user configuration (ADR-037 section 3a, ADR-038 convention P)
# ---------------------------------------------------------------------------


class ConfigOptionOut(BaseModel):
    """One choice of a field.

    A field of type ``background`` or ``music`` carries the app's own
    images or tracks as its choices; every other field carries none.
    """

    value: str
    label: str


class ConfigFieldOut(BaseModel):
    """One field of the user's configuration.

    The document is a flat list of these, so the settings page can
    render itself generically and a new field needs no new frontend
    code.

    The ``type`` is one of ``string``, ``integer``, ``boolean``,
    ``background`` or ``music`` (ADR-049). A field of type
    ``background`` or ``music`` carries its choices in ``options``.
    """

    path: str
    section: str
    key: str
    label: str
    type: str
    value: Any | None
    stored: Any | None
    source: str
    env_var: str | None
    clearable: bool
    readonly: bool = False
    help: str = ""
    options: list[ConfigOptionOut] = Field(default_factory=list)


class UserConfigOut(BaseModel):
    """The user's configuration document."""

    fields: list[ConfigFieldOut]


class UserConfigPatch(BaseModel):
    """The body of ``PATCH /api/v1/user-config``.

    A section that is absent is untouched; a section that is present
    is merged, key by key. The keys inside a section follow the
    absent / null / set rules of ADR-038 convention P.

    Extra sections are forbidden, so an unknown section is a 422.
    The keys inside a section are checked by the settings facade,
    which knows the field registry.
    """

    model_config = ConfigDict(extra="forbid")

    ntfy: dict[str, Any] | None = None
    recurrence: dict[str, Any] | None = None
    game: dict[str, Any] | None = None
    onboarding: dict[str, Any] | None = None
    focus: dict[str, Any] | None = None
    quick_actions: dict[str, Any] | None = None
    session_types: dict[str, Any] | None = None
