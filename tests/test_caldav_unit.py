"""Unit tests for CalDAV facade using mock backend.

These tests are fast and do not require a real Radicale server.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from unittest.mock import MagicMock, PropertyMock

import pytest
from caldav.lib.error import NotFoundError
from icalendar import Component

from genesis.caldav.events import list_events
from genesis.caldav.projects import list_projects
from genesis.caldav.tasks import list_tasks
from genesis.entities import (
    EventCreate,
    EventStatus,
    ProjectCreate,
    ProjectStatus,
    ProjectUpdate,
    Task,
    TaskCreate,
    TaskStatus,
    TaskUpdate,
    TimeLogEntryCreate,
    TimeLogMode,
    TimeLogStatus,
)
from tests.mock_caldav import MockCalDAVFacade

# =============================================================================
# Fixtures
# =============================================================================


@pytest.fixture
def facade() -> MockCalDAVFacade:
    """Create a mock CalDAV facade for testing."""
    return MockCalDAVFacade()


# =============================================================================
# Task tests
# =============================================================================


class TestTaskCRUD:
    """Test task CRUD operations."""

    def test_create_task(self, facade: MockCalDAVFacade) -> None:
        """Creating a task returns the task with UID and timestamps."""
        task = facade.create_task(TaskCreate(title="Test task"))

        assert task.uid is not None
        assert task.title == "Test task"
        assert task.status == TaskStatus.NEEDS_ACTION
        assert task.created is not None
        assert task.modified is not None

    def test_get_task(self, facade: MockCalDAVFacade) -> None:
        """Getting a task by UID returns the task."""
        created = facade.create_task(TaskCreate(title="Test task"))

        found = facade.get_task(created.uid)

        assert found is not None
        assert found.uid == created.uid
        assert found.title == "Test task"

    def test_get_task_not_found(self, facade: MockCalDAVFacade) -> None:
        """Getting a non-existent task returns None."""
        assert facade.get_task("nonexistent") is None

    def test_list_tasks(self, facade: MockCalDAVFacade) -> None:
        """Listing tasks returns all tasks."""
        facade.create_task(TaskCreate(title="Task 1"))
        facade.create_task(TaskCreate(title="Task 2"))

        assert len(facade.list_tasks()) == 2

    def test_update_task(self, facade: MockCalDAVFacade) -> None:
        """Updating a task modifies the task in place."""
        task = facade.create_task(TaskCreate(title="Original"))

        updated = facade.update_task(task.uid, TaskUpdate(title="Updated"))

        assert updated is not None
        assert updated.title == "Updated"
        assert updated.created is not None
        assert updated.modified is not None

    def test_update_task_sets_completed_at(self, facade: MockCalDAVFacade) -> None:
        """Marking a task completed sets completed_at."""
        task = facade.create_task(TaskCreate(title="To complete"))

        updated = facade.update_task(task.uid, TaskUpdate(status=TaskStatus.COMPLETED))

        assert updated is not None
        assert updated.status == TaskStatus.COMPLETED
        assert updated.completed_at is not None

    def test_update_task_preserves_project_id_when_not_changed(self, facade: MockCalDAVFacade) -> None:
        """An update with no project fields must leave project_id alone."""
        project = facade.create_project(ProjectCreate(name="Work"))
        task = facade.create_task(TaskCreate(title="Linked", project_id=project.uid))
        # Edit only the title; do not touch project_id or clear_project_id.
        updated = facade.update_task(task.uid, TaskUpdate(title="Renamed"))
        assert updated is not None
        assert updated.project_id == project.uid

    def test_update_task_clear_assigned_date(self, facade: MockCalDAVFacade) -> None:
        """clear_assigned_date removes the assigned date."""
        task = facade.create_task(TaskCreate(title="Dated", assigned_date=date(2030, 3, 4)))
        assert task.assigned_date == date(2030, 3, 4)

        updated = facade.update_task(task.uid, TaskUpdate(clear_assigned_date=True))

        assert updated is not None
        assert updated.assigned_date is None
        reloaded = facade.get_task(task.uid)
        assert reloaded is not None
        assert reloaded.assigned_date is None

    def test_update_task_preserves_assigned_date_when_not_cleared(self, facade: MockCalDAVFacade) -> None:
        """An update without clear_assigned_date must leave assigned_date alone."""
        task = facade.create_task(TaskCreate(title="Dated", assigned_date=date(2030, 3, 4)))

        updated = facade.update_task(task.uid, TaskUpdate(title="Renamed"))

        assert updated is not None
        assert updated.assigned_date == date(2030, 3, 4)

    def test_update_task_clears_completed_at(self, facade: MockCalDAVFacade) -> None:
        """Reopening a completed task clears completed_at."""
        task = facade.create_task(TaskCreate(title="To complete"))
        facade.update_task(task.uid, TaskUpdate(status=TaskStatus.COMPLETED))

        updated = facade.update_task(task.uid, TaskUpdate(status=TaskStatus.NEEDS_ACTION))

        assert updated is not None
        assert updated.status == TaskStatus.NEEDS_ACTION
        assert updated.completed_at is None

    def test_delete_task(self, facade: MockCalDAVFacade) -> None:
        """Deleting a task removes it."""
        task = facade.create_task(TaskCreate(title="To delete"))

        assert facade.delete_task(task.uid) is True
        assert facade.get_task(task.uid) is None

    def test_delete_task_not_found(self, facade: MockCalDAVFacade) -> None:
        """Deleting a non-existent task returns False."""
        assert facade.delete_task("nonexistent") is False


class TestTaskFields:
    """Test the new priority and scheduled_duration fields."""

    def test_create_task_with_priority(self, facade: MockCalDAVFacade) -> None:
        task = facade.create_task(TaskCreate(title="Urgent", priority=1))
        assert task.priority == 1

    def test_create_task_with_scheduled_duration(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Meeting", scheduled_start=start, scheduled_duration=45))
        assert task.scheduled_duration == 45


class TestTaskFilters:
    """Test task filtering."""

    def test_filter_by_status(self, facade: MockCalDAVFacade) -> None:
        """Filtering by status returns only matching tasks."""
        completed = facade.create_task(TaskCreate(title="Completed task"))
        facade.update_task(completed.uid, TaskUpdate(status=TaskStatus.COMPLETED))
        facade.create_task(TaskCreate(title="Active task"))

        active = facade.list_tasks(status=TaskStatus.NEEDS_ACTION)
        assert all(t.status == TaskStatus.NEEDS_ACTION for t in active)

    def test_filter_by_project(self, facade: MockCalDAVFacade) -> None:
        """Filtering by project_id returns only linked tasks."""
        project = facade.create_project(ProjectCreate(name="Work"))
        facade.create_task(TaskCreate(title="Linked", project_id=project.uid))
        facade.create_task(TaskCreate(title="Unlinked"))

        linked = facade.list_tasks(project_id=project.uid)
        assert len(linked) == 1
        assert linked[0].project_id == project.uid

    def test_text_search(self, facade: MockCalDAVFacade) -> None:
        """Text search finds tasks by summary or description."""
        facade.create_task(TaskCreate(title="Buy groceries"))
        facade.create_task(TaskCreate(title="Fix bug", description="Memory leak in parser"))

        results = facade.list_tasks(search="bug")
        assert len(results) == 1


class TestListTasksCompletedAtRange:
    """Test the completed_at_start / completed_at_end filter."""

    def _complete_at(
        self,
        facade: MockCalDAVFacade,
        title: str,
        when: datetime,
        project_id: str | None = None,
    ) -> Task:
        """Create a task and stamp completed_at to a fixed instant.

        ``update_task`` would set ``completed_at`` to wall-clock now,
        which is non-deterministic. We construct the Task directly
        with the desired ``completed_at`` and stash it in the mock's
        internal store.
        """
        created = facade.create_task(TaskCreate(title=title))
        completed = Task(
            uid=created.uid,
            title=title,
            status=TaskStatus.COMPLETED,
            completed_at=when,
            project_id=project_id,
            created=created.created,
            modified=created.modified,
        )
        facade._tasks[created.uid] = completed
        return completed

    def test_in_window(self, facade: MockCalDAVFacade) -> None:
        """Returns tasks whose completed_at is in [start, end)."""
        in_window = self._complete_at(facade, "In", datetime(2026, 3, 15, 10, 0, tzinfo=UTC))
        self._complete_at(facade, "Out", datetime(2026, 4, 1, 10, 0, tzinfo=UTC))

        results = facade.list_tasks(
            completed_at_start=datetime(2026, 3, 1, tzinfo=UTC),
            completed_at_end=datetime(2026, 4, 1, tzinfo=UTC),
        )
        uids = [t.uid for t in results]
        assert in_window.uid in uids
        assert len(results) == 1

    def test_only_start(self, facade: MockCalDAVFacade) -> None:
        """Only completed_at_start set: returns tasks with completed_at >= start."""
        old = self._complete_at(facade, "Old", datetime(2025, 1, 1, tzinfo=UTC))
        recent = self._complete_at(facade, "Recent", datetime(2026, 6, 1, tzinfo=UTC))

        results = facade.list_tasks(
            completed_at_start=datetime(2026, 1, 1, tzinfo=UTC),
        )
        uids = [t.uid for t in results]
        assert recent.uid in uids
        assert old.uid not in uids

    def test_only_end(self, facade: MockCalDAVFacade) -> None:
        """Only completed_at_end set: returns tasks with completed_at < end."""
        before = self._complete_at(facade, "Before", datetime(2026, 1, 1, tzinfo=UTC))
        after = self._complete_at(facade, "After", datetime(2026, 12, 1, tzinfo=UTC))

        results = facade.list_tasks(
            completed_at_end=datetime(2026, 6, 1, tzinfo=UTC),
        )
        uids = [t.uid for t in results]
        assert before.uid in uids
        assert after.uid not in uids

    def test_excludes_uncompleted(self, facade: MockCalDAVFacade) -> None:
        """A NEEDS_ACTION task is never returned even when its
        hard_deadline is in the window. Only completed_at matters."""
        facade.create_task(
            TaskCreate(
                title="Unfinished",
                hard_deadline=datetime(2026, 3, 15, tzinfo=UTC),
            )
        )
        self._complete_at(facade, "Done", datetime(2026, 3, 15, tzinfo=UTC))

        results = facade.list_tasks(
            completed_at_start=datetime(2026, 3, 1, tzinfo=UTC),
            completed_at_end=datetime(2026, 4, 1, tzinfo=UTC),
        )
        assert len(results) == 1
        assert results[0].title == "Done"

    def test_empty_window(self, facade: MockCalDAVFacade) -> None:
        """A window that excludes every completed task returns []."""
        self._complete_at(facade, "Old", datetime(2025, 1, 1, tzinfo=UTC))

        results = facade.list_tasks(
            completed_at_start=datetime(2026, 3, 1, tzinfo=UTC),
            completed_at_end=datetime(2026, 4, 1, tzinfo=UTC),
        )
        assert results == []

    def test_combines_with_project_id(self, facade: MockCalDAVFacade) -> None:
        """project_id filter still applies alongside the completed_at range."""
        project = facade.create_project(ProjectCreate(name="Work"))
        other_project = facade.create_project(ProjectCreate(name="Personal"))

        in_project = self._complete_at(
            facade,
            "In work",
            datetime(2026, 3, 15, tzinfo=UTC),
            project_id=project.uid,
        )
        self._complete_at(
            facade,
            "In personal",
            datetime(2026, 3, 15, tzinfo=UTC),
            project_id=other_project.uid,
        )

        results = facade.list_tasks(
            project_id=project.uid,
            completed_at_start=datetime(2026, 3, 1, tzinfo=UTC),
            completed_at_end=datetime(2026, 4, 1, tzinfo=UTC),
        )
        assert len(results) == 1
        assert results[0].uid == in_project.uid


class TestTaskSorting:
    """Test task sorting."""

    def test_sort_by_created(self, facade: MockCalDAVFacade) -> None:
        """Tasks can be sorted by created date."""
        t1 = facade.create_task(TaskCreate(title="First"))
        t2 = facade.create_task(TaskCreate(title="Second"))

        tasks = facade.list_tasks(sort_by=["created"], sort_order="asc")
        assert tasks[0].uid == t1.uid
        assert tasks[-1].uid == t2.uid

    def test_sort_by_summary(self, facade: MockCalDAVFacade) -> None:
        """Tasks can be sorted by summary."""
        facade.create_task(TaskCreate(title="Zebra"))
        facade.create_task(TaskCreate(title="Apple"))

        tasks = facade.list_tasks(sort_by=["title"], sort_order="asc")
        assert [t.title for t in tasks] == ["Apple", "Zebra"]


# =============================================================================
# Shadow VEVENT tests
# =============================================================================


class TestShadowVEVENT:
    """Tests for the shadow VEVENT pattern (ADR-012 §5)."""

    def test_create_task_with_scheduled_start_creates_shadow(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))

        shadow = facade.get_event(task.uid)
        assert shadow is not None
        assert shadow.uid == task.uid
        assert shadow.task_id == task.uid
        assert shadow.start == start
        assert shadow.end == start + timedelta(minutes=30)  # default duration
        assert shadow.status == EventStatus.CONFIRMED

    def test_create_task_with_scheduled_duration_uses_it(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(
            TaskCreate(
                title="Long meeting",
                scheduled_start=start,
                scheduled_duration=90,
            )
        )

        shadow = facade.get_event(task.uid)
        assert shadow is not None
        assert shadow.end == start + timedelta(minutes=90)

    def test_create_task_without_scheduled_start_creates_no_shadow(self, facade: MockCalDAVFacade) -> None:
        task = facade.create_task(TaskCreate(title="Plain task"))
        assert facade.get_event(task.uid) is None

    def test_update_task_set_scheduled_start_creates_shadow(self, facade: MockCalDAVFacade) -> None:
        task = facade.create_task(TaskCreate(title="No schedule yet"))
        assert facade.get_event(task.uid) is None

        start = datetime(2030, 2, 1, 10, 0, tzinfo=UTC)
        facade.update_task(task.uid, TaskUpdate(scheduled_start=start, scheduled_duration=60))

        shadow = facade.get_event(task.uid)
        assert shadow is not None
        assert shadow.start == start
        assert shadow.end == start + timedelta(minutes=60)

    def test_update_task_clear_scheduled_start_deletes_shadow(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))
        assert facade.get_event(task.uid) is not None

        facade.update_task(task.uid, TaskUpdate(clear_scheduled_start=True))

        assert facade.get_event(task.uid) is None
        # The task itself remains
        assert facade.get_task(task.uid) is not None

    def test_delete_task_removes_shadow(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))
        assert facade.get_event(task.uid) is not None

        facade.delete_task(task.uid)
        assert facade.get_event(task.uid) is None

    def test_update_task_reschedule_updates_shadow(self, facade: MockCalDAVFacade) -> None:
        first = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=first))

        second = datetime(2030, 1, 2, 14, 0, tzinfo=UTC)
        facade.update_task(task.uid, TaskUpdate(scheduled_start=second))

        shadow = facade.get_event(task.uid)
        assert shadow is not None
        assert shadow.start == second

    def test_update_task_summary_propagates_to_shadow(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Old name", scheduled_start=start))

        facade.update_task(task.uid, TaskUpdate(title="New name"))

        shadow = facade.get_event(task.uid)
        assert shadow is not None
        assert shadow.summary == "New name"

    def test_shadow_event_in_list_events_for_task(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))

        shadows = facade.list_events(task_id=task.uid)
        assert len(shadows) == 1
        assert shadows[0].uid == task.uid


class TestShadowVEVENTProtection:
    """Direct mutation of shadow events is refused."""

    def test_cannot_update_shadow_event(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import EventUpdate

        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))

        with pytest.raises(ValueError, match="shadow event"):
            facade.update_event(task.uid, EventUpdate(summary="Renamed"))

    def test_cannot_delete_shadow_event(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Standup", scheduled_start=start))

        with pytest.raises(ValueError, match="shadow event"):
            facade.delete_event(task.uid)


# =============================================================================
# Project tests
# =============================================================================


class TestProjectCRUD:
    """Test project CRUD operations."""

    def test_create_project(self, facade: MockCalDAVFacade) -> None:
        """Creating a project returns the project with UID and timestamps."""
        project = facade.create_project(ProjectCreate(name="New Project"))

        assert project.uid is not None
        assert project.name == "New Project"
        assert project.status == ProjectStatus.NEEDS_ACTION
        assert project.created is not None
        assert project.modified is not None

    def test_get_project(self, facade: MockCalDAVFacade) -> None:
        """Getting a project by UID returns the project."""
        created = facade.create_project(ProjectCreate(name="Test Project"))

        found = facade.get_project(created.uid)
        assert found is not None
        assert found.name == "Test Project"

    def test_get_project_not_found(self, facade: MockCalDAVFacade) -> None:
        """Getting a non-existent project returns None."""
        assert facade.get_project("nonexistent") is None

    def test_list_projects(self, facade: MockCalDAVFacade) -> None:
        """Listing projects returns all projects."""
        facade.create_project(ProjectCreate(name="Project 1"))
        facade.create_project(ProjectCreate(name="Project 2"))

        assert len(facade.list_projects()) == 2

    def test_update_project(self, facade: MockCalDAVFacade) -> None:
        """Updating a project modifies the project in place."""
        project = facade.create_project(ProjectCreate(name="Original"))

        updated = facade.update_project(project.uid, ProjectUpdate(name="Updated"))
        assert updated is not None
        assert updated.name == "Updated"

    def test_update_project_to_canceled_cascades_to_open_tasks(self, facade: MockCalDAVFacade) -> None:
        project = facade.create_project(ProjectCreate(name="Doomed"))
        needs_action = facade.create_task(TaskCreate(title="todo", project_id=project.uid))
        facade.update_task(needs_action.uid, TaskUpdate(status=TaskStatus.IN_PROGRESS))
        in_progress = facade.get_task(needs_action.uid)
        assert in_progress is not None and in_progress.status == TaskStatus.IN_PROGRESS

        needs_action2 = facade.create_task(TaskCreate(title="todo2", project_id=project.uid))
        assert needs_action2.status == TaskStatus.NEEDS_ACTION

        facade.update_project(project.uid, ProjectUpdate(status=ProjectStatus.CANCELED))

        after_a = facade.get_task(needs_action.uid)
        after_b = facade.get_task(needs_action2.uid)
        assert after_a is not None and after_a.status == TaskStatus.CANCELED
        assert after_b is not None and after_b.status == TaskStatus.CANCELED

    def test_update_project_to_completed_cascades_to_open_tasks(self, facade: MockCalDAVFacade) -> None:
        project = facade.create_project(ProjectCreate(name="Shipping"))
        needs_action = facade.create_task(TaskCreate(title="todo", project_id=project.uid))
        facade.update_task(needs_action.uid, TaskUpdate(status=TaskStatus.IN_PROGRESS))
        in_progress = facade.get_task(needs_action.uid)
        assert in_progress is not None and in_progress.status == TaskStatus.IN_PROGRESS

        needs_action2 = facade.create_task(TaskCreate(title="todo2", project_id=project.uid))

        facade.update_project(project.uid, ProjectUpdate(status=ProjectStatus.COMPLETED))

        after_a = facade.get_task(needs_action.uid)
        after_b = facade.get_task(needs_action2.uid)
        assert after_a is not None and after_a.status == TaskStatus.COMPLETED
        assert after_b is not None and after_b.status == TaskStatus.COMPLETED
        assert after_a.completed_at is not None
        assert after_b.completed_at is not None

    def test_update_project_terminal_leaves_terminal_tasks_alone(self, facade: MockCalDAVFacade) -> None:
        project = facade.create_project(ProjectCreate(name="Mixed"))
        already_canceled = facade.create_task(TaskCreate(title="already", project_id=project.uid))
        facade.update_task(already_canceled.uid, TaskUpdate(status=TaskStatus.CANCELED))

        already_completed = facade.create_task(TaskCreate(title="done", project_id=project.uid))
        facade.update_task(already_completed.uid, TaskUpdate(status=TaskStatus.COMPLETED))
        completed_before = facade.get_task(already_completed.uid)
        assert completed_before is not None
        completed_at_before = completed_before.completed_at

        facade.update_project(project.uid, ProjectUpdate(status=ProjectStatus.CANCELED))

        after_canceled = facade.get_task(already_canceled.uid)
        assert after_canceled is not None
        assert after_canceled.status == TaskStatus.CANCELED

        after_completed = facade.get_task(already_completed.uid)
        assert after_completed is not None
        assert after_completed.status == TaskStatus.COMPLETED
        assert after_completed.completed_at == completed_at_before

    def test_update_project_terminal_does_not_affect_other_projects(self, facade: MockCalDAVFacade) -> None:
        a = facade.create_project(ProjectCreate(name="A"))
        b = facade.create_project(ProjectCreate(name="B"))
        t_a = facade.create_task(TaskCreate(title="on A", project_id=a.uid))
        t_b = facade.create_task(TaskCreate(title="on B", project_id=b.uid))

        facade.update_project(a.uid, ProjectUpdate(status=ProjectStatus.CANCELED))

        after_a = facade.get_task(t_a.uid)
        after_b = facade.get_task(t_b.uid)
        assert after_a is not None and after_a.status == TaskStatus.CANCELED
        assert after_b is not None and after_b.status == TaskStatus.NEEDS_ACTION

    def test_delete_project(self, facade: MockCalDAVFacade) -> None:
        """Deleting a project removes it."""
        project = facade.create_project(ProjectCreate(name="To delete"))

        assert facade.delete_project(project.uid) is True
        assert facade.get_project(project.uid) is None


class TestProjectDeletionWithTasks:
    """Test project deletion with linked tasks."""

    def test_delete_project_removes_task_links(self, facade: MockCalDAVFacade) -> None:
        """Deleting a project removes project_id from its tasks."""
        project = facade.create_project(ProjectCreate(name="Test Project"))
        task = facade.create_task(TaskCreate(title="Linked task", project_id=project.uid))

        assert task.project_id == project.uid

        facade.delete_project(project.uid)

        updated_task = facade.get_task(task.uid)
        assert updated_task is not None
        assert updated_task.project_id is None


class TestProjectFilters:
    """Test project filtering."""

    def test_filter_by_status(self, facade: MockCalDAVFacade) -> None:
        completed = facade.create_project(ProjectCreate(name="Done"))
        facade.update_project(completed.uid, ProjectUpdate(status=ProjectStatus.COMPLETED))
        facade.create_project(ProjectCreate(name="Active"))

        active = facade.list_projects(status=ProjectStatus.NEEDS_ACTION)
        assert all(p.status == ProjectStatus.NEEDS_ACTION for p in active)

    def test_text_search(self, facade: MockCalDAVFacade) -> None:
        facade.create_project(ProjectCreate(name="Marketing Campaign"))
        facade.create_project(ProjectCreate(name="Tech"))

        results = facade.list_projects(search="marketing")
        assert len(results) == 1


class TestProjectSorting:
    """Test project sorting."""

    def test_sort_by_name(self, facade: MockCalDAVFacade) -> None:
        facade.create_project(ProjectCreate(name="Zebra"))
        facade.create_project(ProjectCreate(name="Apple"))

        projects = facade.list_projects(sort_by=["name"], sort_order="asc")
        assert [p.name for p in projects] == ["Apple", "Zebra"]


# =============================================================================
# Event tests (standalone events, not shadows)
# =============================================================================


class TestEventCRUD:
    """Test standalone event CRUD."""

    def test_create_event(self, facade: MockCalDAVFacade) -> None:

        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        end = datetime(2030, 3, 1, 10, 0, tzinfo=UTC)

        event = facade.create_event(EventCreate(summary="Coffee", start=start, end=end))

        assert event.uid is not None
        assert event.summary == "Coffee"
        assert event.start == start
        assert event.end == end
        assert event.status == EventStatus.CONFIRMED  # default

    def test_list_events_excludes_shadows_by_default(self, facade: MockCalDAVFacade) -> None:
        """list_events() with no task_id filter returns all events; shadows
        have task_id set so callers can distinguish them if they care."""

        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        end = datetime(2030, 3, 1, 10, 0, tzinfo=UTC)
        facade.create_event(EventCreate(summary="Coffee", start=start, end=end))

        task_start = datetime(2030, 1, 1, 14, 0, tzinfo=UTC)
        facade.create_task(TaskCreate(title="Appt", scheduled_start=task_start))

        all_events = facade.list_events()
        shadows = [e for e in all_events if e.task_id is not None]
        standalone = [e for e in all_events if e.task_id is None]
        assert len(standalone) == 1
        assert len(shadows) == 1


# =============================================================================
# Time log tests
# =============================================================================


class TestTimeLogCRUD:
    """Test time log entry CRUD."""

    def test_create_time_log_entry(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Work on"))

        entry = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Work on",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
                task_id=task.uid,
            )
        )

        assert entry.uid is not None
        assert entry.task_id == task.uid
        assert entry.start == start
        assert entry.due == due
        assert entry.status == TimeLogStatus.NEEDS_ACTION
        assert entry.mode == TimeLogMode.COUNTDOWN

    def test_unaligned_time_log_entry(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        entry = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Gym",
                start=start,
                mode=TimeLogMode.COUNTUP,
            )
        )

        assert entry.task_id is None
        assert entry.due is None
        assert entry.mode == TimeLogMode.COUNTUP

    def test_create_completed_entry_sets_completed_at(self, facade: MockCalDAVFacade) -> None:
        """Retrospective entries round-trip completed_at through create."""
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        end = datetime(2030, 3, 1, 9, 30, tzinfo=UTC)
        task = facade.create_task(TaskCreate(title="Side project"))

        entry = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Morning push",
                start=start,
                due=end,
                completed_at=end,
                status=TimeLogStatus.COMPLETED,
                mode=TimeLogMode.COUNTDOWN,
                task_id=task.uid,
            )
        )

        assert entry.completed_at == end
        assert entry.due == end
        assert entry.status == TimeLogStatus.COMPLETED
        assert entry.task_id == task.uid

        # Listed by default since it's completed; appears in stats rollups.
        completed = facade.list_time_log()
        assert any(e.uid == entry.uid for e in completed)

    def test_active_only_excludes_completed(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)

        a1 = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Active 1",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
            )
        )
        a2 = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Active 2",
                start=start + timedelta(hours=1),
                mode=TimeLogMode.COUNTUP,
            )
        )
        c = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Completed",
                start=start + timedelta(hours=2),
                due=due + timedelta(hours=2),
                mode=TimeLogMode.COUNTDOWN,
            )
        )
        facade.stop_time_log_entry(
            c.uid,
            completed_at=due + timedelta(hours=2),
        )

        active = facade.list_time_log(active_only=True)
        active_uids = {e.uid for e in active}
        assert active_uids == {a1.uid, a2.uid}

        completed = facade.list_time_log()
        assert len(completed) == 1
        assert completed[0].uid == c.uid
        assert completed[0].status == TimeLogStatus.COMPLETED

    def test_scope_all_returns_completed_and_active(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)

        active = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Active",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
            )
        )
        completed = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Completed",
                start=start + timedelta(hours=1),
                due=due + timedelta(hours=1),
                mode=TimeLogMode.COUNTDOWN,
            )
        )
        facade.stop_time_log_entry(
            completed.uid,
            completed_at=due + timedelta(hours=1),
        )

        # The default semantic is unchanged: completed records only.
        default = facade.list_time_log()
        assert {e.uid for e in default} == {completed.uid}

        everything = facade.list_time_log(scope="all")
        assert {e.uid for e in everything} == {active.uid, completed.uid}

    def test_status_filter_exact_match(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)

        active = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Active",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
                status=TimeLogStatus.IN_PROGRESS,
            )
        )
        completed = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Completed",
                start=start + timedelta(hours=1),
                due=due + timedelta(hours=1),
                mode=TimeLogMode.COUNTDOWN,
            )
        )
        facade.stop_time_log_entry(
            completed.uid,
            completed_at=due + timedelta(hours=1),
        )

        assert {e.uid for e in facade.list_time_log(status=TimeLogStatus.COMPLETED)} == {completed.uid}
        assert {e.uid for e in facade.list_time_log(status=TimeLogStatus.IN_PROGRESS)} == {active.uid}

    def test_stop_time_log_entry(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)
        entry = facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="Focus",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
            )
        )

        completed_at = datetime(2030, 3, 1, 9, 30, tzinfo=UTC)
        stopped = facade.stop_time_log_entry(entry.uid, completed_at=completed_at)

        assert stopped is not None
        assert stopped.status == TimeLogStatus.COMPLETED
        assert stopped.due == due
        assert stopped.completed_at == completed_at

    def test_stop_missing_entry_returns_none(self, facade: MockCalDAVFacade) -> None:
        now = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        result = facade.stop_time_log_entry("nonexistent-uid", completed_at=now)
        assert result is None

    def test_list_time_log_filtered_by_task(self, facade: MockCalDAVFacade) -> None:
        start = datetime(2030, 3, 1, 9, 0, tzinfo=UTC)
        due = datetime(2030, 3, 1, 9, 25, tzinfo=UTC)
        t1 = facade.create_task(TaskCreate(title="Task 1"))
        t2 = facade.create_task(TaskCreate(title="Task 2"))

        facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="t1",
                start=start,
                due=due,
                mode=TimeLogMode.COUNTDOWN,
                task_id=t1.uid,
            )
        )
        facade.create_time_log_entry(
            TimeLogEntryCreate(
                label="t2",
                start=start + timedelta(hours=1),
                due=due + timedelta(hours=1),
                mode=TimeLogMode.COUNTDOWN,
                task_id=t2.uid,
            )
        )

        # Stop t2's entry so it appears in the default completed list.
        # The completed list is the default semantic of list_time_log().
        all_entries = facade.list_time_log(task_id=t1.uid)
        assert all_entries == []

        active = facade.list_time_log(task_id=t1.uid, active_only=True)
        assert len(active) == 1
        assert active[0].task_id == t1.uid


# =============================================================================
# Concurrency regression test
# =============================================================================


class TestNoDeleteOnUpdate:
    """Regression: update_task must not delete-then-recreate.

    Asserted by checking that the original Task object's identity is
    preserved across updates. The in-place save pattern means the same
    dict entry holds the same Task instance after update.
    """

    def test_update_task_preserves_object_identity(self, facade: MockCalDAVFacade) -> None:
        task = facade.create_task(TaskCreate(title="Original"))
        original_object_id = id(task)

        facade.update_task(task.uid, TaskUpdate(title="Updated"))

        same = facade.get_task(task.uid)
        assert same is not None
        assert id(same) == original_object_id


# =============================================================================
# Resilience: skip objects whose icalendar_component fetch 404s
# =============================================================================


def _stale_then_good_calendar(good_components: list) -> MagicMock:
    """Build a mock calendar whose .searcher().search() yields a stale
    object first (raises NotFoundError on .icalendar_component) followed
    by good objects whose .icalendar_component returns the provided
    components.
    """
    stale = MagicMock()
    type(stale).icalendar_component = PropertyMock(side_effect=NotFoundError("stale", "404"))

    good_objs = []
    for comp in good_components:
        obj = MagicMock()
        type(obj).icalendar_component = PropertyMock(return_value=comp)
        good_objs.append(obj)

    searcher = MagicMock()
    searcher.add_property_filter = MagicMock()
    searcher.search = MagicMock(return_value=[stale, *good_objs])

    cal = MagicMock()
    cal.searcher = MagicMock(return_value=searcher)
    return cal


class TestStaleObjectResilience:
    """Regression: list_* must skip objects that 404 on access.

    Without per-object try/except, a single stale object listed by the
    server but missing its underlying resource crashes the entire list.
    The calendar page can reproduce this without user action whenever a
    test run leaves a stale VEVENT/VTODO entry behind.
    """

    def _facade_with_calendar(self, cal: MagicMock) -> MagicMock:
        f = MagicMock()
        f._get_calendar = MagicMock(return_value=cal)
        return f

    def test_list_tasks_skips_stale_object(self) -> None:
        from icalendar import Todo

        todo = Todo()
        todo.add("uid", "alive")
        todo.add("summary", "Alive task")
        todo.add("status", "needs-action")

        cal = _stale_then_good_calendar([todo])
        facade = self._facade_with_calendar(cal)

        tasks = list_tasks(facade)  # type: ignore[arg-type]

        assert len(tasks) == 1
        assert tasks[0].uid == "alive"
        assert tasks[0].title == "Alive task"

    def test_list_events_skips_stale_object(self) -> None:
        from icalendar import Event

        ev = Event()
        ev.add("uid", "alive-event")
        ev.add("summary", "Alive event")
        ev.add("dtstart", datetime(2026, 9, 7, 9, 0, tzinfo=UTC))
        ev.add("dtend", datetime(2026, 9, 7, 10, 0, tzinfo=UTC))

        cal = _stale_then_good_calendar([ev])
        facade = self._facade_with_calendar(cal)

        events = list_events(facade)  # type: ignore[arg-type]

        assert len(events) == 1
        assert events[0].uid == "alive-event"

    def test_list_projects_skips_stale_object(self) -> None:
        from icalendar import Todo

        proj = Todo()
        proj.add("uid", "alive-project")
        proj.add("summary", "Alive project")
        proj.add("status", "needs-action")

        cal = _stale_then_good_calendar([proj])
        facade = self._facade_with_calendar(cal)

        projects = list_projects(facade)  # type: ignore[arg-type]

        assert len(projects) == 1
        assert projects[0].uid == "alive-project"


# =============================================================================
# Direct object addressing (ADR-036)
# =============================================================================


def _ical_document(uid: str, summary: str = "Test task") -> str:
    """Return a minimal VCALENDAR document holding one VTODO."""
    return (
        "BEGIN:VCALENDAR\r\n"
        "VERSION:2.0\r\n"
        "PRODID:-//genesis//test//EN\r\n"
        "BEGIN:VTODO\r\n"
        f"UID:{uid}\r\n"
        f"SUMMARY:{summary}\r\n"
        "STATUS:NEEDS-ACTION\r\n"
        "END:VTODO\r\n"
        "END:VCALENDAR\r\n"
    )


class _StubResponse:
    """A minimal stand-in for a python-caldav DAVResponse."""

    def __init__(self, status: int, text: str = "", headers: dict | None = None) -> None:
        self.status = status
        self.raw = text
        self.headers = headers or {}


class _StubClient:
    """A DAV client that answers from a canned table and records calls."""

    def __init__(self, responses: dict[str, _StubResponse]) -> None:
        self.responses = responses
        self.calls: list[tuple[str, str, str, dict]] = []

    def request(self, url: str, method: str = "GET", body: str = "", headers: dict | None = None):
        self.calls.append((method, url, body, headers or {}))
        return self.responses.get(url, _StubResponse(404))

    def urls(self, method: str) -> list[str]:
        return [url for called, url, _, _ in self.calls if called == method]


class _StubCalDAVObject:
    """A stand-in for a python-caldav CalendarObjectResource."""

    def __init__(self, component) -> None:
        self.icalendar_component = component
        self.saved = 0
        self.deleted = 0

    def save(self) -> None:
        self.saved += 1

    def delete(self) -> None:
        self.deleted += 1


class _StubCalendar:
    """A stand-in for a python-caldav Calendar."""

    def __init__(self, url: str, client: _StubClient, objects: dict[str, object] | None = None) -> None:
        self.url = url
        self.client = client
        self.objects = objects or {}
        self.queries: list[str] = []

    def object_by_uid(self, uid: str):
        self.queries.append(uid)
        if uid not in self.objects:
            raise NotFoundError(uid, "404")
        return self.objects[uid]


class TestObjectAddressing:
    """The addressing helper loads one object by href, with a fallback.

    The href is a Radicale convention, not a CalDAV guarantee, so every
    direct load is validated and the helper remembers a collection that
    does not answer by href.
    """

    def test_href_is_the_uid_inside_the_collection(self) -> None:
        from genesis.caldav.objects import object_href

        cal = _StubCalendar("http://dav/cal/tasks/", _StubClient({}))

        assert object_href(cal, "t-abc123") == "http://dav/cal/tasks/t-abc123.ics"

    def test_direct_load_reads_the_href(self) -> None:
        from genesis.caldav.objects import ObjectResolver

        href = "http://dav/cal/tasks/t-abc123.ics"
        client = _StubClient({href: _StubResponse(200, _ical_document("t-abc123"), {"Etag": "v1"})})
        cal = _StubCalendar("http://dav/cal/tasks/", client)

        obj = ObjectResolver().load(cal, "t-abc123")

        assert obj is not None
        assert str(obj.component["uid"]) == "t-abc123"
        assert obj.etag == "v1"
        assert client.urls("GET") == [href]
        assert cal.queries == []

    def test_save_sends_the_body_with_if_match(self) -> None:
        from genesis.caldav.objects import ObjectResolver

        href = "http://dav/cal/tasks/t-abc123.ics"
        client = _StubClient(
            {
                href: _StubResponse(200, _ical_document("t-abc123"), {"Etag": "v1"}),
            }
        )
        cal = _StubCalendar("http://dav/cal/tasks/", client)

        obj = ObjectResolver().load(cal, "t-abc123")
        assert obj is not None
        del obj.component["summary"]
        obj.component.add("summary", "Renamed")
        obj.save()

        method, url, body, headers = client.calls[-1]
        assert method == "PUT"
        assert url == href
        assert headers["If-Match"] == "v1"
        assert "SUMMARY:Renamed" in body

    def test_missing_uid_falls_back_and_keeps_the_fast_path(self) -> None:
        from genesis.caldav.objects import ObjectResolver

        client = _StubClient({})
        cal = _StubCalendar("http://dav/cal/tasks/", client)
        resolver = ObjectResolver()

        assert resolver.load(cal, "t-gone") is None
        assert cal.queries == ["t-gone"]
        # The object does not exist; the collection still answers by href.
        assert resolver.supports_direct("http://dav/cal/tasks/") is True

    def test_404_falls_back_to_the_filtered_query(self) -> None:
        import icalendar

        from genesis.caldav.objects import ObjectResolver

        component = icalendar.Todo()
        component.add("uid", "t-abc123")
        component.add("summary", "Test task")
        stub_object = _StubCalDAVObject(component)

        client = _StubClient({})
        cal = _StubCalendar("http://dav/cal/tasks/", client, {"t-abc123": stub_object})
        resolver = ObjectResolver()

        obj = resolver.load(cal, "t-abc123")

        assert obj is not None
        assert str(obj.component["uid"]) == "t-abc123"
        assert cal.queries == ["t-abc123"]

    def test_uid_mismatch_falls_back_to_the_filtered_query(self) -> None:
        import icalendar

        from genesis.caldav.objects import ObjectResolver

        component = icalendar.Todo()
        component.add("uid", "t-abc123")
        component.add("summary", "Test task")
        stub_object = _StubCalDAVObject(component)

        href = "http://dav/cal/tasks/t-abc123.ics"
        client = _StubClient({href: _StubResponse(200, _ical_document("t-other"))})
        cal = _StubCalendar("http://dav/cal/tasks/", client, {"t-abc123": stub_object})
        resolver = ObjectResolver()

        obj = resolver.load(cal, "t-abc123")

        assert obj is not None
        assert cal.queries == ["t-abc123"]

    def test_fallback_is_remembered_for_the_collection(self) -> None:
        import icalendar

        from genesis.caldav.objects import ObjectResolver

        component = icalendar.Todo()
        component.add("uid", "t-abc123")
        component.add("summary", "Test task")
        stub_object = _StubCalDAVObject(component)

        client = _StubClient({})
        cal = _StubCalendar("http://dav/cal/tasks/", client, {"t-abc123": stub_object})
        resolver = ObjectResolver()

        resolver.load(cal, "t-abc123")
        assert resolver.supports_direct("http://dav/cal/tasks/") is False

        client.calls.clear()
        resolver.load(cal, "t-abc123")

        # The second load goes straight to the filtered query.
        assert client.urls("GET") == []
        assert cal.queries == ["t-abc123", "t-abc123"]


class TestObjectAddressingPositiveFact:
    """A collection that answered by href is known to name its items by UID.

    Once that is known, a 404 means the object does not exist, so the
    resolver does not scan the whole collection to find out.
    """

    def test_a_404_after_a_successful_load_skips_the_filtered_query(self) -> None:
        from genesis.caldav.objects import ObjectResolver

        href = "http://dav/cal/tasks/t-abc123.ics"
        client = _StubClient({href: _StubResponse(200, _ical_document("t-abc123"), {"Etag": "v1"})})
        cal = _StubCalendar("http://dav/cal/tasks/", client)
        resolver = ObjectResolver()

        assert resolver.load(cal, "t-abc123") is not None
        assert cal.queries == []

        # The object does not exist. The collection is known to name
        # its items by UID, so no filtered query is issued.
        assert resolver.load(cal, "t-gone") is None
        assert cal.queries == []

    def test_an_unknown_collection_still_disambiguates_with_the_filtered_query(self) -> None:
        import icalendar

        from genesis.caldav.objects import ObjectResolver

        component = icalendar.Todo()
        component.add("uid", "t-abc123")
        component.add("summary", "Test task")
        stub_object = _StubCalDAVObject(component)

        client = _StubClient({})
        cal = _StubCalendar("http://dav/cal/tasks/", client, {"t-abc123": stub_object})
        resolver = ObjectResolver()

        # The collection was never loaded by href, so the filtered
        # query tells "not named by uid" apart from "does not exist".
        assert resolver.load(cal, "t-abc123") is not None
        assert cal.queries == ["t-abc123"]
        assert resolver.supports_direct("http://dav/cal/tasks/") is False


# =============================================================================
# Tags, backlog and activity events (ADR-047)
# =============================================================================


class TestTagsRoundTrip:
    """Tags survive the iCal to/from pair and the update path."""

    def test_task_tags_round_trip(self) -> None:
        from genesis.caldav.ical import task_from_ical, task_to_ical
        from genesis.entities import Task

        task = Task(uid="t-abc123", title="Test", tags=["se", "in-review"])
        restored = task_from_ical(task_to_ical(task))
        assert restored.tags == ["se", "in-review"]

    def test_a_normal_tag_round_trips_through_the_ical_encoding(self) -> None:
        """A tag without a comma survives the comma-separated encoding."""
        from genesis.caldav.ical import tags_from_ical, tags_to_ical

        encoded = tags_to_ical(["se", "in-review"])
        assert encoded == "se,in-review"
        assert tags_from_ical(encoded) == ["se", "in-review"]

    def test_task_without_tags_round_trips_empty(self) -> None:
        from genesis.caldav.ical import task_from_ical, task_to_ical
        from genesis.entities import Task

        task = Task(uid="t-abc123", title="Test")
        restored = task_from_ical(task_to_ical(task))
        assert restored.tags == []

    def test_project_tags_round_trip(self) -> None:
        from genesis.caldav.ical import project_from_ical, project_to_ical
        from genesis.entities import Project

        project = Project(uid="p-abc123", name="Test", tags=["backlog", "se"])
        restored = project_from_ical(project_to_ical(project))
        assert restored.tags == ["backlog", "se"]

    def test_backlog_spec_round_trip(self) -> None:
        from genesis.caldav.ical import project_from_ical, project_to_ical
        from genesis.entities import BacklogSpec, Project

        project = Project(
            uid="p-abc123",
            name="SE backlog",
            backlog=BacklogSpec(type="se", states=["idea", "ready", "doing", "done"]),
        )
        restored = project_from_ical(project_to_ical(project))
        assert restored.backlog is not None
        assert restored.backlog.type == "se"
        assert restored.backlog.states == ["idea", "ready", "doing", "done"]

    def test_project_without_backlog_round_trips_none(self) -> None:
        from genesis.caldav.ical import project_from_ical, project_to_ical
        from genesis.entities import Project

        project = Project(uid="p-abc123", name="Test")
        restored = project_from_ical(project_to_ical(project))
        assert restored.backlog is None


class TestMockTagAndBacklogFilters:
    """The mock backend mirrors the list filters of the real one."""

    def test_list_tasks_filters_by_tag(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import TaskCreate

        facade.create_task(TaskCreate(title="One", tags=["se", "ready"]))
        facade.create_task(TaskCreate(title="Two", tags=["planned"]))

        assert [t.title for t in facade.list_tasks(tags=["se"])] == ["One"]
        assert [t.title for t in facade.list_tasks(tags=["ready"])] == ["One"]
        assert len(facade.list_tasks(tags=["nope"])) == 0

    def test_list_tasks_filters_by_several_tags(self, facade: MockCalDAVFacade) -> None:
        """The tags of the filter are an OR (ADR-051)."""
        from genesis.entities import TaskCreate

        facade.create_task(TaskCreate(title="One", tags=["se", "ready"]))
        facade.create_task(TaskCreate(title="Two", tags=["planned"]))
        facade.create_task(TaskCreate(title="Three"))

        titles = [t.title for t in facade.list_tasks(tags=["se", "planned"])]

        assert sorted(titles) == ["One", "Two"]

    def test_list_tasks_ignores_an_empty_tag(self, facade: MockCalDAVFacade) -> None:
        """An empty tag is no tag at all.

        The real facade drops it before it pushes the pre-filter: the
        server answers "X-TAGS contains ''" with a 500. The mock
        mirrors the real one.
        """
        from genesis.entities import TaskCreate

        facade.create_task(TaskCreate(title="One", tags=["se"]))
        facade.create_task(TaskCreate(title="Two"))

        assert sorted(t.title for t in facade.list_tasks(tags=[""])) == ["One", "Two"]
        assert [t.title for t in facade.list_tasks(tags=["", "se"])] == ["One"]

    def test_update_task_tags_is_a_whole_list_replace(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import TaskCreate, TaskUpdate

        task = facade.create_task(TaskCreate(title="One", tags=["a", "b"]))
        updated = facade.update_task(task.uid, TaskUpdate(tags=["c"]))
        assert updated is not None
        assert updated.tags == ["c"]
        cleared = facade.update_task(task.uid, TaskUpdate(tags=[]))
        assert cleared is not None
        assert cleared.tags == []

    def test_list_projects_filters_by_tag_and_is_backlog(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import BacklogSpec, ProjectCreate

        facade.create_project(
            ProjectCreate(name="SE backlog", tags=["se"], backlog=BacklogSpec(type="se", states=["ready"]))
        )
        facade.create_project(ProjectCreate(name="Ordinary", tags=["se"]))

        assert sorted(p.name for p in facade.list_projects(tag="se")) == ["Ordinary", "SE backlog"]
        assert [p.name for p in facade.list_projects(is_backlog=True)] == ["SE backlog"]
        assert [p.name for p in facade.list_projects(is_backlog=False)] == ["Ordinary"]

    def test_list_projects_filters_by_backlog_type(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import BacklogSpec, ProjectCreate

        facade.create_project(ProjectCreate(name="SE backlog", backlog=BacklogSpec(type="se", states=["ready"])))
        facade.create_project(ProjectCreate(name="Content backlog", backlog=BacklogSpec(type="cc", states=["draft"])))
        facade.create_project(ProjectCreate(name="Ordinary"))

        assert [p.name for p in facade.list_projects(backlog_type="se")] == ["SE backlog"]
        assert [p.name for p in facade.list_projects(backlog_type="cc")] == ["Content backlog"]
        assert facade.list_projects(backlog_type="nope") == []

    def test_null_backlog_clears_the_designation(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import BacklogSpec, ProjectCreate, ProjectUpdate

        project = facade.create_project(ProjectCreate(name="SE backlog", backlog=BacklogSpec(type="se")))
        updated = facade.update_project(project.uid, ProjectUpdate(backlog=None))
        assert updated is not None
        assert updated.backlog is None


class TestActivityEvents:
    """The activity event log of the mock backend."""

    def test_create_and_list(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import ActivityEventCreate, ActivityEventKind

        facade.create_activity_event(
            ActivityEventCreate(kind=ActivityEventKind.PROGRESS, text="did a thing", task_id="t-abc123")
        )
        events = facade.list_activity_events(task_id="t-abc123")
        assert len(events) == 1
        assert events[0].text == "did a thing"
        assert events[0].kind == ActivityEventKind.PROGRESS

    def test_filter_by_kind(self, facade: MockCalDAVFacade) -> None:
        from genesis.entities import ActivityEventCreate, ActivityEventKind

        facade.create_activity_event(
            ActivityEventCreate(kind=ActivityEventKind.CREATED, text="created", project_id="p-abc123")
        )
        facade.create_activity_event(
            ActivityEventCreate(kind=ActivityEventKind.NOTE, text="a note", project_id="p-abc123")
        )
        assert len(facade.list_activity_events(project_id="p-abc123")) == 2
        assert len(facade.list_activity_events(project_id="p-abc123", kind=ActivityEventKind.NOTE)) == 1

    def test_newest_first(self, facade: MockCalDAVFacade) -> None:
        from datetime import timedelta

        from genesis.entities import ActivityEventCreate, ActivityEventKind

        now = facade._now()
        facade.create_activity_event(
            ActivityEventCreate(
                kind=ActivityEventKind.PROGRESS,
                text="older",
                task_id="t-abc123",
                occurred_at=now - timedelta(hours=1),
            )
        )
        facade.create_activity_event(
            ActivityEventCreate(kind=ActivityEventKind.PROGRESS, text="newer", task_id="t-abc123")
        )
        events = facade.list_activity_events(task_id="t-abc123")
        assert [e.text for e in events] == ["newer", "older"]

    def test_activity_event_ical_round_trip(self) -> None:
        from genesis.caldav.ical import activity_event_from_ical, activity_event_to_ical
        from genesis.entities import ActivityEvent, ActivityEventKind

        event = ActivityEvent(
            uid="a-abc123",
            kind=ActivityEventKind.STATUS_CHANGED,
            text="Status changed: needs-action -> in-progress",
            task_id="t-abc123",
            occurred_at=datetime(2026, 9, 9, 21, 55, 4, tzinfo=UTC),
        )
        restored = activity_event_from_ical(activity_event_to_ical(event))
        assert restored.uid == "a-abc123"
        assert restored.kind == ActivityEventKind.STATUS_CHANGED
        assert restored.text == event.text
        assert restored.task_id == "t-abc123"
        assert restored.occurred_at == event.occurred_at


class TestActivityEventOrdering:
    """The moment of an event keeps its precision through the round trip.

    iCalendar stores DTSTART at second precision, so the log's order
    cannot be built on it alone: two events recorded in the same
    second would tie. The full-precision property is what the order
    is built on (ADR-047).
    """

    def test_the_microseconds_survive_the_ical_round_trip(self) -> None:
        import icalendar

        from genesis.caldav.ical import activity_event_from_ical, activity_event_to_ical
        from genesis.entities import ActivityEvent, ActivityEventKind

        event = ActivityEvent(
            uid="a-abc123",
            kind=ActivityEventKind.PROGRESS,
            text="a note",
            task_id="t-abc123",
            occurred_at=datetime(2026, 9, 9, 21, 55, 4, 123456, tzinfo=UTC),
        )
        # The server stores the serialized text, so the round trip
        # goes through it.
        serialized = activity_event_to_ical(event).to_ical().decode("utf-8")

        # DTSTART is the second-precision twin ...
        assert "DTSTART:20260909T215504Z" in serialized
        # ... and the full-precision property carries the moment.
        assert "X-OCCURRED-AT:2026-09-09T21:55:04.123456+00:00" in serialized

        reparsed = icalendar.Calendar.from_ical(serialized).walk("VEVENT")[0]
        restored = activity_event_from_ical(reparsed)
        assert restored.occurred_at == event.occurred_at
        assert restored.occurred_at.microsecond == 123456

    def test_the_real_module_saves_the_moment_at_full_precision(self) -> None:
        """The real ``caldav/activity.py``, without a server.

        The module talks to a calendar; a stub stands in for it, so
        the part that is not the network is under test.
        """
        from genesis.caldav import activity
        from genesis.entities import ActivityEventCreate, ActivityEventKind

        saved: list[Component] = []

        class _Calendar:
            def save_event(self, component: Component) -> None:
                saved.append(component)

        class _Facade:
            ACTIVITY_COLLECTION = "activity"

            def _get_calendar(self, name: str) -> _Calendar:
                return _Calendar()

        event = activity.create_activity_event(
            _Facade(),  # type: ignore[arg-type]
            ActivityEventCreate(kind=ActivityEventKind.PROGRESS, text="a note", task_id="t-abc123"),
        )

        assert len(saved) == 1
        assert event.created is not None
        assert event.occurred_at > event.created
        # The saved component carries the moment at full precision.
        assert str(saved[0]["x-occurred-at"]).startswith(event.occurred_at.strftime("%Y-%m-%dT%H:%M:%S"))


# =============================================================================
# Etag-keyed listing cache (round 2)
# =============================================================================


class _EtagCalendar:
    """A calendar stub that answers get_properties with a mutable etag."""

    def __init__(self, etag: str, components: list) -> None:
        self.etag = etag
        self.components = components
        self.search_calls = 0

    def get_properties(self, props):
        return {"{DAV:}getetag": self.etag}

    def searcher(self, **kwargs):
        searcher = MagicMock()
        searcher.add_property_filter = MagicMock()

        def _search():
            self.search_calls += 1
            objs = []
            for comp in self.components:
                obj = MagicMock()
                type(obj).icalendar_component = PropertyMock(return_value=comp)
                objs.append(obj)
            return objs

        searcher.search = _search
        return searcher


class _FakeResponse:
    def __init__(self, status: int, raw: str = "") -> None:
        self.status = status
        self.raw = raw


class _FakePropfindResult:
    def __init__(self, href: str, etag: str | None) -> None:
        self.href = href
        self.properties = {"{DAV:}getetag": etag} if etag else {}


class _FakePropfindResponse:
    def __init__(self, results: list) -> None:
        self._results = results

    def parse_propfind(self) -> list:
        return self._results


class _PerItemCalendar:
    """A calendar stub with a mutable collection etag and per-item etags.

    ``get_properties`` answers the depth-0 probe from ``self.etag`` and
    the depth-1 probe from ``self.etags`` (uid -> etag), exactly like
    Radicale. ``client.request`` serves one direct href GET per item.
    """

    def __init__(self, etag: str, components: list) -> None:
        self.etag = etag
        self.components = components
        self.etags = {str(comp.get("uid")): '"e1"' for comp in components}
        self.search_calls = 0
        self.get_calls = 0
        self.depth1_calls = 0
        self.depth1_broken = False
        self.url = "http://127.0.0.1:5240/user/tasks/"
        self.client = self

    def get_properties(self, props, depth=0, parse_response_xml=True):
        if depth == 1:
            self.depth1_calls += 1
            if self.depth1_broken:
                raise RuntimeError("depth-1 unavailable")
            # parse_propfind normalises hrefs to path-only form, as
            # the real library does.
            results = [
                _FakePropfindResult("/user/tasks/", self.etag),
                *[
                    _FakePropfindResult(f"/user/tasks/{uid}.ics", self.etags[uid])
                    for uid in self.etags
                    if any(str(comp.get("uid")) == uid for comp in self.components)
                ],
            ]
            return _FakePropfindResponse(results)
        return {"{DAV:}getetag": self.etag}

    def request(self, href, method="GET", *args, **kwargs):
        self.get_calls += 1
        uid = href.rsplit("/", 1)[-1].removesuffix(".ics")
        for comp in self.components:
            if str(comp.get("uid")) == uid:
                from icalendar import Calendar

                cal = Calendar()
                cal.add_component(comp)
                return _FakeResponse(200, cal.to_ical().decode())
        return _FakeResponse(404)

    def searcher(self, **kwargs):
        searcher = MagicMock()
        searcher.add_property_filter = MagicMock()

        def _search():
            self.search_calls += 1
            objs = []
            for comp in self.components:
                obj = MagicMock()
                type(obj).icalendar_component = PropertyMock(return_value=comp)
                # The seed closure keys on str(obj.url); the real
                # library hands back absolute URLs under the
                # collection URL, exactly as the depth-1 probe
                # resolves them.
                obj.url = f"http://127.0.0.1:5240/user/tasks/{str(comp.get('uid'))}.ics"
                objs.append(obj)
            return objs

        searcher.search = _search
        return searcher


def _todo(uid: str, summary: str) -> Component:
    from icalendar import Todo

    todo = Todo()
    todo.add("uid", uid)
    todo.add("summary", summary)
    todo.add("status", "needs-action")
    return todo


def _vevent(uid: str) -> Component:
    from icalendar import Event

    ev = Event()
    ev.add("uid", uid)
    ev.add("dtstart", datetime(2026, 9, 7, 9, 0, tzinfo=UTC))
    ev.add("x-stat-id", "discipline")
    ev.add("x-delta", 10)
    ev.add("x-kind", "gain")
    ev.add("x-idempotency-key", "")
    return ev


def _project_todo(
    uid: str,
    summary: str,
    status: str = "needs-action",
    tags: str | None = None,
    backlog: str | None = None,
) -> Component:
    from icalendar import Todo

    todo = Todo()
    todo.add("uid", uid)
    todo.add("summary", summary)
    todo.add("status", status)
    if tags:
        todo.add("x-tags", tags)
    if backlog:
        todo.add("x-backlog-type", backlog)
    return todo


def _time_log_todo(uid: str, status: str = "completed", hour: int = 9) -> Component:
    from icalendar import Todo

    todo = Todo()
    todo.add("uid", uid)
    todo.add("summary", f"Session {uid}")
    todo.add("dtstart", datetime(2026, 9, 7, hour, 0, tzinfo=UTC))
    todo.add("status", status)
    todo.add("x-mode", "countup")
    return todo


class TestListingCache:
    """Unfiltered listings are served from the etag-keyed cache.

    The cache is the round 2 change: the unfiltered REPORT plus parse
    of a whole collection is paid once, and repeated reads pay only
    the depth-0 PROPFIND. A changed etag (any write) refetches.
    """

    def _facade(self, calendar: _EtagCalendar | _PerItemCalendar, collection: str) -> MagicMock:
        facade = MagicMock()
        facade._get_calendar = MagicMock(return_value=calendar)
        facade.TASKS_COLLECTION = "tasks"
        facade.XP_EVENTS_COLLECTION = "xp_events"
        facade.TIME_LOG_COLLECTION = "time_log"
        facade.PROJECTS_COLLECTION = "projects"
        return facade

    def test_unfiltered_list_tasks_is_cached_while_the_etag_is_stable(self) -> None:
        calendar = _EtagCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")

        first = list_tasks(facade)  # type: ignore[arg-type]
        second = list_tasks(facade)  # type: ignore[arg-type]

        assert calendar.search_calls == 1
        assert [t.uid for t in first] == ["t-1"]
        assert [t.uid for t in second] == ["t-1"]

    def test_unfiltered_list_tasks_refetches_when_the_etag_changes(self) -> None:
        calendar = _EtagCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")
        assert [t.uid for t in list_tasks(facade)] == ["t-1"]  # type: ignore[arg-type]

        calendar.components = [_todo("t-1", "One"), _todo("t-2", "Two")]
        calendar.etag = "tk-2"
        assert [t.uid for t in list_tasks(facade)] == ["t-1", "t-2"]  # type: ignore[arg-type]
        assert calendar.search_calls == 2

    def test_filtered_list_tasks_bypasses_the_cache(self) -> None:
        calendar = _EtagCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")

        list_tasks(facade, status=TaskStatus.NEEDS_ACTION)  # type: ignore[arg-type]
        list_tasks(facade, status=TaskStatus.NEEDS_ACTION)  # type: ignore[arg-type]

        assert calendar.search_calls == 2

    def test_unfiltered_list_xp_events_is_cached_while_the_etag_is_stable(self) -> None:
        from genesis.caldav.xp_events import list_xp_events

        calendar = _EtagCalendar("xp-1", [_vevent("x-1")])
        facade = self._facade(calendar, "xp_events")

        first = list_xp_events(facade)  # type: ignore[arg-type]
        second = list_xp_events(facade)  # type: ignore[arg-type]

        assert calendar.search_calls == 1
        assert [e.uid for e in first] == ["x-1"]
        assert [e.uid for e in second] == ["x-1"]

    def test_unfiltered_list_time_log_is_cached_while_the_etag_is_stable(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _EtagCalendar("tl-1", [_time_log_todo("l-1"), _time_log_todo("l-2", "in-progress", hour=10)])
        facade = self._facade(calendar, "time_log")

        first = list_time_log(facade, scope="all")  # type: ignore[arg-type]
        second = list_time_log(facade, scope="all")  # type: ignore[arg-type]

        assert calendar.search_calls == 1
        assert [e.uid for e in first] == ["l-2", "l-1"]  # newest first
        assert [e.uid for e in second] == ["l-2", "l-1"]

    def test_list_time_log_active_only_filters_the_cached_listing(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _EtagCalendar("tl-1", [_time_log_todo("l-1"), _time_log_todo("l-2", "in-progress", hour=10)])
        facade = self._facade(calendar, "time_log")

        active = list_time_log(facade, active_only=True, scope="all")  # type: ignore[arg-type]
        completed = list_time_log(facade)  # type: ignore[arg-type]

        # Both shapes ride the same unfiltered REPORT.
        assert calendar.search_calls == 1
        assert [e.uid for e in active] == ["l-2"]
        assert [e.uid for e in completed] == ["l-1"]

    def test_unfiltered_list_time_log_refetches_when_the_etag_changes(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _EtagCalendar("tl-1", [_time_log_todo("l-1")])
        facade = self._facade(calendar, "time_log")
        assert [e.uid for e in list_time_log(facade, scope="all")] == ["l-1"]  # type: ignore[arg-type]

        calendar.components = [_time_log_todo("l-1"), _time_log_todo("l-2", "in-progress", hour=10)]
        calendar.etag = "tl-2"
        assert [e.uid for e in list_time_log(facade, active_only=True, scope="all")] == ["l-2"]  # type: ignore[arg-type]
        assert calendar.search_calls == 2

    def test_filtered_list_time_log_bypasses_the_cache(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _EtagCalendar("tl-1", [_time_log_todo("l-1")])
        facade = self._facade(calendar, "time_log")

        list_time_log(facade, task_id="t-1")  # type: ignore[arg-type]
        list_time_log(facade, task_id="t-1")  # type: ignore[arg-type]
        list_time_log(facade, status=TimeLogStatus.COMPLETED)  # type: ignore[arg-type]
        list_time_log(facade, status=TimeLogStatus.COMPLETED)  # type: ignore[arg-type]

        assert calendar.search_calls == 4

    def test_unfiltered_list_projects_is_cached_while_the_etag_is_stable(self) -> None:
        calendar = _EtagCalendar("pj-1", [_project_todo("p-1", "Alpha"), _project_todo("p-2", "Beta")])
        facade = self._facade(calendar, "projects")

        first = list_projects(facade)  # type: ignore[arg-type]
        second = list_projects(facade)  # type: ignore[arg-type]

        assert calendar.search_calls == 1
        assert [p.uid for p in first] == ["p-1", "p-2"]  # default (name, uid) sort
        assert [p.uid for p in second] == ["p-1", "p-2"]

    def test_unfiltered_list_projects_refetches_when_the_etag_changes(self) -> None:
        calendar = _EtagCalendar("pj-1", [_project_todo("p-1", "Alpha")])
        facade = self._facade(calendar, "projects")
        assert [p.uid for p in list_projects(facade)] == ["p-1"]  # type: ignore[arg-type]

        calendar.components = [_project_todo("p-1", "Alpha"), _project_todo("p-2", "Beta")]
        calendar.etag = "pj-2"
        assert [p.uid for p in list_projects(facade)] == ["p-1", "p-2"]  # type: ignore[arg-type]
        assert calendar.search_calls == 2

    def test_filtered_list_projects_bypasses_the_cache(self) -> None:
        calendar = _EtagCalendar(
            "pj-1",
            [_project_todo("p-1", "Alpha", tags="se,oss"), _project_todo("p-2", "Beta", backlog="se")],
        )
        facade = self._facade(calendar, "projects")

        list_projects(facade, status=ProjectStatus.NEEDS_ACTION)  # type: ignore[arg-type]
        list_projects(facade, status=ProjectStatus.NEEDS_ACTION)  # type: ignore[arg-type]
        list_projects(facade, search="Alpha")  # type: ignore[arg-type]
        list_projects(facade, tag="oss")  # type: ignore[arg-type]
        list_projects(facade, is_backlog=True)  # type: ignore[arg-type]
        list_projects(facade, backlog_type="se")  # type: ignore[arg-type]

        # Every filtered shape fetches fresh: six calls, six REPORTs.
        assert calendar.search_calls == 6

    def test_list_projects_sort_by_runs_on_the_cached_copy(self) -> None:
        calendar = _EtagCalendar("pj-1", [_project_todo("p-1", "Alpha"), _project_todo("p-2", "Beta")])
        facade = self._facade(calendar, "projects")

        descending = list_projects(facade, sort_by=["name"], sort_order="desc")  # type: ignore[arg-type]
        default = list_projects(facade)  # type: ignore[arg-type]

        assert calendar.search_calls == 1
        assert [p.uid for p in descending] == ["p-2", "p-1"]
        assert [p.uid for p in default] == ["p-1", "p-2"]

    def test_unfiltered_list_tasks_refetches_only_the_changed_item(self) -> None:
        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One"), _todo("t-2", "Two")])
        facade = self._facade(calendar, "tasks")

        first = list_tasks(facade)  # type: ignore[arg-type]
        assert [t.uid for t in first] == ["t-1", "t-2"]
        assert calendar.search_calls == 1  # cold fill seeds from one REPORT
        assert calendar.get_calls == 0  # not one direct GET per item

        # One item changes: its etag moves, the collection etag moves.
        calendar.components[1] = _todo("t-2", "Two, edited")
        calendar.etags["t-2"] = '"e2"'
        calendar.etag = "tk-2"
        second = list_tasks(facade)  # type: ignore[arg-type]

        assert [t.title for t in second] == ["One", "Two, edited"]
        assert calendar.get_calls == 1  # only the changed item refetched
        assert calendar.search_calls == 1  # no second REPORT

    def test_unfiltered_list_tasks_serves_the_per_item_cache_on_a_stable_etag(self) -> None:
        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")

        assert [t.uid for t in list_tasks(facade)] == ["t-1"]  # type: ignore[arg-type]
        assert [t.uid for t in list_tasks(facade)] == ["t-1"]  # type: ignore[arg-type]
        assert calendar.get_calls == 0  # cold fill seeded from one REPORT
        assert calendar.search_calls == 1  # second call: depth-0 probe only
        assert calendar.depth1_calls == 1

    def test_unfiltered_list_tasks_shows_new_and_drops_deleted_items(self) -> None:
        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")
        assert [t.uid for t in list_tasks(facade)] == ["t-1"]  # type: ignore[arg-type]

        calendar.components.append(_todo("t-2", "Two"))
        calendar.etags["t-2"] = '"e2"'
        calendar.etag = "tk-2"
        assert [t.uid for t in list_tasks(facade)] == ["t-1", "t-2"]  # type: ignore[arg-type]

        calendar.components = [_todo("t-2", "Two")]
        calendar.etag = "tk-3"
        assert [t.uid for t in list_tasks(facade)] == ["t-2"]  # type: ignore[arg-type]
        assert calendar.get_calls == 1  # t-2 fetched once on appearance; deletion costs no fetch

    def test_unfiltered_list_tasks_falls_back_when_depth1_is_unavailable(self) -> None:
        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One")])
        calendar.depth1_broken = True
        facade = self._facade(calendar, "tasks")

        assert [t.uid for t in list_tasks(facade)] == ["t-1"]  # type: ignore[arg-type]
        assert calendar.search_calls == 1  # whole-collection cache path
        assert calendar.get_calls == 0

    def test_filtered_list_tasks_bypasses_the_per_item_cache(self) -> None:
        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One")])
        facade = self._facade(calendar, "tasks")

        list_tasks(facade, status=TaskStatus.NEEDS_ACTION)  # type: ignore[arg-type]
        list_tasks(facade, status=TaskStatus.NEEDS_ACTION)  # type: ignore[arg-type]

        assert calendar.search_calls == 2
        assert calendar.depth1_calls == 0
        assert calendar.get_calls == 0

    def test_unfiltered_list_xp_events_refetches_only_the_changed_item(self) -> None:
        from genesis.caldav.xp_events import list_xp_events

        calendar = _PerItemCalendar("xp-1", [_vevent("x-1"), _vevent("x-2")])
        facade = self._facade(calendar, "xp_events")

        first = list_xp_events(facade)  # type: ignore[arg-type]
        assert [e.uid for e in first] == ["x-2", "x-1"]  # newest first
        assert calendar.search_calls == 1  # cold fill seeds from one REPORT
        assert calendar.get_calls == 0  # not one direct GET per item

        # One item changes: its etag moves, the collection etag moves.
        changed = _vevent("x-2")
        del changed["x-delta"]
        changed.add("x-delta", 20)
        calendar.components[1] = changed
        calendar.etags["x-2"] = '"e2"'
        calendar.etag = "xp-2"
        second = list_xp_events(facade)  # type: ignore[arg-type]

        assert {e.uid: e.delta for e in second} == {"x-1": 10, "x-2": 20}
        assert calendar.get_calls == 1  # only the changed item refetched
        assert calendar.search_calls == 1  # no second REPORT

    def test_unfiltered_list_xp_events_serves_the_per_item_cache_on_a_stable_etag(self) -> None:
        from genesis.caldav.xp_events import list_xp_events

        calendar = _PerItemCalendar("xp-1", [_vevent("x-1")])
        facade = self._facade(calendar, "xp_events")

        assert [e.uid for e in list_xp_events(facade)] == ["x-1"]  # type: ignore[arg-type]
        assert [e.uid for e in list_xp_events(facade)] == ["x-1"]  # type: ignore[arg-type]
        assert calendar.get_calls == 0  # cold fill seeded from one REPORT
        assert calendar.search_calls == 1  # second call: depth-0 probe only
        assert calendar.depth1_calls == 1

    def test_unfiltered_list_xp_events_shows_new_and_drops_deleted_items(self) -> None:
        from genesis.caldav.xp_events import list_xp_events

        calendar = _PerItemCalendar("xp-1", [_vevent("x-1")])
        facade = self._facade(calendar, "xp_events")
        assert [e.uid for e in list_xp_events(facade)] == ["x-1"]  # type: ignore[arg-type]

        calendar.components.append(_vevent("x-2"))
        calendar.etags["x-2"] = '"e2"'
        calendar.etag = "xp-2"
        assert [e.uid for e in list_xp_events(facade)] == ["x-2", "x-1"]  # type: ignore[arg-type]

        calendar.components = [_vevent("x-2")]
        calendar.etag = "xp-3"
        assert [e.uid for e in list_xp_events(facade)] == ["x-2"]  # type: ignore[arg-type]
        assert calendar.get_calls == 1  # x-2 fetched once on appearance; deletion costs no fetch

    def test_filtered_list_xp_events_bypasses_the_per_item_cache(self) -> None:
        from genesis.caldav.xp_events import list_xp_events

        calendar = _PerItemCalendar("xp-1", [_vevent("x-1")])
        facade = self._facade(calendar, "xp_events")

        list_xp_events(facade, stat_id="discipline")  # type: ignore[arg-type]
        list_xp_events(facade, stat_id="discipline")  # type: ignore[arg-type]

        assert calendar.search_calls == 2
        assert calendar.depth1_calls == 0
        assert calendar.get_calls == 0

    def test_unfiltered_list_time_log_refetches_only_the_changed_item(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _PerItemCalendar("tl-1", [_time_log_todo("l-1"), _time_log_todo("l-2", "in-progress", hour=10)])
        facade = self._facade(calendar, "time_log")

        first = list_time_log(facade, scope="all")  # type: ignore[arg-type]
        assert [e.uid for e in first] == ["l-2", "l-1"]  # newest first
        assert calendar.search_calls == 1  # cold fill seeds from one REPORT
        assert calendar.get_calls == 0  # not one direct GET per item

        # One item changes: its etag moves, the collection etag moves.
        calendar.components[1] = _time_log_todo("l-2", "in-progress", hour=11)
        calendar.etags["l-2"] = '"e2"'
        calendar.etag = "tl-2"
        second = list_time_log(facade, scope="all")  # type: ignore[arg-type]

        assert [e.uid for e in second] == ["l-2", "l-1"]
        assert second[0].start.hour == 11
        assert calendar.get_calls == 1  # only the changed item refetched
        assert calendar.search_calls == 1  # no second REPORT

    def test_unfiltered_list_time_log_serves_the_per_item_cache_on_a_stable_etag(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _PerItemCalendar("tl-1", [_time_log_todo("l-1"), _time_log_todo("l-2", "in-progress", hour=10)])
        facade = self._facade(calendar, "time_log")

        assert [e.uid for e in list_time_log(facade, scope="all")] == ["l-2", "l-1"]  # type: ignore[arg-type]
        assert [e.uid for e in list_time_log(facade, active_only=True, scope="all")] == ["l-2"]  # type: ignore[arg-type]
        assert calendar.get_calls == 0  # cold fill seeded from one REPORT
        assert calendar.search_calls == 1  # second call: depth-0 probe only
        assert calendar.depth1_calls == 1

    def test_unfiltered_list_time_log_shows_new_and_drops_deleted_items(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _PerItemCalendar("tl-1", [_time_log_todo("l-1")])
        facade = self._facade(calendar, "time_log")
        assert [e.uid for e in list_time_log(facade, scope="all")] == ["l-1"]  # type: ignore[arg-type]

        calendar.components.append(_time_log_todo("l-2", "in-progress", hour=10))
        calendar.etags["l-2"] = '"e2"'
        calendar.etag = "tl-2"
        assert [e.uid for e in list_time_log(facade, scope="all")] == ["l-2", "l-1"]  # type: ignore[arg-type]

        calendar.components = [_time_log_todo("l-2", "in-progress", hour=10)]
        calendar.etag = "tl-3"
        assert [e.uid for e in list_time_log(facade, scope="all")] == ["l-2"]  # type: ignore[arg-type]
        assert calendar.get_calls == 1  # l-2 fetched once on appearance; deletion costs no fetch

    def test_filtered_list_time_log_bypasses_the_per_item_cache(self) -> None:
        from genesis.caldav.time_log import list_time_log

        calendar = _PerItemCalendar("tl-1", [_time_log_todo("l-1")])
        facade = self._facade(calendar, "time_log")

        list_time_log(facade, task_id="t-1")  # type: ignore[arg-type]
        list_time_log(facade, task_id="t-1")  # type: ignore[arg-type]

        assert calendar.search_calls == 2
        assert calendar.depth1_calls == 0
        assert calendar.get_calls == 0

    def test_unfiltered_list_projects_refetches_only_the_changed_item(self) -> None:
        calendar = _PerItemCalendar("pj-1", [_project_todo("p-1", "Alpha"), _project_todo("p-2", "Beta")])
        facade = self._facade(calendar, "projects")

        first = list_projects(facade)  # type: ignore[arg-type]
        assert [p.uid for p in first] == ["p-1", "p-2"]
        assert calendar.search_calls == 1  # cold fill seeds from one REPORT
        assert calendar.get_calls == 0  # not one direct GET per item

        # One item changes: its etag moves, the collection etag moves.
        calendar.components[1] = _project_todo("p-2", "Beta, renamed")
        calendar.etags["p-2"] = '"e2"'
        calendar.etag = "pj-2"
        second = list_projects(facade)  # type: ignore[arg-type]

        assert [p.name for p in second] == ["Alpha", "Beta, renamed"]
        assert calendar.get_calls == 1  # only the changed item refetched
        assert calendar.search_calls == 1  # no second REPORT

    def test_unfiltered_list_projects_serves_the_per_item_cache_on_a_stable_etag(self) -> None:
        calendar = _PerItemCalendar("pj-1", [_project_todo("p-1", "Alpha")])
        facade = self._facade(calendar, "projects")

        assert [p.uid for p in list_projects(facade)] == ["p-1"]  # type: ignore[arg-type]
        assert [p.uid for p in list_projects(facade)] == ["p-1"]  # type: ignore[arg-type]
        assert calendar.get_calls == 0  # cold fill seeded from one REPORT
        assert calendar.search_calls == 1  # second call: depth-0 probe only
        assert calendar.depth1_calls == 1

    def test_unfiltered_list_projects_shows_new_and_drops_deleted_items(self) -> None:
        calendar = _PerItemCalendar("pj-1", [_project_todo("p-1", "Alpha")])
        facade = self._facade(calendar, "projects")
        assert [p.uid for p in list_projects(facade)] == ["p-1"]  # type: ignore[arg-type]

        calendar.components.append(_project_todo("p-2", "Beta"))
        calendar.etags["p-2"] = '"e2"'
        calendar.etag = "pj-2"
        assert [p.uid for p in list_projects(facade)] == ["p-1", "p-2"]  # type: ignore[arg-type]

        calendar.components = [_project_todo("p-2", "Beta")]
        calendar.etag = "pj-3"
        assert [p.uid for p in list_projects(facade)] == ["p-2"]  # type: ignore[arg-type]
        assert calendar.get_calls == 1  # p-2 fetched once on appearance; deletion costs no fetch

    def test_filtered_list_projects_bypasses_the_per_item_cache(self) -> None:
        calendar = _PerItemCalendar("pj-1", [_project_todo("p-1", "Alpha")])
        facade = self._facade(calendar, "projects")

        list_projects(facade, status=ProjectStatus.NEEDS_ACTION)  # type: ignore[arg-type]
        list_projects(facade, status=ProjectStatus.NEEDS_ACTION)  # type: ignore[arg-type]

        assert calendar.search_calls == 2
        assert calendar.depth1_calls == 0
        assert calendar.get_calls == 0

    def test_list_tasks_by_series_groups_the_cached_listing(self) -> None:
        from genesis.caldav.recurrence import CalDAVRecurrenceStore

        facade = MagicMock()
        facade.list_tasks = MagicMock(
            return_value=[
                Task(uid="t-1", title="One", recurrence_series_uid="r-1", recurrence_index=0),
                Task(uid="t-2", title="Two", recurrence_series_uid="r-1", recurrence_index=1),
                Task(uid="t-3", title="Three"),
            ]
        )
        store = CalDAVRecurrenceStore(facade)

        grouped = store.list_tasks_by_series()

        assert sorted(grouped) == ["r-1"]
        assert [t.uid for t in grouped["r-1"]] == ["t-1", "t-2"]
        facade.list_tasks.assert_called_once_with()

    def test_cold_fill_seeds_the_per_item_cache_from_one_report(self) -> None:
        from genesis.caldav.listing_cache import cached_list_per_item

        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One"), _todo("t-2", "Two")])
        facade = self._facade(calendar, "tasks")
        seeded: list[Task] = []
        load_calls = 0

        def _seed() -> list[tuple[str, Task]]:
            pairs = []
            for comp in calendar.components:
                href = f"http://127.0.0.1:5240/user/tasks/{str(comp.get('uid'))}.ics"
                pairs.append((href, Task(uid=str(comp.get("uid")), title=str(comp.get("summary")))))
            seeded.extend(p[1] for p in pairs)
            return pairs

        def _load_item(href: str) -> Task | None:
            nonlocal load_calls
            load_calls += 1
            return None

        first = cached_list_per_item(facade, "tasks", lambda: [], _load_item, seed=_seed)
        assert [t.uid for t in first] == ["t-1", "t-2"]
        assert first == seeded  # the seeded items, in probe href order
        assert load_calls == 0  # no per-item GETs on a cold fill
        cache = facade._per_item_caches["tasks"]
        assert cache["_collection_etag"] == "tk-1"
        assert {href: etag for href, (etag, _item) in cache["items"].items()} == {
            "http://127.0.0.1:5240/user/tasks/t-1.ics": '"e1"',
            "http://127.0.0.1:5240/user/tasks/t-2.ics": '"e1"',
        }

        # A second call with an unchanged collection etag pays only
        # the depth-0 probe: no seed, no load_item, no depth-1 probe.
        second = cached_list_per_item(facade, "tasks", lambda: [], _load_item, seed=_seed)
        assert [t.uid for t in second] == ["t-1", "t-2"]
        assert len(seeded) == 2  # _seed not called again
        assert load_calls == 0
        assert calendar.depth1_calls == 1

    def test_seed_rejected_when_href_set_differs_from_the_probe(self) -> None:
        from genesis.caldav.listing_cache import cached_list_per_item

        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One"), _todo("t-2", "Two")])
        facade = self._facade(calendar, "tasks")
        load_calls: list[str] = []

        def _seed() -> list[tuple[str, Task]]:
            # The REPORT skipped t-2 (unparseable), so the seeded
            # href set is a strict subset of the probe's.
            return [
                (
                    "http://127.0.0.1:5240/user/tasks/t-1.ics",
                    Task(uid="t-1", title="One"),
                )
            ]

        def _load_item(href: str) -> Task | None:
            load_calls.append(href)
            uid = href.rsplit("/", 1)[-1].removesuffix(".ics")
            return Task(uid=uid, title=f"Loaded {uid}")

        result = cached_list_per_item(facade, "tasks", lambda: [], _load_item, seed=_seed)
        assert [t.uid for t in result] == ["t-1", "t-2"]  # both members served
        assert [t.title for t in result] == ["Loaded t-1", "Loaded t-2"]  # per-item GETs, not the seed
        assert len(load_calls) == 2

    def test_fallback_flag_skips_the_depth1_probe_after_a_failed_member_get(self) -> None:
        from genesis.caldav.listing_cache import cached_list_per_item

        calendar = _PerItemCalendar("tk-1", [_todo("t-1", "One"), _todo("t-2", "Two")])
        facade = self._facade(calendar, "tasks")
        fetch_calls = 0

        def _fetch() -> list[Task]:
            nonlocal fetch_calls
            fetch_calls += 1
            return [Task(uid="t-1", title="One"), Task(uid="t-2", title="Two")]

        def _load_item(href: str) -> Task | None:
            return None  # every direct GET fails

        first = cached_list_per_item(facade, "tasks", _fetch, _load_item)
        assert [t.uid for t in first] == ["t-1", "t-2"]  # whole-collection fallback
        assert fetch_calls == 1
        assert calendar.depth1_calls == 1

        # Unchanged collection etag: straight to cached_list, no
        # second depth-1 probe, and the fallback is still fresh.
        second = cached_list_per_item(facade, "tasks", _fetch, _load_item)
        assert [t.uid for t in second] == ["t-1", "t-2"]
        assert calendar.depth1_calls == 1
        assert fetch_calls == 1  # cached_list hit, no refetch
