"""Activity event entity model.

An activity event is a VEVENT stored in the activity collection. It
records one fact about a task or a project: its creation, a status
transition, or a progress/note entry appended by a caller. Events are
immutable facts ("at T, X happened to E"), with no lifecycle, following
the XP events pattern (ADR-026) and ADR-048.

All datetime fields hold tz-aware UTC datetimes per the project
convention documented in ``genesis.tz``. Naive input is coerced to
UTC at construction.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, field_validator

from ..tz import to_utc


class ActivityEventKind(StrEnum):
    """The kind of a recorded event.

    ``created`` and ``status_changed`` are recorded automatically by
    the facade; ``progress`` and ``note`` are appended by callers.
    """

    CREATED = "created"
    STATUS_CHANGED = "status_changed"
    PROGRESS = "progress"
    NOTE = "note"


class ActivityEvent(BaseModel):
    """One recorded activity event.

    Attributes:
        uid: Unique identifier.
        kind: What kind of event it is.
        text: The human-readable record.
        task_id: FK to Task.uid when the event is about a task,
            else None. Exactly one of ``task_id`` / ``project_id``
            is set.
        project_id: FK to Project.uid when the event is about a
            project, else None.
        occurred_at: When the event happened, tz-aware UTC.
        created: When the event was persisted. Optional, the way
            ``XpEvent.created`` is: the stamp is the storage layer's,
            and an event read back without one keeps None.
    """

    uid: str
    kind: ActivityEventKind
    text: str
    task_id: str | None = None
    project_id: str | None = None
    occurred_at: datetime
    created: datetime | None = None

    model_config = {"extra": "ignore"}

    @field_validator("occurred_at", "created", mode="before")
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v

    @field_validator("kind", mode="before")
    @classmethod
    def _coerce_kind(cls, v: object) -> object:
        if isinstance(v, ActivityEventKind):
            return v
        if isinstance(v, str):
            return ActivityEventKind(v)
        return v


class ActivityEventCreate(BaseModel):
    """Data for creating a new activity event.

    ``uid`` and ``created`` are assigned at creation time by the
    storage layer. Exactly one of ``task_id`` / ``project_id`` must
    be set.
    """

    kind: ActivityEventKind
    text: str
    task_id: str | None = None
    project_id: str | None = None
    occurred_at: datetime | None = None

    model_config = {"extra": "ignore"}

    @field_validator("occurred_at", mode="before")
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v

    @field_validator("kind", mode="before")
    @classmethod
    def _coerce_kind(cls, v: object) -> object:
        if isinstance(v, ActivityEventKind):
            return v
        if isinstance(v, str):
            return ActivityEventKind(v)
        return v


__all__ = ["ActivityEvent", "ActivityEventCreate", "ActivityEventKind"]
