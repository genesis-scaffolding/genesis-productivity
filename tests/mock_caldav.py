"""Mock CalDAV backend for testing.

Stores data in memory and implements the same interface as CalDAVFacade.
Mirrors the fixed-collection model from ADR-012, maintains shadow VEVENTs
for tasks with scheduled_start, and mirrors the materialized recurrence
series of ADR-033 through the shared recurrence engine.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal

from genesis.caldav import recurrence
from genesis.caldav.constants import DEFAULT_SHADOW_DURATION_MINUTES
from genesis.caldav.ical import new_uid
from genesis.caldav.recurrence import RecurrenceStore
from genesis.category.enums import TimeLogCategory
from genesis.core.focus import session_end
from genesis.entities import (
    ActivityEvent,
    ActivityEventCreate,
    ActivityEventKind,
    BacklogSpec,
    Event,
    EventCreate,
    EventStatus,
    EventUpdate,
    Project,
    ProjectCreate,
    ProjectStatus,
    ProjectUpdate,
    RecurrenceSeries,
    Task,
    TaskCreate,
    TaskStatus,
    TaskUpdate,
    TimeLogEntry,
    TimeLogEntryCreate,
    TimeLogEntryUpdate,
    TimeLogStatus,
    XpEvent,
    XpEventCreate,
    XpEventKind,
)


class MockCalDAVFacade:
    """Mock CalDAV facade that stores data in memory.

    Mirrors the four-collection model and the in-place-save pattern. No
    network, no subprocess. Each mutation that the real facade performs
    (project delete clearing task.project_id, shadow VEVENT lifecycle)
    is also performed here so unit tests see the same observable state.
    """

    # The conftest fixture injects the notification sink onto the
    # instance (it is a property of the harness, not the facade).
    # The attribute is declared so typecheckers see it; the
    # fixture sets it before any test runs.
    notify: Any

    def __init__(self) -> None:
        self._projects: dict[str, Project] = {}
        self._tasks: dict[str, Task] = {}
        self._events: dict[str, Event] = {}
        self._time_log: dict[str, TimeLogEntry] = {}
        self._xp_events: dict[str, XpEvent] = {}
        self._series: dict[str, RecurrenceSeries] = {}
        self._activity_events: dict[str, ActivityEvent] = {}

    # -------------------------------------------------------------------------
    # Helpers
    # -------------------------------------------------------------------------

    def _now(self) -> Any:
        from datetime import UTC, datetime

        return datetime.now(UTC)

    def _new_uid(self, prefix: str) -> str:
        return new_uid(prefix)

    # -------------------------------------------------------------------------
    # Projects
    # -------------------------------------------------------------------------

    def create_project(self, data: ProjectCreate) -> Project:
        now = self._now()
        project = Project(
            uid=self._new_uid("p"),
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
        self._projects[project.uid] = project
        return project

    def get_project(self, uid: str) -> Project | None:
        return self._projects.get(uid)

    def list_projects(
        self,
        status: ProjectStatus | None = None,
        search: str | None = None,
        tag: str | None = None,
        is_backlog: bool | None = None,
        backlog_type: str | None = None,
        sort_by: list[str] | None = None,
        sort_order: str = "asc",
    ) -> list[Project]:
        projects = list(self._projects.values())
        if status is not None:
            projects = [p for p in projects if p.status == status]
        if search:
            needle = search.lower()
            projects = [
                p for p in projects if needle in p.name.lower() or (p.description and needle in p.description.lower())
            ]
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
        return projects

    def update_project(self, uid: str, data: ProjectUpdate) -> Project | None:
        project = self._projects.get(uid)
        if not project:
            return None
        update_data = data.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            # A field that was sent as None is cleared (ADR-038,
            # convention P). The status has no empty state.
            if value is None and key == "status":
                continue
            if key == "backlog" and value is not None:
                value = BacklogSpec.model_validate(value)
            if key == "tags" and value is not None:
                value = list(value)
            setattr(project, key, value)
        project.modified = self._now()

        if update_data.get("status") in (ProjectStatus.CANCELED, ProjectStatus.COMPLETED):
            cascade_status = update_data["status"]
            project_tasks = self.list_tasks(project_id=uid)
            # Deactivate the recurrence series of the project first:
            # the cascade cancels the occurrences, and a live series
            # would otherwise renew itself over cancelled work
            # (ADR-033).
            for series_uid in {t.recurrence_series_uid for t in project_tasks if t.recurrence_series_uid}:
                recurrence.deactivate_series(self._recurrence_store(), series_uid)
            for task in project_tasks:
                if task.status in (TaskStatus.NEEDS_ACTION, TaskStatus.IN_PROGRESS):
                    self.update_task(task.uid, TaskUpdate(status=cascade_status))

        return project

    def delete_project(self, uid: str) -> bool:
        if uid not in self._projects:
            return False
        # Clear project_id on linked tasks (mirrors real facade behavior)
        for task in list(self._tasks.values()):
            if task.project_id == uid:
                task.project_id = None
                task.modified = self._now()
        # The recurrence series templates must follow, so the next
        # materialized occurrence is not created with a dangling
        # project id (ADR-033).
        recurrence.clear_series_project(self._recurrence_store(), uid)
        del self._projects[uid]
        return True

    # -------------------------------------------------------------------------
    # Tasks
    # -------------------------------------------------------------------------

    def create_task(self, data: TaskCreate) -> Task:
        # Get-or-create (ADR-060 S1): a client-supplied uid that
        # already names a task returns it unchanged.
        if data.uid is not None and data.uid in self._tasks:
            return self._tasks[data.uid]
        now = self._now()
        task = Task(
            uid=data.uid or self._new_uid("t"),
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
        self._tasks[task.uid] = task
        self._reconcile_shadow(task)
        return task

    def get_task(self, uid: str) -> Task | None:
        return self._tasks.get(uid)

    def list_tasks(
        self,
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
        # ``start`` and ``end`` are accepted for parity with the
        # real facade but not used — the API router applies date
        # filters client-side after this call returns. The typed
        # ``datetime | None`` here enforces the contract so callers
        # passing a raw ``str`` get a static-type error from pyright
        # (and a TypeError at runtime if the type is somehow bypassed).
        # ``completed_at_start``/``completed_at_end`` mirror the
        # real facade's client-side filter on ``task.completed_at``.
        tasks = list(self._tasks.values())
        if project_id is not None:
            tasks = [t for t in tasks if t.project_id == project_id]
        if series_uid is not None:
            tasks = [t for t in tasks if t.recurrence_series_uid == series_uid]
        if status is not None:
            tasks = [t for t in tasks if t.status == status]
        if completed_at_start is not None or completed_at_end is not None:
            tasks = [
                t
                for t in tasks
                if t.completed_at is not None
                and (completed_at_start is None or t.completed_at >= completed_at_start)
                and (completed_at_end is None or t.completed_at < completed_at_end)
            ]
        if search:
            needle = search.lower()
            tasks = [
                t for t in tasks if needle in t.title.lower() or (t.description and needle in t.description.lower())
            ]
        if tags:
            # An empty tag is no tag at all: the real facade drops it
            # before it pushes the pre-filter, and the mock mirrors it.
            wanted = {tag for tag in tags if tag}
            if wanted:
                tasks = [t for t in tasks if wanted & set(t.tags)]
        if sort_by:
            for key in reversed(sort_by):
                tasks.sort(
                    key=lambda t, k=key: getattr(t, k, "") or "",
                    reverse=(sort_order == "desc"),
                )
        return tasks

    def update_task(self, uid: str, data: TaskUpdate) -> Task | None:
        task = self._tasks.get(uid)
        if not task:
            return None

        # The series owns the schedule of its occurrences (ADR-033):
        # a write that changes a series-owned field of an occurrence
        # is refused before anything is written.
        changed = recurrence.series_owned_changes(task, data)
        if changed:
            series_uid = task.recurrence_series_uid
            verb = "is" if len(changed) == 1 else "are"
            raise ValueError(
                f"task {uid} is an occurrence of recurrence series {series_uid}; "
                f"its {', '.join(changed)} {verb} owned by the series. "
                f"Edit the series with PATCH /api/v1/productivity/recurrences/{series_uid} instead.",
            )

        update_data = data.model_dump(exclude_unset=True)
        clear_scheduled = update_data.pop("clear_scheduled_start", False)
        clear_project = update_data.pop("clear_project_id", False)
        clear_assigned = update_data.pop("clear_assigned_date", False)

        for key, value in update_data.items():
            if key == "tags" and value is not None:
                value = list(value)
            setattr(task, key, value)
        if clear_scheduled:
            task.scheduled_start = None
        if clear_project:
            task.project_id = None
        if clear_assigned:
            task.assigned_date = None

        if "status" in update_data and task.status == TaskStatus.COMPLETED and task.completed_at is None:
            task.completed_at = self._now()
        elif "status" in update_data and task.status != TaskStatus.COMPLETED and task.completed_at is not None:
            task.completed_at = None

        task.modified = self._now()
        self._reconcile_shadow(task)
        if task.recurrence_series_uid:
            recurrence.reconcile_series(self._recurrence_store(), task.recurrence_series_uid)
        return task

    def delete_task(self, uid: str, *, cancel_series: bool = False) -> bool:
        if uid not in self._tasks:
            return False
        task = self._tasks.pop(uid)
        # Remove shadow event if present
        self._events.pop(uid, None)
        if task.recurrence_series_uid:
            # A deleted occurrence is skipped for good: the window is
            # not refilled by the delete (ADR-033).
            recurrence.reconcile_series(
                self._recurrence_store(),
                task.recurrence_series_uid,
                refill=False,
            )
            if cancel_series:
                recurrence.cancel_series(self._recurrence_store(), task.recurrence_series_uid)
        return True

    # -------------------------------------------------------------------------
    # Recurrence series (ADR-033)
    # -------------------------------------------------------------------------

    def _recurrence_store(self) -> _MockRecurrenceStore:
        """Return the in-memory recurrence store."""
        return _MockRecurrenceStore(self)

    def create_recurrent_task(self, data: TaskCreate, *, rule, materialized_future_count: int, end_date=None):
        """Create a recurrent task with its series and future occurrences."""
        return recurrence.create_recurrent_task(
            self._recurrence_store(),
            data,
            rule=rule,
            materialized_future_count=materialized_future_count,
            end_date=end_date,
        )

    def update_series(self, series_uid: str, changes):
        """Apply a series edit and re-derive the open occurrences."""
        return recurrence.update_series(self._recurrence_store(), series_uid, changes)

    def cancel_series(self, series_uid: str):
        """Cancel the future window of a series and stop its renewal."""
        return recurrence.cancel_series(self._recurrence_store(), series_uid)

    def list_series_summaries(self):
        """Return the summary row of every recurrence series."""
        return recurrence.series_summaries(self._recurrence_store())

    def get_series(self, series_uid: str) -> RecurrenceSeries | None:
        """Return one recurrence series, or None."""
        return self._recurrence_store().get_series(series_uid)

    def list_series(self) -> list[RecurrenceSeries]:
        """Return every recurrence series."""
        return self._recurrence_store().list_series()

    def list_series_tasks(self, series_uid: str) -> list[Task]:
        """Return every task that belongs to the given series."""
        return self._recurrence_store().list_series_tasks(series_uid)

    def get_series_state(self, series_uid: str):
        """Return the inspection state of a series, or None."""
        return recurrence.series_state(self._recurrence_store(), series_uid)

    # -------------------------------------------------------------------------
    # Events
    # -------------------------------------------------------------------------

    def create_event(self, data: EventCreate) -> Event:
        now = self._now()
        event = Event(
            uid=self._new_uid("e"),
            summary=data.summary,
            start=data.start,
            end=data.end,
            location=data.location,
            description=data.description,
            status=data.status,
            created=now,
            modified=now,
        )
        self._events[event.uid] = event
        return event

    def get_event(self, uid: str) -> Event | None:
        return self._events.get(uid)

    def list_events(
        self,
        task_id: str | None = None,
        status: EventStatus | None = None,
        search: str | None = None,
        start: datetime | None = None,
        end: datetime | None = None,
        sort_by: list[str] | None = None,
        sort_order: str = "asc",
    ) -> list[Event]:
        # ``start`` and ``end`` mirror the real facade so callers
        # get the same type contract enforced.
        events = list(self._events.values())
        if task_id is not None:
            events = [e for e in events if e.task_id == task_id]
        if status is not None:
            events = [e for e in events if e.status == status]
        if search:
            needle = search.lower()
            events = [
                e for e in events if needle in e.summary.lower() or (e.description and needle in e.description.lower())
            ]
        if sort_by:
            for key in reversed(sort_by):
                events.sort(
                    key=lambda e, k=key: getattr(e, k, "") or "",
                    reverse=(sort_order == "desc"),
                )
        return events

    def update_event(self, uid: str, data: EventUpdate) -> Event | None:
        event = self._events.get(uid)
        if event is None:
            return None
        if event.task_id is not None:
            raise ValueError(
                f"Event {uid} is a shadow event owned by task {event.task_id}; update via update_task instead"
            )
        update_data = data.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            if value is not None:
                setattr(event, key, value)
        event.modified = self._now()
        return event

    def delete_event(self, uid: str) -> bool:
        event = self._events.get(uid)
        if event is None:
            return False
        if event.task_id is not None:
            raise ValueError(f"Event {uid} is a shadow event; clear scheduled_start on its source task to remove it")
        del self._events[uid]
        return True

    # -------------------------------------------------------------------------
    # Time log
    # -------------------------------------------------------------------------

    def create_time_log_entry(self, data: TimeLogEntryCreate) -> TimeLogEntry:
        # Get-or-create (ADR-060 S1), as in the real layer.
        if data.uid is not None and data.uid in self._time_log:
            return self._time_log[data.uid]
        now = self._now()
        entry = TimeLogEntry(
            uid=data.uid or self._new_uid("l"),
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
        self._time_log[entry.uid] = entry
        return entry

    def get_time_log_entry(self, uid: str) -> TimeLogEntry | None:
        return self._time_log.get(uid)

    def list_time_log(
        self,
        task_id: str | None = None,
        status=None,
        active_only: bool = False,
        sort_by: list[str] | None = None,
        sort_order: str = "asc",
        scope: Literal["all", "completed"] = "completed",
    ) -> list[TimeLogEntry]:
        if active_only and status is not None:
            raise ValueError("active_only and status are mutually exclusive")
        entries = list(self._time_log.values())
        if task_id is not None:
            entries = [e for e in entries if e.task_id == task_id]
        if status is not None:
            entries = [e for e in entries if e.status == status]
        elif active_only:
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

    def update_time_log_entry(self, uid: str, data: TimeLogEntryUpdate) -> TimeLogEntry | None:
        entry = self._time_log.get(uid)
        if entry is None:
            return None
        # Every field that was sent is set, including an explicit
        # null: a cleared field is cleared (ADR-038's patch
        # convention). The CalDAV layer behaves the same way.
        update_data = data.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(entry, key, value)
        return entry

    def stop_time_log_entry(
        self,
        uid: str,
        *,
        completed_at: datetime | None,
        category: TimeLogCategory | None = None,
    ):
        from genesis.tz import to_utc_optional

        entry = self._time_log.get(uid)
        if entry is None:
            return None
        entry.due = session_end(entry.start, entry.due, completed_at)
        entry.completed_at = to_utc_optional(completed_at)
        entry.status = TimeLogStatus.COMPLETED
        if category is not None:
            # The CalDAV layer writes ``entry.category.value`` into the
            # iCal component, so the category has to be the enum and
            # not its string. The mock refuses the string, so a caller
            # that passes one fails here too.
            if not isinstance(category, TimeLogCategory):
                raise TypeError(f"category must be a TimeLogCategory, got {type(category).__name__}")
            entry.category = category
        entry.modified = self._now()
        return entry

    def delete_time_log_entry(self, uid: str) -> bool:
        if uid not in self._time_log:
            return False
        del self._time_log[uid]
        return True

    # -------------------------------------------------------------------------
    # XP events (ADR-026)
    # -------------------------------------------------------------------------

    def create_xp_event(self, data: XpEventCreate) -> XpEvent:
        now = self._now()
        event = XpEvent(
            uid=self._new_uid("x"),
            stat_id=data.stat_id,
            delta=data.delta,
            kind=data.kind,
            source_task_id=data.source_task_id,
            source_session_id=data.source_session_id,
            reason=data.reason,
            occurred_at=data.occurred_at,
            idempotency_key=data.idempotency_key,
            created=now,
            modified=now,
        )
        self._xp_events[event.uid] = event
        return event

    def get_xp_event(self, uid: str) -> XpEvent | None:
        return self._xp_events.get(uid)

    def list_xp_events(
        self,
        *,
        stat_id: str | None = None,
        kind: XpEventKind | None = None,
        source_task_id: str | None = None,
        source_session_id: str | None = None,
        idempotency_key: str | None = None,
        since=None,
        until=None,
        sort_by=None,
        sort_order: str = "desc",
    ) -> list[XpEvent]:
        events = list(self._xp_events.values())
        if stat_id is not None:
            events = [e for e in events if e.stat_id == stat_id]
        if kind is not None:
            events = [e for e in events if e.kind == kind]
        if source_task_id is not None:
            events = [e for e in events if e.source_task_id == source_task_id]
        if source_session_id is not None:
            events = [e for e in events if e.source_session_id == source_session_id]
        if idempotency_key is not None:
            events = [e for e in events if e.idempotency_key == idempotency_key]
        if since is not None:
            events = [e for e in events if e.occurred_at >= since]
        if until is not None:
            events = [e for e in events if e.occurred_at <= until]
        if sort_by:
            for key in reversed(sort_by):
                events.sort(
                    key=lambda e, k=key: getattr(e, k, "") or "",
                    reverse=(sort_order == "desc"),
                )
        else:
            events.sort(key=lambda e: (e.occurred_at, e.uid), reverse=True)
        return events

    def delete_xp_event(self, uid: str) -> bool:
        if uid not in self._xp_events:
            return False
        del self._xp_events[uid]
        return True

    # -------------------------------------------------------------------------
    # Activity events (ADR-047)
    # -------------------------------------------------------------------------

    def create_activity_event(self, data: ActivityEventCreate) -> ActivityEvent:
        now = self._now()
        event = ActivityEvent(
            uid=self._new_uid("a"),
            kind=data.kind,
            text=data.text,
            task_id=data.task_id,
            project_id=data.project_id,
            # Nudged a millisecond past now, the way the real layer
            # does, so the log stays strictly ordered (ADR-047).
            occurred_at=data.occurred_at or now + timedelta(milliseconds=1),
            created=now,
        )
        self._activity_events[event.uid] = event
        return event

    def get_activity_event(self, uid: str) -> ActivityEvent | None:
        return self._activity_events.get(uid)

    def list_activity_events(
        self,
        *,
        task_id: str | None = None,
        project_id: str | None = None,
        kind: ActivityEventKind | None = None,
        since=None,
        until=None,
        sort_by=None,
        sort_order: str = "desc",
    ) -> list[ActivityEvent]:
        events = list(self._activity_events.values())
        if task_id is not None:
            events = [e for e in events if e.task_id == task_id]
        if project_id is not None:
            events = [e for e in events if e.project_id == project_id]
        if kind is not None:
            events = [e for e in events if e.kind == kind]
        if since is not None:
            events = [e for e in events if e.occurred_at >= since]
        if until is not None:
            events = [e for e in events if e.occurred_at <= until]
        if sort_by:
            for key in reversed(sort_by):
                events.sort(
                    key=lambda e, k=key: getattr(e, k, "") or "",
                    reverse=(sort_order == "desc"),
                )
        else:
            events.sort(key=lambda e: (e.occurred_at, e.uid), reverse=True)
        return events

    # -------------------------------------------------------------------------
    # Shadow maintenance (mirrors TasksMixin._reconcile_shadow)
    # -------------------------------------------------------------------------

    def _reconcile_shadow(self, task: Task) -> None:
        if task.scheduled_start is None:
            self._events.pop(task.uid, None)
            return

        duration = task.scheduled_duration if task.scheduled_duration is not None else DEFAULT_SHADOW_DURATION_MINUTES
        self._events[task.uid] = Event(
            uid=task.uid,
            summary=task.title,
            start=task.scheduled_start,
            end=task.scheduled_start + timedelta(minutes=duration),
            status=EventStatus.CONFIRMED,
            task_id=task.uid,
            modified=task.modified,
        )


class _MockRecurrenceStore(RecurrenceStore):
    """In-memory recurrence store for the mock backend (ADR-033).

    Implements the same contract as the CalDAV-backed store, so the
    shared recurrence engine drives both. Reads return copies, exactly
    like the real backend, which parses a fresh entity per read.
    """

    def __init__(self, facade: MockCalDAVFacade) -> None:
        self._facade = facade

    def list_series(self) -> list[RecurrenceSeries]:
        return [series.model_copy(deep=True) for series in self._facade._series.values()]

    def get_series(self, uid: str) -> RecurrenceSeries | None:
        series = self._facade._series.get(uid)
        return series.model_copy(deep=True) if series is not None else None

    def save_series(self, series: RecurrenceSeries) -> None:
        self._facade._series[series.uid] = series.model_copy(deep=True)

    def delete_series(self, uid: str) -> None:
        self._facade._series.pop(uid, None)

    def list_series_tasks(self, series_uid: str) -> list[Task]:
        return [
            task.model_copy(deep=True)
            for task in self._facade._tasks.values()
            if task.recurrence_series_uid == series_uid
        ]

    def get_task(self, uid: str) -> Task | None:
        task = self._facade._tasks.get(uid)
        return task.model_copy(deep=True) if task is not None else None

    def put_task(self, task: Task) -> Task:
        self._facade._tasks[task.uid] = task.model_copy(deep=True)
        self._facade._reconcile_shadow(task)
        return task

    def delete_task(self, uid: str) -> None:
        self._facade._tasks.pop(uid, None)

    def delete_task_shadow(self, uid: str) -> None:
        self._facade._events.pop(uid, None)
