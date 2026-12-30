"""Facade for the application.

The Facade provides a single entry point to the core library.
Each instance represents an independent application context with its own
configuration. Multiple instances can coexist (e.g., multi-user scenarios).

Usage:
    facade = Facade()                          # uses default XDG path
    facade = Facade("/path/to/configs.yaml")   # explicit yaml path

    print(facade.configs.app_name)
    facade.caldav.list_tasks()
    facade.journal.get_entry(today)

    with Facade() as facade:
        facade.caldav.create_task(...)
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

from ..configs import (
    Configs,
    default_ntfy_topic,
    read_config_yaml,
    resolve_ntfy_layers,
)
from ..dav.server import ServerManager
from ..entities import (
    ActivityEventCreate,
    ActivityEventKind,
    ProjectStatus,
    ProjectUpdate,
    TaskStatus,
    TaskUpdate,
)
from ..notify import messages

if TYPE_CHECKING:
    from ..backup.facade import BackupFacade
    from ..caldav.facade import CalDAVFacade
    from ..carddav.facade import CardDAVFacade
    from ..category.enums import TimeLogCategory
    from ..focus_scheduler.scheduler import FocusScheduler
    from ..game.facade import GameClassificationError, GameDisabled, GameFacade
    from ..journal.facade import JournalFacade
    from ..notify.facade import NotifyFacade
    from ..onboarding.facade import OnboardingFacade
    from ..profile.facade import ProfileFacade
    from ..settings.facade import SettingsFacade
from ..game.facade import GameClassificationError, GameDisabled

logger = logging.getLogger(__name__)


class Facade:
    """Single entry point to the application core.

    Args:
        yaml_path: Optional path to a configs.yaml file.
                   If None, uses the default XDG path. If that default
                   file does not exist, uses internal defaults only.
                   If provided but not found, raises FileNotFoundError.
        ensure_server: If True (default), starts the DAV server if not running.
                       Set to False if managing server separately.
    """

    def __init__(
        self,
        yaml_path: str | Path | None = None,
        *,
        ensure_server: bool = True,
    ) -> None:
        self._configs = Configs(yaml_path=yaml_path)
        self._server: ServerManager | None = None
        self._caldav: CalDAVFacade | None = None
        self._carddav: CardDAVFacade | None = None
        self._journal: JournalFacade | None = None
        self._backup: BackupFacade | None = None
        self._profile: ProfileFacade | None = None
        self._game: GameFacade | None = None
        self._focus_scheduler: FocusScheduler | None = None
        self._onboarding: OnboardingFacade | None = None
        self._settings: SettingsFacade | None = None

        if ensure_server:
            self._ensure_server_running()
            self._ensure_scheduler_running()

    def _ensure_server_running(self) -> None:
        """Start the shared Radicale server if not already running.

        Always makes sure the configured user exists in the Radicale
        htpasswd. ``ServerManager.start()`` only calls ``ensure_user``
        on a fresh start; on a long-running deployed server the
        start is a no-op and a newly-created account would not get
        an htpasswd entry, which causes CalDAV lookups to fail.
        ``ensure_user`` is idempotent.

        ADR-019 option A: the data path passed to ``ServerManager``
        is the SHARED ``radicale_root`` (same for every user). One
        Radicale process serves every account; per-user data is
        namespaced by the collection tree under it.
        """
        self._server = ServerManager(
            dav_config=self._configs.dav,
            data_path=self._configs.paths.radicale_root,
        )
        self._server.start()
        self._server.ensure_user(self._configs.dav.username)

    def ensure_server_running(self) -> None:
        """Keep the DAV server alive (idempotent, cheap when up).

        Intended for long-lived / cached facades (e.g. the per-subject
        API facade cache): a sub-millisecond localhost socket probe
        confirms Radicale is reachable, and if it has died, restarts it.
        When the server is already up, ``start()`` returns immediately and
        the htpasswd file is NOT rewritten (that only happens on a fresh
        start), so this is cheap enough to call on every request.
        """
        if self._server is None:
            self._server = ServerManager(
                dav_config=self._configs.dav,
                data_path=self._configs.paths.radicale_root,
            )
        self._server.start()

    @property
    def configs(self) -> Configs:
        """Return the configuration object."""
        return self._configs

    @property
    def caldav(self) -> CalDAVFacade:
        """Return the CalDAV facade for tasks and projects."""
        if self._caldav is None:
            from ..caldav.facade import CalDAVFacade

            cfg = self.configs
            self._caldav = CalDAVFacade(
                server_url=cfg.dav.server_url,
                username=cfg.dav.username,
                password=cfg.dav.password,
            )
        return self._caldav

    @property
    def carddav(self) -> CardDAVFacade:
        """Return the CardDAV facade for contacts."""
        if self._carddav is None:
            from ..carddav.facade import CardDAVFacade

            cfg = self.configs
            self._carddav = CardDAVFacade(
                server_url=cfg.dav.server_url,
                username=cfg.dav.username,
                password=cfg.dav.password,
            )
        return self._carddav

    @property
    def journal(self) -> JournalFacade:
        """Return the Journal facade for markdown entries.

        ADR-019: journal entries live under the SHARED
        ``journal_root``, namespaced per user
        (``<journal_root>/<user>/``). All users see their own
        subtree; one shared root keeps backup and tooling simple.
        """
        if self._journal is None:
            from ..journal.facade import JournalFacade

            cfg = self.configs
            self._journal = JournalFacade(cfg.paths.journal_root / cfg.user)
        return self._journal

    @property
    def profile(self) -> ProfileFacade:
        """Return the Profile facade for profile and life-story storage.

        ADR-025: per-user profile data lives under
        ``<data_home>/genesis/<user>/profile``. The facade is
        constructed lazily so callers that never touch profile
        data don't pay the directory-mkdir cost.
        """
        if self._profile is None:
            from ..profile.facade import ProfileFacade

            self._profile = ProfileFacade(self._configs.paths.profile_root)
        return self._profile

    @property
    def onboarding(self) -> OnboardingFacade:
        """Return the Onboarding facade for the bootstrap decision.

        ADR-032: the decision is the ``onboarding`` section of the
        user's ``configs.yaml``. The legacy JSON state file is read
        once, to seed that section. The facade is constructed lazily
        so callers that never touch the onboarding state don't pay
        for it.
        """
        if self._onboarding is None:
            from ..onboarding import STATE_FILENAME, OnboardingFacade

            self._onboarding = OnboardingFacade(
                self._configs.paths.state / STATE_FILENAME,
                self._configs.yaml_path,
                writer=self.settings.write_onboarding_section,
            )
        return self._onboarding

    @property
    def notify(self) -> NotifyFacade:
        """Return the Notify facade for ntfy POSTs.

        See ADR-027 and ADR-035. The URL and the topic are
        resolved on every access from the current contents of
        ``configs.yaml`` (environment variable -> YAML ->
        default), so an edit made on the Settings page takes
        effect on the next notification, without a restart and
        for every notifier, including the focus schedulers that
        own their own Facade. When the file cannot be read, the
        in-memory snapshot this Facade was built with is used
        instead.

        The facade does NOT swallow errors. Callers (the focus
        page and the focus create dialog) wrap every call in a
        ``try/except`` so a dead ntfy server cannot break the
        page.
        """
        from ..notify.facade import NotifyFacade

        cfg = self.configs.ntfy
        url = cfg.url
        topic = cfg.resolved_topic(self.configs.user)
        try:
            raw = read_config_yaml(self.configs.yaml_path)
        except (OSError, ValueError) as exc:
            logger.warning(
                "Could not read %s, using the ntfy config this process started with: %s",
                self.configs.yaml_path,
                exc,
            )
        else:
            layers = resolve_ntfy_layers(raw)
            url = layers.url
            topic = layers.topic or default_ntfy_topic(self.configs.user)
        return NotifyFacade(url=url, topic=topic)

    @property
    def settings(self) -> SettingsFacade:
        """Return the Settings facade for the editable config.

        ADR-035. The facade reads and writes the per-user
        ``configs.yaml``; the Settings page is its only caller
        this round.
        """
        if self._settings is None:
            from ..settings.facade import SettingsFacade

            self._settings = SettingsFacade(self._configs)
        return self._settings

    @property
    def backup(self) -> BackupFacade:
        """Return the Backup facade for export and restore.

        See ADR-024. The facade reuses this ``Facade``'s configs,
        sub-facades, and ``restart_server`` so a destructive restore
        can invalidate Radicale's in-memory state.
        """
        if self._backup is None:
            from ..backup.facade import BackupFacade

            self._backup = BackupFacade(self)
        return self._backup

    @property
    def game(self) -> GameFacade:
        """Return the Game facade for life-gamification.

        See ADR-026. Lazy-initialized on first access so callers
        who never touch the game layer don't pay the construction
        cost. Honours ``configs.game.enabled``: when False, every
        ``record_xp_event`` call raises ``GameDisabled``.
        """
        if self._game is None:
            from ..game.config import load_game_config
            from ..game.facade import GameFacade

            self._game = GameFacade(self.caldav, load_game_config(self._configs.game))
        return self._game

    # -------------------------------------------------------------------------
    # Facade-level orchestration for the game layer
    # -------------------------------------------------------------------------

    def record_xp_event(
        self,
        *,
        task_id: str | None = None,
        session_id: str | None = None,
        reason: str | None = None,
        stat_id: str | None = None,
        delta: int | None = None,
        idempotency_key: str | None = None,
        occurred_at: datetime | None = None,
    ):
        """Record an XP event for a task, session, or ad-hoc reason.

        Exactly one of ``task_id``, ``session_id``, ``reason`` must
        be supplied. The facade fetches the entity from caldav,
        builds the appropriate ``XpSource``, and delegates to
        ``game.record_xp_event``.

        Idempotency keys auto-derive for tasks/sessions
        (``task:{uid}:completed``, ``session:{uid}:stopped``);
        reason callers must supply an explicit key.

        Returns the persisted ``XpEvent``, or ``None`` if the
        source entity could not be found. ``GameDisabled`` and
        ``GameClassificationError`` propagate to the caller.
        """
        from ..category.enums import TimeLogCategory
        from ..game.source import ReasonSource, SessionSource, TaskSource

        provided = [
            name
            for name, val in (
                ("task_id", task_id),
                ("session_id", session_id),
                ("reason", reason),
            )
            if val is not None
        ]
        if len(provided) != 1:
            raise ValueError(f"exactly one of task_id, session_id, reason is required (got: {provided or 'none'})")

        if task_id is not None:
            task = self.caldav.get_task(task_id)
            if task is None:
                return None
            source = TaskSource(
                task_uid=task.uid,
                title=task.title,
                description=task.description,
            )
            key = idempotency_key or f"task:{task.uid}:completed"
        elif session_id is not None:
            entry = self.caldav.get_time_log_entry(session_id)
            if entry is None:
                return None
            source = SessionSource(
                session_uid=entry.uid,
                label=entry.label,
                category=TimeLogCategory(entry.category),
            )
            key = idempotency_key or f"session:{entry.uid}:stopped"
        else:
            assert reason is not None  # guarded by the provided check above
            if idempotency_key is None:
                raise ValueError("reason source requires an explicit idempotency_key")
            source = ReasonSource(reason=reason)
            key = idempotency_key

        return self.game.record_xp_event(
            source=source,
            stat_id=stat_id,
            delta=delta,
            idempotency_key=key,
            occurred_at=occurred_at,
        )

    # -------------------------------------------------------------------------
    # Recurrent tasks (ADR-033)
    # -------------------------------------------------------------------------

    def create_task(self, data, *, status: TaskStatus | None = None):
        """Create a task and record its ``created`` activity event.

        The domain method for a task creation. The activity event
        rides along with it (ADR-040): the write happens first, the
        event second, and a failing event is logged but never rolls
        back the task.

        ``status`` is the status the new task starts in. It is
        applied as part of the creation and not as a second write the
        caller makes: the task was never in another state, so the
        log records the creation and not a status transition, and the
        creation earns no XP (ADR-048).
        """
        # Get-or-create (ADR-060 S1): a client-supplied uid that
        # already names a task returns it unchanged, and no second
        # `created` event is recorded. The caldav layer returns the
        # existing task, so the domain layer detects the case by
        # re-reading before the write.
        if data.uid is not None and self.caldav.get_task(data.uid) is not None:
            return self.caldav.get_task(data.uid)
        task = self.caldav.create_task(data)
        if status is not None and status != TaskStatus.NEEDS_ACTION:
            task = self.caldav.update_task(task.uid, TaskUpdate(status=status)) or task
        self._record_activity_safely(
            kind="created",
            text=f"Task created: {task.title}",
            task_id=task.uid,
        )
        return task

    def create_project(self, data, *, status: ProjectStatus | None = None):
        """Create a project and record its ``created`` activity event.

        The domain method for a project creation, the same move
        :meth:`create_task` made for tasks (ADR-040).

        ``status`` is the status the new project starts in, applied
        as part of the creation: the project was never in another
        state, so the log records the creation and not a status
        transition (ADR-048).
        """
        project = self.caldav.create_project(data)
        if status is not None and status != ProjectStatus.NEEDS_ACTION:
            project = self.caldav.update_project(project.uid, ProjectUpdate(status=status)) or project
        self._record_activity_safely(
            kind="created",
            text=f"Project created: {project.name}",
            project_id=project.uid,
        )
        return project

    def update_project(self, uid: str, update):
        """Update a project and record a ``status_changed`` event when
        the status transitions.

        The domain method for a project write. The event rides along
        with it (ADR-040): the write happens first, the event second,
        and a failing event is logged but never rolls back the
        project.

        A project that goes to COMPLETED or CANCELED cascades to its
        open tasks (ADR-022). The cascade is part of the write, so
        the tasks it moves get their own ``status_changed`` events.
        """
        existing = self.caldav.get_project(uid)
        cascading = update.status in (ProjectStatus.COMPLETED, ProjectStatus.CANCELED)
        # The tasks' statuses before the write, so the cascade can be
        # told apart from the tasks the write left alone.
        before = {t.uid: t.status for t in self.caldav.list_tasks(project_id=uid)} if cascading else {}
        project = self.caldav.update_project(uid, update)
        if (
            project is not None
            and existing is not None
            and update.status is not None
            and update.status != existing.status
        ):
            self._record_activity_safely(
                kind="status_changed",
                text=f"Status changed: {existing.status.value} -> {project.status.value}",
                project_id=project.uid,
            )
        if cascading:
            for task in self.caldav.list_tasks(project_id=uid):
                previous = before.get(task.uid)
                if previous is not None and previous != task.status:
                    self._record_activity_safely(
                        kind="status_changed",
                        text=f"Status changed: {previous.value} -> {task.status.value}",
                        task_id=task.uid,
                    )
        return project

    def record_activity(
        self,
        *,
        task_id: str | None = None,
        project_id: str | None = None,
        text: str,
        kind: str = "progress",
    ):
        """Append a manual activity event (a progress or note record).

        Exactly one of ``task_id`` / ``project_id`` must be supplied,
        and the entity it names must exist (``ValueError`` otherwise).
        This is the entry point an agent uses instead of appending
        bullets to a description (ADR-048).

        The text is trimmed: a record that is only whitespace is no
        record (``ValueError``).
        """
        text = text.strip()
        if not text:
            raise ValueError("text cannot be empty")
        provided = [name for name, val in (("task_id", task_id), ("project_id", project_id)) if val is not None]
        if len(provided) != 1:
            raise ValueError(f"exactly one of task_id, project_id is required (got: {provided or 'none'})")
        if task_id is not None:
            if self.caldav.get_task(task_id) is None:
                raise ValueError(f"unknown task_id: {task_id}")
        elif project_id is not None:
            if self.caldav.get_project(project_id) is None:
                raise ValueError(f"unknown project_id: {project_id}")
        return self.caldav.create_activity_event(
            ActivityEventCreate(
                kind=ActivityEventKind(kind),
                text=text,
                task_id=task_id,
                project_id=project_id,
            )
        )

    def _record_activity_safely(
        self,
        *,
        kind: str,
        text: str,
        task_id: str | None = None,
        project_id: str | None = None,
    ) -> None:
        """Record an automatic activity event. Swallow exceptions, log them.

        The side effect of a domain event (ADR-040): a failing event
        is a silently missing log entry, not a data loss, so it never
        rolls back the write it records. The warning log is the
        mitigation.
        """
        try:
            self.caldav.create_activity_event(
                ActivityEventCreate(
                    kind=ActivityEventKind(kind),
                    text=text,
                    task_id=task_id,
                    project_id=project_id,
                )
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("activity event recording failed (%s): %s", kind, exc)

    def create_recurrent_task(
        self,
        data,
        *,
        frequency: str,
        interval: int = 1,
        anchor: str,
        materialized_future_count: int | None = None,
        end_date=None,
        status: TaskStatus | None = None,
    ):
        """Create a recurrent task and its series (ADR-033).

        ``materialized_future_count`` is the number of future
        occurrences kept materialized ahead of the current occurrence.
        When it is omitted the per-user global default
        (``configs.recurrence.default_materialized_future_count``) is
        used. The resolved value is persisted on the series, so a later
        change of the global default does not resize this series.

        ``end_date`` is optional: it is the last date an occurrence of
        the series may start on. The series stops renewing after it.

        The ``created`` activity event is recorded for the current
        occurrence, the same event :meth:`create_task` records: the
        recurrence engine owns the occurrence creation, so the event
        rides here rather than inside it (ADR-040).

        ``status`` is the status the current occurrence starts in. It
        is applied as part of the creation, the way
        :meth:`create_task` applies it: the log records the creation
        and not a status transition, and the creation earns no XP
        (ADR-048).

        The tags of the creation land on the current occurrence, the
        one the creation returns. The recurrence engine builds that
        occurrence from the series template, and the template owns no
        tags (ADR-033), so the tags would be dropped without the
        write below. They ride on the same write as the status: one
        write, one occurrence (ADR-048).
        """
        from ..entities import RecurrenceAnchor, RecurrenceFrequency, RecurrenceRule

        count = materialized_future_count
        if count is None:
            count = self.configs.recurrence.default_materialized_future_count
        rule = RecurrenceRule(
            frequency=RecurrenceFrequency(frequency),
            interval=interval,
            anchor=RecurrenceAnchor(anchor),
        )
        created = self.caldav.create_recurrent_task(
            data,
            rule=rule,
            materialized_future_count=count,
            end_date=end_date,
        )
        # The tags are occurrence-owned, so they go on the current
        # occurrence. The series template owns no tags, so the later
        # occurrences of the series carry the series' own tags and
        # not the first occurrence's (ADR-048).
        if status is not None and status != TaskStatus.NEEDS_ACTION:
            write = TaskUpdate(status=status, tags=list(data.tags))
        elif data.tags:
            write = TaskUpdate(tags=list(data.tags))
        else:
            write = None
        if write is not None:
            updated = self.caldav.update_task(created.task.uid, write)
            if updated is not None:
                created.task = updated
        self._record_activity_safely(
            kind="created",
            text=f"Task created: {created.task.title}",
            task_id=created.task.uid,
        )
        return created

    def update_series(self, series_uid: str, changes):
        """Apply a series edit (ADR-033).

        The series edit is the only way to change the schedule of a
        recurrent task: it re-derives the open occurrences of the
        series and never touches the completed history.
        """
        return self.caldav.update_series(series_uid, changes)

    def cancel_series(self, series_uid: str):
        """Cancel a series: the future window stops renewing."""
        return self.caldav.cancel_series(series_uid)

    def list_series_summaries(self):
        """Return the summary row of every recurrence series."""
        return self.caldav.list_series_summaries()

    def complete_task(self, uid: str):
        """Mark a task COMPLETED and fire the XP event.

        Equivalent to ``caldav.update_task(uid, status=COMPLETED)``
        plus ``record_xp_event(task_id=uid, ...)``. XP failure is
        logged but does not propagate; the task is completed either
        way. Productivity writes are the source of truth.
        """
        return self.update_task(uid, TaskUpdate(status=TaskStatus.COMPLETED))

    def update_task(self, uid: str, update: TaskUpdate):
        """Update a task and fire the XP event when it is completed.

        The domain method for a task write. The XP event rides along
        with it: a task that transitions to COMPLETED earns XP, with
        the domain's ``completed_at`` as the event time. The XP
        failure is logged but does not propagate; the task is updated
        either way.

        The XP is for the transition, not for the write: a task that
        was already completed does not earn it again, and a task that
        was created completed never earned it at all (ADR-048).

        The domain's ``ValueError`` (a write the recurrence series
        owns) propagates: the caller maps it to a 409.

        ADR-040.
        """
        # One lookup of the task serves both side effects: the
        # completed-state exit below, and the status-transition
        # activity record.
        existing = self.caldav.get_task(uid)
        previous_status = existing.status if existing is not None else None
        if (
            existing is not None
            and existing.status == TaskStatus.COMPLETED
            and existing.completed_at is not None
            and update.status != TaskStatus.COMPLETED
        ):
            # A completed task that leaves the completed state drops
            # out of that day's completed count: mark that day dirty
            # before the write erases the timestamp.
            self._mark_stats_dirty_safely(existing.completed_at)

        updated = self.caldav.update_task(uid, update)
        if (
            updated is not None
            and previous_status is not None
            and update.status is not None
            and update.status != previous_status
        ):
            self._record_activity_safely(
                kind="status_changed",
                text=f"Status changed: {previous_status.value} -> {updated.status.value}",
                task_id=uid,
            )
        if (
            updated is not None
            and update.status == TaskStatus.COMPLETED
            and previous_status != TaskStatus.COMPLETED
            and updated.status == TaskStatus.COMPLETED
        ):
            self._fire_xp_safely(
                self.record_xp_event,
                task_id=uid,
                occurred_at=updated.completed_at or datetime.now(UTC),
            )
            # The day the completion lands on changes its completed
            # count and cycle-time list. The moment is the domain's
            # stamped ``completed_at``, not the caller's.
            if updated.completed_at is not None:
                self._mark_stats_dirty_safely(updated.completed_at)
        return updated

    def stop_session(
        self,
        uid: str,
        *,
        completed_at: datetime | None,
        category: TimeLogCategory | None = None,
    ):
        """Stop a session, fire the XP event, and notify the user.

        Equivalent to ``caldav.stop_time_log_entry(uid, ...)`` plus
        ``record_xp_event(session_id=uid, ...)``. XP failure is
        logged but does not propagate. The session's recorded end is
        the domain's rule (ADR-014), not the caller's.

        The notification fires only when the stop won the If-Match
        race: the loser gets ``None`` back and sends nothing, so one
        session produces exactly one notification whichever side
        stopped it. ADR-040.
        """
        updated = self.caldav.stop_time_log_entry(
            uid,
            completed_at=completed_at,
            category=category,
        )
        if updated is not None:
            # The session touched the local day of its start and the
            # local day of its recorded end; a session that straddles
            # midnight touches two. Past-day marks keep the day rows
            # honest; today is never served from cache anyway.
            self._mark_stats_dirty_safely(updated.start, completed_at or datetime.now(UTC))
            self._fire_xp_safely(
                self.record_xp_event,
                session_id=uid,
                occurred_at=completed_at or datetime.now(UTC),
            )
            self._notify_safely(lambda: messages.session_finished(updated, task_title=self._task_title(updated)))
        return updated

    def start_session(
        self,
        *,
        label: str,
        mode: str,
        duration_minutes: int | None = None,
        category: str | None = None,
        task_id: str | None = None,
        description: str | None = None,
        uid: str | None = None,
        start: datetime | None = None,
        replay: bool = False,
    ):
        """Start a new focus session.

        Creates a time log entry with status IN_PROGRESS. For
        countdown mode, ``duration_minutes`` is required and sets
        the due time. Optionally flips an aligned task to
        IN_PROGRESS.

        A client-supplied ``uid`` makes the start get-or-create
        (ADR-060 S1): an existing entry under that UID is returned
        unchanged, so a replayed start does not duplicate the
        session. A client-supplied ``start`` records the real
        start, and `due` is `start + duration_minutes` (S2). A
        replayed start (`replay=True`) does not fire the
        "session started" notification (S5).

        Returns the created entry.
        """
        from ..caldav.ical import now_utc
        from ..category.enums import TimeLogCategory
        from ..entities import TimeLogEntryCreate, TimeLogMode, TimeLogStatus

        if uid is not None:
            existing = self.caldav.get_time_log_entry(uid)
            if existing is not None:
                return existing
        now = start if start is not None else now_utc()
        mode_enum = TimeLogMode(mode)
        due = None
        if mode_enum == TimeLogMode.COUNTDOWN:
            if duration_minutes is None:
                raise ValueError("duration_minutes is required for countdown mode")
            due = now + timedelta(minutes=duration_minutes)

        category_enum = TimeLogCategory(category) if category is not None else TimeLogCategory.OTHER

        entry = self.caldav.create_time_log_entry(
            TimeLogEntryCreate(
                uid=uid,
                label=label,
                start=now,
                due=due,
                mode=mode_enum,
                status=TimeLogStatus.IN_PROGRESS,
                task_id=task_id,
                category=category_enum,
                description=description,
            )
        )

        # Flip aligned task to IN_PROGRESS (mirrors the focus page).
        # The write goes through the domain method, so the task's log
        # records the transition (ADR-048).
        task = None
        if task_id is not None:
            task = self.caldav.get_task(task_id)
            if task is not None and task.status != TaskStatus.IN_PROGRESS:
                task = self.update_task(task_id, TaskUpdate(status=TaskStatus.IN_PROGRESS)) or task

        # A replayed start (ADR-060 S5) does not fire a late
        # "session started": the user started the session hours
        # ago, and the notification would arrive after the fact.
        if not replay:
            self._notify_safely(
                lambda: messages.session_started(entry, task_title=task.title if task is not None else None)
            )

        return entry

    def lodge_completed_session(
        self,
        *,
        label: str,
        start: datetime,
        duration_minutes: int,
        category: str | None = None,
        task_id: str | None = None,
        description: str | None = None,
    ):
        """Lodge a completed focus session (retrospective logging).

        Creates a time log entry that is already COMPLETED: both
        ``due`` and ``completed_at`` are ``start + duration``.
        Fires the XP event. Returns the created entry.

        No notification: a retrospective log is a backfill of work
        that already happened, not an event the user is waiting on.
        ADR-040.
        """
        from ..category.enums import TimeLogCategory
        from ..entities import TimeLogEntryCreate, TimeLogMode, TimeLogStatus
        from ..tz import to_utc

        start_utc = to_utc(start)
        end_utc = start_utc + timedelta(minutes=duration_minutes)

        category_enum = TimeLogCategory(category) if category is not None else TimeLogCategory.OTHER

        entry = self.caldav.create_time_log_entry(
            TimeLogEntryCreate(
                label=label,
                start=start_utc,
                due=end_utc,
                completed_at=end_utc,
                mode=TimeLogMode.COUNTDOWN,
                status=TimeLogStatus.COMPLETED,
                task_id=task_id,
                category=category_enum,
                description=description,
            )
        )

        self._fire_xp_safely(
            self.record_xp_event,
            session_id=entry.uid,
            occurred_at=end_utc,
        )
        # A retrospective log usually lands in a past day: that is
        # precisely the case the cache cannot know about on its own.
        self._mark_stats_dirty_safely(start_utc, end_utc)
        return entry

    def discard_session(self, uid: str) -> bool:
        """Delete an active session. Returns True if deleted."""
        return self.caldav.delete_time_log_entry(uid)

    def delete_task(self, uid: str, *, cancel_series: bool = False) -> bool:
        """Delete a task and mark its data days dirty.

        The write is ``caldav.delete_task`` plus the scorecard's dirty
        mark: a task that carried a ``completed_at`` (or was open at
        some point) changes the day rows of its lifecycle, and only the
        task's own timestamps say which days those are. Read them
        before the delete, because the delete removes the object.

        The domain's ``ValueError`` (a write a recurrence series owns)
        propagates, as it does from :meth:`update_task`.
        """
        existing = self.caldav.get_task(uid)
        deleted = self.caldav.delete_task(uid, cancel_series=cancel_series)
        if deleted and existing is not None:
            moments = [m for m in (existing.created, existing.completed_at, existing.modified) if m is not None]
            self._mark_stats_dirty_safely(*moments)
        return deleted

    def _mark_stats_dirty_safely(self, *moments: datetime | None) -> None:
        """Mark the scorecard's day rows dirty for the local days the
        UTC moments touch. Swallow exceptions, log them.

        The third side effect of a domain event, alongside the XP event
        and the notification (ADR-040, extended by ADR-041). The
        failure policy is the same mechanism with a weaker promise:
        a missed mark is a stale day, not a data loss, and the row's
        etag snapshot repairs it on the next roll. The facade passes
        raw UTC moments and never dates; the local-day mapping is the
        stats module's business.
        """
        from ..stats.store import mark_dirty

        try:
            mark_dirty(self.configs.paths.data, *moments)
        except Exception as exc:  # noqa: BLE001
            logger.warning("stats day-mark failed: %s", exc)

    def _fire_xp_safely(self, fn, **kwargs) -> None:
        """Run ``fn(**kwargs)``. Swallow exceptions, log them.

        Used by ``complete_task`` and ``stop_session`` so XP layer
        failures never roll back the productivity write.
        """
        try:
            fn(**kwargs)
        except GameDisabled:
            # User has the game layer off. Expected.
            pass
        except GameClassificationError as exc:
            # Inference failed. Logged because it usually points to
            # a session/task the keyword engine couldn't classify.
            logger.warning("XP classification failed: %s", exc)
        except Exception as exc:
            # Anything else: log loudly so we see it, but do not
            # break the caller.
            logger.warning("XP event fire failed: %s", exc)

    def _notify_safely(self, builder: Callable[[], tuple[str, str, list[str]]]) -> None:
        """Build a notification and post it to ntfy. Never raises.

        Used by ``start_session`` and ``stop_session`` so a dead ntfy
        server never rolls back the productivity write. The transport
        raises; this wrapper logs and swallows, the same policy the
        XP event uses. ADR-040.
        """
        try:
            title, message, tags = builder()
            self.notify.send(title, message, tags=tags)
        except Exception as exc:
            logger.warning("ntfy notification failed: %s", exc)

    def _task_title(self, entry) -> str | None:
        """Return the title of the task a session is aligned to.

        ``None`` when the session is unaligned or the task is gone
        (a legitimate race). The title names the work in the
        notification, where the session label alone may not.
        """
        if not entry.task_id:
            return None
        try:
            task = self.caldav.get_task(entry.task_id)
        except Exception as exc:
            logger.warning("task title lookup failed for %s: %s", entry.task_id, exc)
            return None
        return task.title if task is not None else None

    def _ensure_scheduler_running(self) -> None:
        """Start the focus scheduler thread for this user.

        Lazy import keeps the dependency direction one-way:
        ``genesis.core`` does not import ``genesis.focus_scheduler``
        at module load. Tests that mock :class:`ServerManager`
        also patch
        :func:`genesis.focus_scheduler.runtime.ensure_scheduler_running`
        to a no-op so the Facade stays cheap to construct and
        does not leak threads across test cases.

        ADR-029.
        """
        from ..focus_scheduler.runtime import ensure_scheduler_running

        self._focus_scheduler = ensure_scheduler_running(self._configs.user)

    @property
    def focus_scheduler(self) -> FocusScheduler | None:
        """Return the focus scheduler for this user.

        Plain read of ``_focus_scheduler``, which is set
        eagerly in :meth:`__init__` when ``ensure_server=True``.
        Returns ``None`` when the Facade was constructed with
        ``ensure_server=False`` (a one-shot CLI read, the UI's
        nav peek, etc.).

        ADR-029.
        """
        return self._focus_scheduler

    def stop_focus_scheduler(self) -> None:
        """Stop the focus scheduler of this Facade's user.

        The scheduler is a per-user, per-process resource owned by
        :mod:`genesis.focus_scheduler.runtime`; one scheduler serves
        every Facade of that user. Call this only from a caller that
        owns the scheduler's lifetime (the ``scheduler start`` CLI, the
        UI teardown, the API's facade eviction).
        """
        if self._focus_scheduler is None:
            return
        from ..focus_scheduler.runtime import stop_for_user

        stop_for_user(self._configs.user)
        self._focus_scheduler = None

    def shutdown(self) -> None:
        """Stop the DAV server if this Facade started it.

        The focus scheduler is NOT stopped here: it is a per-user
        resource shared by every Facade of that user, and its lifetime
        belongs to :mod:`genesis.focus_scheduler.runtime` (which
        documents that "a Facade that returns from a request does not
        stop the scheduler"). A request-scoped Facade that stopped it
        would kill the notifications for the whole process after the
        first request. Use :meth:`stop_focus_scheduler` to stop it
        deliberately.
        """
        if self._server is not None:
            self._server.stop()
            self._server = None

    def restart_server(self) -> None:
        """Restart the Radicale server for this Facade's user.

        Used after a migration that moved the user's data dir:
        the previously-running Radicale is still bound to the
        pre-migration paths in its in-memory config, so CalDAV
        calls would 500 until the process is replaced.

        Safe to call when no server is running (start path runs as
        normal). Safe to call repeatedly.
        """
        if self._server is None:
            self._ensure_server_running()
            return
        was_running = self._server.is_running()
        if was_running:
            self._server.stop()
        self._server.start()
        self._server.ensure_user(self._configs.dav.username)
        if was_running:
            import sys as _sys

            print(
                f"Radicale restarted for user '{self._configs.dav.username}'",
                file=_sys.stderr,
            )

    def __enter__(self) -> Facade:
        """Context manager entry."""
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        """Context manager exit."""
        self.shutdown()
