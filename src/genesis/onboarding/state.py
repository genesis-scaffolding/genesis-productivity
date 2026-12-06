"""Durable bootstrap state for the onboarding wizard.

The onboarding decision lives in the user's configuration file
(``<config>/genesis/<user>/configs.yaml``, the ``onboarding``
section). This module owns the model of that decision and the
readers and writers of the **legacy** state file, the JSON file the
decision used to live in:

    <state>/genesis/<user>/onboarding.json

The legacy file is read **once**, to seed the configuration, and is
ignored afterwards (ADR-032, amended in the Vite + React SPA port).

The module is a leaf: standard library plus pydantic, no
``genesis.configs``, no ``genesis.ui``, no DAV client. That keeps the
state machine unit-testable without Streamlit and without a server
(ADR-011).

Two rules make the state safe to read from the app's nav path:

- A missing configuration section means the account predates the
  wizard. Such an account is never interrupted.
- A legacy state file with a pending wizard seeds the configuration
  the first time the configuration is read.

See ADR-032.
"""

from __future__ import annotations

import logging
import os
import tempfile
from collections.abc import Mapping
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from typing import Any

from pydantic import BaseModel

logger = logging.getLogger(__name__)

STATE_FILENAME = "onboarding.json"
"""Name of the per-user state file inside the user's state directory."""


class OnboardingStatus(StrEnum):
    """Lifecycle of the bootstrap.

    ``completed`` and ``skipped`` are terminal: the app does not
    ask again. They are kept apart so the Settings page can report
    what happened.
    """

    NOT_STARTED = "not_started"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    SKIPPED = "skipped"

    @property
    def is_terminal(self) -> bool:
        """True for the statuses that end the bootstrap."""
        return self in (OnboardingStatus.COMPLETED, OnboardingStatus.SKIPPED)


class OnboardingStep(StrEnum):
    """The wizard's steps.

    The wire values are the lowercase enum names. They are the ids
    stored in ``current_step``.
    """

    PURPOSE = "purpose"
    PROFILE = "profile"
    PROJECTS = "projects"
    TASKS = "tasks"
    JOURNALS = "journals"
    CONTACTS = "contacts"


STEP_ORDER: tuple[OnboardingStep, ...] = (
    OnboardingStep.PURPOSE,
    OnboardingStep.PROFILE,
    OnboardingStep.PROJECTS,
    OnboardingStep.TASKS,
    OnboardingStep.JOURNALS,
    OnboardingStep.CONTACTS,
)
"""The order the steps are walked in."""


class OnboardingState(BaseModel):
    """The durable state of one account's bootstrap.

    Attributes:
        status: Where the bootstrap stands.
        current_step: Step id the wizard resumes at, or None.
        started_at: When the wizard was first opened.
        updated_at: When the state last changed.
        completed_at: When the wizard was completed.
        skipped_at: When the wizard was skipped.
        attempts: How many times the wizard has been started.
    """

    status: OnboardingStatus = OnboardingStatus.SKIPPED
    current_step: str | None = None
    started_at: datetime | None = None
    updated_at: datetime | None = None
    completed_at: datetime | None = None
    skipped_at: datetime | None = None
    attempts: int = 0

    model_config = {"extra": "ignore"}

    @property
    def is_terminal(self) -> bool:
        """True when the bootstrap is finished (completed or skipped)."""
        return self.status.is_terminal

    @property
    def never_run(self) -> bool:
        """True when the account was never offered the wizard.

        A missing state file reads as a skipped state with no
        ``skipped_at``. That is the "this account predates the
        wizard" verdict.
        """
        return self.status is OnboardingStatus.SKIPPED and self.skipped_at is None


def read_state(path: Path) -> OnboardingState:
    """Return the state stored at ``path``.

    A missing file, an unreadable file, or a file that does not
    parse all read as the terminal "predates the wizard" state.
    The unreadable cases log a warning; the missing case does not,
    because a missing file is the normal state for an account that
    was created before the wizard existed.
    """
    path = Path(path)
    if not path.exists():
        return OnboardingState()
    try:
        raw = path.read_text()
    except OSError as exc:
        logger.warning("Could not read the onboarding state at %s: %s", path, exc)
        return OnboardingState()
    try:
        return OnboardingState.model_validate_json(raw)
    except ValueError as exc:
        logger.warning("Could not parse the onboarding state at %s: %s", path, exc)
        return OnboardingState()


def write_state(path: Path, state: OnboardingState) -> None:
    """Write ``state`` to ``path`` atomically, mode 0o600.

    A temp file in the same directory is written first and then
    moved over the target with ``os.replace``, so a reader never
    sees a half-written file. Mirrors the users table's write
    pattern.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".onboarding.", suffix=".json.tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w") as f:
            f.write(state.model_dump_json(indent=2))
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except Exception:
        # Best-effort cleanup; os.replace is atomic so the real
        # file is untouched on failure.
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def now_utc() -> datetime:
    """Return the current time as a UTC datetime."""
    return datetime.now(UTC)


class OnboardingDecision(BaseModel):
    """The onboarding decision, as it is stored in the configuration.

    The decision is the single source of truth for "has this account
    been onboarded?". It lives in the ``onboarding`` section of the
    user's configuration file (ADR-032, amended).

    Attributes:
        completed: The wizard ran to its end (or the user decided to
            skip it). The decision is made.
        skipped: The user skipped the wizard rather than completing it.
        started_at: When the wizard was first opened.
        completed_at: When the decision was made.
        current_step: The step the wizard resumes at.
        attempts: How many times the wizard has been started.
        predates_wizard: True when the account has no configuration
            section at all: it was created before the wizard existed
            and is never interrupted.
    """

    completed: bool = False
    skipped: bool = False
    started_at: datetime | None = None
    completed_at: datetime | None = None
    current_step: str | None = None
    attempts: int = 0
    predates_wizard: bool = False

    model_config = {"extra": "ignore"}

    @property
    def is_decided(self) -> bool:
        """True when the wizard must not be offered again."""
        return self.completed or self.skipped or self.predates_wizard


def decision_from_section(section: Mapping[str, Any] | None) -> OnboardingDecision:
    """Return the decision a configuration section holds.

    A missing section means the account predates the wizard: it is
    never interrupted, so the decision counts as made.
    """
    if not isinstance(section, Mapping):
        return OnboardingDecision(completed=True, predates_wizard=True)

    def _as_datetime(value: Any) -> datetime | None:
        if isinstance(value, datetime):
            return value
        if isinstance(value, str) and value:
            try:
                return datetime.fromisoformat(value)
            except ValueError:
                return None
        return None

    return OnboardingDecision(
        completed=bool(section.get("completed", False)),
        skipped=bool(section.get("skipped", False)),
        started_at=_as_datetime(section.get("started_at")),
        completed_at=_as_datetime(section.get("completed_at")),
        current_step=section.get("current_step") or None,
        attempts=int(section.get("attempts") or 0),
    )


def section_from_decision(decision: OnboardingDecision) -> dict[str, Any]:
    """Return the configuration section a decision is stored as."""
    return {
        "completed": decision.completed,
        "skipped": decision.skipped,
        "started_at": decision.started_at.isoformat() if decision.started_at else None,
        "completed_at": decision.completed_at.isoformat() if decision.completed_at else None,
        "current_step": decision.current_step,
        "attempts": decision.attempts,
    }


def decision_from_legacy_state(state: OnboardingState) -> OnboardingDecision:
    """Return the decision a legacy state file implies.

    A legacy file with a pending wizard is the signal that the
    configuration has to be seeded. A legacy file that is terminal
    means the account has seen the wizard already.
    """
    if state.never_run:
        # No legacy file at all: the account predates the wizard.
        return OnboardingDecision(completed=True, predates_wizard=True)
    if state.status is OnboardingStatus.COMPLETED:
        return OnboardingDecision(completed=True, completed_at=state.completed_at, attempts=state.attempts)
    if state.status is OnboardingStatus.SKIPPED:
        return OnboardingDecision(completed=True, skipped=True, attempts=state.attempts)
    return OnboardingDecision(
        completed=False,
        skipped=False,
        started_at=state.started_at,
        current_step=state.current_step,
        attempts=state.attempts,
    )


def legacy_state_is_pending(state: OnboardingState) -> bool:
    """True when a legacy state file describes a wizard in progress."""
    return not state.is_terminal and not state.never_run


def resolve_decision(
    section: Mapping[str, Any] | None,
    legacy: OnboardingState,
) -> tuple[OnboardingDecision, bool]:
    """Resolve the decision from the configuration and the legacy file.

    Returns the decision and whether the configuration still has to be
    seeded. The configuration section is the source of truth; the
    legacy file is consulted only when the section is missing, and
    only a pending legacy wizard asks for a seed.
    """
    if section is not None:
        return decision_from_section(section), False
    decision = decision_from_legacy_state(legacy)
    return decision, legacy_state_is_pending(legacy)


__all__ = [
    "STATE_FILENAME",
    "STEP_ORDER",
    "OnboardingDecision",
    "OnboardingState",
    "OnboardingStatus",
    "OnboardingStep",
    "decision_from_legacy_state",
    "decision_from_section",
    "legacy_state_is_pending",
    "now_utc",
    "read_state",
    "resolve_decision",
    "section_from_decision",
    "write_state",
]
