"""Seed the dev instance from the committed fixture.

The dev instance is what an agent (or a human) looks at while the web
UI is being worked on. It holds fake data only: the fixture in
``docs/dev-fixture.json`` is committed, and this script materialises
it into a dev data directory. Nothing here ever touches a real
instance, and the script refuses to run outside a dev home.

Usage::

    uv run python scripts/dev_seed.py                # seed the default dev home
    uv run python scripts/dev_seed.py --home .dev    # seed another home
    uv run python scripts/dev_seed.py --reset        # wipe the home first

The dates in the fixture are relative ("today", "+7d"), so the seeded
instance always has the cases that matter: a task due today, one
overdue, one with no date at all.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_HOME = REPO_ROOT / ".dev" / "home"
FIXTURE_PATH = REPO_ROOT / "docs" / "dev-fixture.json"

# The dev instance's own Radicale. The live one holds 5232, so the dev
# instance must not: two Radicales on one port is one of them failing.
#
# The port comes from the environment, so a second dev instance (a
# worktree, say) can have its own. Two instances that shared a port
# would share a Radicale, and the second seed would write into the
# first one's data.
DEV_DAV_PORT = int(os.environ.get("DEV_DAV_PORT") or os.environ.get("GENESIS__DAV__PORT") or 5237)

MARKER = "DEV-INSTANCE"
"""The file that marks a directory as a dev home.

The seed script refuses to write into a directory without it, so a
mistyped ``--home`` cannot wipe a real data directory.
"""


# ---------------------------------------------------------------------------
# The dates
# ---------------------------------------------------------------------------

_RELATIVE = re.compile(r"^(today|tomorrow|yesterday|[-+]\d+[dwm])$")


def resolve_day(value: str | None, *, today: date) -> date | None:
    """Resolve a fixture date against the day the instance is seeded.

    ``"today"``, ``"tomorrow"``, ``"yesterday"``, and an offset like
    ``"-3d"``, ``"+2w"``, ``"+1m"``. A literal date is refused: it
    rots, and a fixture that rots is a fixture nobody trusts.
    """
    if value is None:
        return None
    if not _RELATIVE.match(value):
        raise ValueError(
            f"the fixture's date {value!r} is not relative; use today, tomorrow, "
            "yesterday, or an offset like -3d, +7d, +2w, +1m"
        )
    if value == "today":
        return today
    if value == "tomorrow":
        return today + timedelta(days=1)
    if value == "yesterday":
        return today - timedelta(days=1)
    sign = -1 if value.startswith("-") else 1
    amount = int(value[1:-1])
    unit = value[-1]
    if unit == "d":
        return today + timedelta(days=sign * amount)
    if unit == "w":
        return today + timedelta(weeks=sign * amount)
    return today + timedelta(days=sign * amount * 30)


def resolve_moment(value: str | None, *, today: date) -> datetime | None:
    """Resolve a fixture datetime: a relative day and a time of day.

    The value ``"now"`` resolves to the moment the seed runs, in local
    time. It exists for sessions that must be live on the focus page
    when the instance is viewed, whatever time of day the seed happens
    to run.
    """
    if value is None:
        return None
    if value == "now":
        return datetime.now().replace(microsecond=0)
    day_part, _, time_part = value.partition(" ")
    day = resolve_day(day_part, today=today)
    if day is None:
        return None
    hour, minute = (int(part) for part in time_part.split(":"))
    return datetime(day.year, day.month, day.day, hour, minute)


# ---------------------------------------------------------------------------
# The dev home
# ---------------------------------------------------------------------------


def dev_env(home: Path) -> dict[str, str]:
    """The environment a dev instance runs in.

    The XDG directories are inside the home, so the dev instance cannot
    read or write a real one. The Radicale gets its own port.
    """
    return {
        "XDG_DATA_HOME": str(home / "share"),
        "XDG_STATE_HOME": str(home / "state"),
        "XDG_CONFIG_HOME": str(home / "config"),
        "GENESIS__DAV__PORT": str(DEV_DAV_PORT),
        "GENESIS__DAV__HOST": "127.0.0.1",
    }


def require_dev_home(home: Path) -> None:
    """Refuse to write outside a marked dev home.

    The marker is written by :func:`prepare_home`. A directory without
    it is not a dev home, and the script will not touch it: a
    mistyped ``--home`` must not wipe a real data directory.
    """
    if not (home / MARKER).exists():
        raise SystemExit(
            f"{home} is not a dev home (no {MARKER} in it). Use --home .dev/home, or run `make dev-reset`."
        )


def stop_radicale(home: Path) -> None:
    """Stop the dev instance's Radicale, if one is running.

    The Radicale holds the data directory open, and it is started by
    the facade rather than by this script, so a previous run's server
    would still be serving the directory this script is about to wipe.
    Wiping under a live server leaves it serving a half-deleted tree,
    and the next write fails with a 500 from the middle of the stack.

    The process is found by its command line, which carries the dev
    home's Radicale config path. The live instance's Radicale points
    somewhere else entirely and is never touched.
    """
    marker = str(home / "share" / "genesis" / "radicale" / "config")
    try:
        found = subprocess.run(
            ["pgrep", "-f", marker],
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return
    for line in found.stdout.split():
        try:
            pid = int(line)
        except ValueError:
            continue
        print(f"  stopping the dev Radicale (pid {pid})")
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            continue
    if found.stdout.strip():
        time.sleep(1.0)


def prepare_home(home: Path, *, reset: bool) -> None:
    """Create the dev home, wiping it first when asked."""
    if reset:
        stop_radicale(home)
        if home.exists():
            print(f"  wiping {home}")
            shutil.rmtree(home)
    home.mkdir(parents=True, exist_ok=True)
    (home / MARKER).write_text(
        "This directory holds the genesis-productivity DEV instance's data.\n"
        "It is fake data from docs/dev-fixture.json. Nothing here is real.\n"
    )


# ---------------------------------------------------------------------------
# The seeding
# ---------------------------------------------------------------------------


def seed(home: Path, fixture: dict) -> None:
    """Create the user, the onboarding decision and the data."""
    # The environment has to be in place before genesis reads it.
    for key, value in dev_env(home).items():
        os.environ[key] = value

    from genesis.category.enums import TimeLogCategory
    from genesis.configs import resolve_config_path
    from genesis.core.facade import Facade
    from genesis.entities import (
        BacklogSpec,
        ContactCreate,
        ProjectCreate,
        ProjectUpdate,
        TaskCreate,
        TaskUpdate,
        TimeLogEntryCreate,
        TimeLogMode,
        TimeLogStatus,
    )
    from genesis.entities.recurrence import RecurrenceAnchor, RecurrenceFrequency, RecurrenceRule
    from genesis.journal.facade import Entry, EntryType
    from genesis.profile.paths import ProfileTarget
    from genesis.users.store import create_user

    today = date.today()
    user = fixture["user"]
    username = user["username"]

    print(f"  creating the user {username!r}")
    create_user(username, user["password"])

    # The facade of the dev USER, not the default one: the API builds
    # its facade from the subject, so the seed must write where the
    # API reads.
    facade = Facade(resolve_config_path(username))

    # The SPA redirects to the setup wizard until the decision is made,
    # so an agent would never see the app.
    print("  completing the onboarding decision")
    facade.onboarding.complete()

    projects: dict[str, str] = {}
    project_names: dict[str, str] = {}
    for project in fixture.get("projects", []):
        backlog = project.get("backlog")
        created = facade.caldav.create_project(
            ProjectCreate(
                name=project["name"],
                description=project.get("description"),
                start_date=resolve_day(project.get("start"), today=today),
                deadline=resolve_day(project.get("deadline"), today=today),
                tags=list(project.get("tags", [])),
                backlog=BacklogSpec(type=backlog["type"], states=list(backlog.get("states", []))) if backlog else None,
            )
        )
        projects[project["key"]] = created.uid
        project_names[project["key"]] = project["name"]
        # A project with a status is closed after it is created:
        # closing a project cascades to its open tasks, so a closed
        # project in the fixture carries no task.
        status = project.get("status")
        if status and status != "needs-action":
            facade.caldav.update_project(created.uid, ProjectUpdate(status=status))
    print(f"  {len(projects)} projects")

    tasks: dict[str, str] = {}
    for task in fixture.get("tasks", []):
        recurrence = task.get("recurrence")
        project_id = projects.get(task.get("project") or "")
        scheduled = resolve_moment(task.get("scheduled"), today=today)
        if recurrence:
            created = facade.caldav.create_recurrent_task(
                TaskCreate(
                    title=task["title"],
                    description=task.get("description"),
                    assigned_date=resolve_day(task.get("assigned"), today=today),
                    priority=task.get("priority"),
                    project_id=project_id,
                    tags=list(task.get("tags", [])),
                ),
                rule=RecurrenceRule(
                    frequency=RecurrenceFrequency(recurrence["frequency"]),
                    interval=recurrence.get("interval", 1),
                    anchor=RecurrenceAnchor(recurrence.get("anchor", "assigned_date")),
                ),
                materialized_future_count=recurrence.get("materialized_future_count", 3),
            )
        else:
            created = facade.caldav.create_task(
                TaskCreate(
                    title=task["title"],
                    description=task.get("description"),
                    assigned_date=resolve_day(task.get("assigned"), today=today),
                    hard_deadline=(
                        datetime.combine(
                            resolve_day(task.get("deadline"), today=today),
                            datetime.min.time(),
                        )
                        if task.get("deadline")
                        else None
                    ),
                    scheduled_start=scheduled,
                    scheduled_duration=task.get("duration_minutes"),
                    priority=task.get("priority"),
                    project_id=project_id,
                    tags=list(task.get("tags", [])),
                )
            )
        # A recurrent task returns the series and its occurrences; a
        # plain one returns the task.
        uid = created.task.uid if hasattr(created, "task") else created.uid
        status = task.get("status")
        if status and status != "needs-action":
            facade.caldav.update_task(uid, TaskUpdate(status=status))
        # A completed task gets its completion moment when the status
        # update lands (apply_task_update stamps now_utc on the
        # transition), so the statistics page has a count.
        tasks[task["key"]] = uid
    print(f"  {len(tasks)} tasks")

    sessions = 0
    for entry in fixture.get("time_log", []):
        facade.caldav.create_time_log_entry(
            TimeLogEntryCreate(
                label=entry["label"],
                start=resolve_moment(entry["start"], today=today),
                due=resolve_moment(entry["due"], today=today) if entry.get("due") else None,
                mode=TimeLogMode(entry["mode"]),
                task_id=tasks.get(entry.get("task") or ""),
                category=TimeLogCategory(entry.get("category", "other")),
                status=TimeLogStatus(entry.get("status", "completed")),
                # A completed session ends when it was stopped; the
                # seed sets it from the due, so the statistics rollup
                # sees the recorded duration (due - start, ADR-014).
                completed_at=resolve_moment(entry["due"], today=today)
                if entry.get("status", "completed") == "completed" and entry.get("due")
                else None,
            )
        )
        sessions += 1
    print(f"  {sessions} time log sessions")

    contacts = 0
    for contact in fixture.get("contacts", []):
        facade.carddav.create_contact(
            ContactCreate(
                name=contact["name"],
                given_name=contact.get("given_name"),
                family_name=contact.get("family_name"),
                emails=contact.get("emails", []),
                phones=contact.get("phones", []),
                organization=contact.get("organization"),
                title=contact.get("title"),
                note=contact.get("note"),
            )
        )
        contacts += 1
    print(f"  {contacts} contacts")

    entries = 0
    for entry in fixture.get("journal", []):
        # The project of a journal entry lives in a footer of the
        # body: "> Project: <name>". The API reads it from there.
        content = entry["content"]
        project_key = entry.get("project")
        if project_key:
            content = f"{content.rstrip()}\n\n> Project: {project_names[project_key]}\n"
        facade.journal.save_entry(
            Entry(
                date=resolve_day(entry.get("date"), today=today),
                title=entry.get("title"),
                type=EntryType(entry["type"]) if entry.get("type") else None,
                content=content,
            )
        )
        entries += 1
    print(f"  {entries} journal entries")

    if fixture.get("profile"):
        facade.profile.write(ProfileTarget.PROFILE, fixture["profile"])
        print("  the profile document")
    if fixture.get("life_story"):
        facade.profile.write(ProfileTarget.LIFE_STORY, fixture["life_story"])
        print("  the life story document")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--home",
        default=str(DEFAULT_HOME),
        help="the dev home (default: %(default)s)",
    )
    parser.add_argument(
        "--fixture",
        default=str(FIXTURE_PATH),
        help="the fixture file (default: %(default)s)",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="wipe the dev home before seeding it",
    )
    args = parser.parse_args()

    home = Path(args.home).resolve()
    fixture = json.loads(Path(args.fixture).read_text())

    print(f"seeding the dev instance in {home}")
    prepare_home(home, reset=args.reset)
    require_dev_home(home)
    seed(home, fixture)
    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
