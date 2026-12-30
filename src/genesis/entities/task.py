"""Task entity model.

All datetime fields hold tz-aware UTC datetimes per the project
convention in ``genesis.tz``. Naive input is coerced to UTC at
construction.
"""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, field_validator

from ..tz import to_utc


class TaskStatus(StrEnum):
    """Task status values."""

    NEEDS_ACTION = "needs-action"
    IN_PROGRESS = "in-progress"
    COMPLETED = "completed"
    CANCELED = "canceled"


class Task(BaseModel):
    """A task entity.

    Attributes:
        uid: Unique identifier.
        title: Task title.
        description: Optional detailed description.
        hard_deadline: The firm delivery date (datetime UTC; stored
            as DUE). The UI treats this as a date-only concept and
            snaps the picked date to 23:59:59 local on write, so the
            time component is meaningful only as a stable tiebreaker
            and is not user-editable.
        assigned_date: The calendar day the user plans to work on the task
            (date, no tz needed).
        scheduled_start: When the task becomes a calendar appointment (UTC).
        scheduled_duration: Appointment length in minutes. Used to compute the
            shadow VEVENT's DTEND. Ignored when scheduled_start is None.
        priority: 1-9 where 9 is highest. The genesis UI surfaces
            priorities with 9 at the top of the task table, so the
            "higher number = more urgent" convention applies here.
            This is the opposite of RFC 5545 (iCalendar PRIORITY),
            where 1 is the highest value; the raw iCalendar value is
            still stored as-is on the wire, but readers of this model
            should treat the larger integer as the more urgent task.
        status: Current status in the lifecycle.
        project_id: Optional project this task belongs to.
        completed_at: When the task was completed (UTC).
        created: When the task was created.
        modified: When the task was last modified.
        recurrence_series_uid: UID of the recurrence series this task
            belongs to, or None for an ordinary task (ADR-033).
        recurrence_occurrence: The local calendar date of this
            occurrence, or None for an ordinary task.
        recurrence_index: The zero-based occurrence number within the
            series, or None for an ordinary task.
        tags: Free-form list of short strings. No vocabulary is owned
            by the system (ADR-048).
    """

    uid: str
    title: str
    description: str | None = None
    hard_deadline: datetime | None = None
    assigned_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_duration: int | None = None
    priority: int | None = None
    status: TaskStatus = TaskStatus.NEEDS_ACTION
    project_id: str | None = None
    completed_at: datetime | None = None
    created: datetime | None = None
    modified: datetime | None = None
    recurrence_series_uid: str | None = None
    recurrence_occurrence: date | None = None
    recurrence_index: int | None = None
    tags: list[str] = []

    model_config = {"extra": "ignore"}

    @field_validator(
        "hard_deadline",
        "scheduled_start",
        "completed_at",
        "created",
        "modified",
        mode="before",
    )
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v


class TaskCreate(BaseModel):
    """Data for creating a new task.

    The recurrence metadata (``recurrence_series_uid``,
    ``recurrence_occurrence``, ``recurrence_index``) is not part of
    this model: the recurrence layer builds the occurrences of a
    series itself, with deterministic UIDs and their own occurrence
    metadata.

    ``uid`` is the client-supplied identity (ADR-060 S1). When it
    is set, the create is get-or-create: an existing task under
    that UID is returned unchanged instead of a second task.
    """

    uid: str | None = None
    title: str
    description: str | None = None
    hard_deadline: datetime | None = None
    assigned_date: date | None = None
    scheduled_start: datetime | None = None
    scheduled_duration: int | None = None
    priority: int | None = None
    project_id: str | None = None
    tags: list[str] = []

    model_config = {"extra": "ignore"}

    @field_validator("hard_deadline", "scheduled_start", mode="before")
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v


class TaskUpdate(BaseModel):
    """Data for updating a task. All fields optional.

    Set scheduled_start to None to clear it. Set clear_scheduled_start to True
    when you need to distinguish "do not touch scheduled_start" from "clear
    scheduled_start" in an update call.

    The same pattern applies to assigned_date and project_id. Pass
    clear_assigned_date (or clear_project_id) to remove the value. A clear
    flag wins over a value supplied in the same call.

    ``tags`` is a whole-list replace: an empty list clears the tags.
    """

    title: str | None = None
    description: str | None = None
    hard_deadline: datetime | None = None
    assigned_date: date | None = None
    clear_assigned_date: bool = False
    scheduled_start: datetime | None = None
    clear_scheduled_start: bool = False
    scheduled_duration: int | None = None
    priority: int | None = None
    status: TaskStatus | None = None
    project_id: str | None = None
    clear_project_id: bool = False
    tags: list[str] | None = None

    model_config = {"extra": "ignore"}

    @field_validator("hard_deadline", "scheduled_start", mode="before")
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v
