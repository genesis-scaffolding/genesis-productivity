"""Project entity model."""

from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, field_validator

from ..tz import to_utc


class ProjectStatus(StrEnum):
    """Project status values."""

    NEEDS_ACTION = "needs-action"
    IN_PROGRESS = "in-progress"
    COMPLETED = "completed"
    CANCELED = "canceled"


class BacklogSpec(BaseModel):
    """The optional backlog designation of a project (ADR-048).

    A passive object: it declares what kind of backlog a project is
    and which states its items may carry. No transition rules, no
    validation against task tags; the workflow semantics live in the
    consumer (the SPA presentation layer).

    Attributes:
        type: Free-form kind of backlog, e.g. "se".
        states: The allowed states (phases), free-form.
    """

    type: str
    states: list[str] = []

    model_config = {"extra": "ignore"}


class Project(BaseModel):
    """A project entity.

    A project represents an outcome-level goal that spans multiple sessions.

    Attributes:
        uid: Unique identifier.
        name: Project name.
        description: Optional markdown content for goals and notes.
        start_date: When the project starts.
        deadline: When the project is due.
        status: Current status in the lifecycle.
        created: When the project was created.
        modified: When the project was last modified.
        tags: Free-form list of short strings. No vocabulary is owned
            by the system (ADR-048).
        backlog: The optional backlog designation. None leaves the
            project an ordinary project.
    """

    uid: str
    name: str
    description: str | None = None
    start_date: date | None = None
    deadline: date | None = None
    status: ProjectStatus = ProjectStatus.NEEDS_ACTION
    created: datetime | None = None
    modified: datetime | None = None
    tags: list[str] = []
    backlog: BacklogSpec | None = None

    model_config = {
        "extra": "ignore",
    }

    @field_validator("created", "modified", mode="before")
    @classmethod
    def _utc_field(cls, v: object) -> object:
        if isinstance(v, datetime):
            return to_utc(v)
        return v


class ProjectCreate(BaseModel):
    """Data for creating a new project."""

    name: str
    description: str | None = None
    start_date: date | None = None
    deadline: date | None = None
    tags: list[str] = []
    backlog: BacklogSpec | None = None


class ProjectUpdate(BaseModel):
    """Data for updating a project. All fields optional.

    ``tags`` is a whole-list replace: an empty list clears the tags.
    A null ``backlog`` clears the backlog designation (ADR-038,
    convention P).
    """

    name: str | None = None
    description: str | None = None
    start_date: date | None = None
    deadline: date | None = None
    status: ProjectStatus | None = None
    tags: list[str] | None = None
    backlog: BacklogSpec | None = None
