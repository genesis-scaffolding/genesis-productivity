"""Facade for the onboarding wizard's decision.

The decision ("has this account been onboarded?") lives in the
user's configuration file, in the ``onboarding`` section. The legacy
JSON state file is read **once**, to seed that section, and is
ignored afterwards (ADR-032, amended in the Vite + React SPA port).

One facade per user. It owns the decision and is the only entry
point the rest of the app uses: the UI asks it whether the wizard is
still pending, the settings facade asks it for the decision it
reports, and the account-creation hook asks it to initialise.

The facade knows nothing about Streamlit and nothing about the data
the wizard creates. It only knows about the wizard's own state. See
ADR-032.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from .state import (
    STATE_FILENAME,
    STEP_ORDER,
    OnboardingDecision,
    OnboardingState,
    OnboardingStatus,
    OnboardingStep,
    now_utc,
    read_state,
    resolve_decision,
    section_from_decision,
)

logger = logging.getLogger(__name__)

SectionWriter = Callable[[Mapping[str, Any]], None]
"""Writes the ``onboarding`` section into the user's configuration."""


def _default_writer(config_path: Path) -> SectionWriter:
    """Return a writer that merges the section into the config file.

    The settings facade is the configuration file's writer in the
    application; this fallback exists for the callers that build an
    onboarding facade on their own (and for the tests).
    """

    def _write(section: Mapping[str, Any]) -> None:
        from ..configs import read_config_yaml, write_config_yaml

        raw = read_config_yaml(config_path)
        raw["onboarding"] = dict(section)
        write_config_yaml(config_path, raw)

    return _write


class OnboardingFacade:
    """Read and write one account's onboarding decision.

    Args:
        state_path: Path of the **legacy** JSON state file. Normally
            ``<state_home>/genesis/<user>/onboarding.json``. It is
            read once, to seed the configuration.
        config_path: Path of the user's ``configs.yaml``. The
            ``onboarding`` section of that file is the decision.
        writer: Writes the ``onboarding`` section into the
            configuration file. Defaults to a writer that merges the
            section into the file itself.
    """

    def __init__(
        self,
        state_path: Path,
        config_path: Path | None = None,
        *,
        writer: SectionWriter | None = None,
    ) -> None:
        self._state_path = Path(state_path)
        self._config_path = Path(config_path) if config_path is not None else None
        self._writer = writer or (_default_writer(self._config_path) if self._config_path is not None else None)

    @property
    def state_path(self) -> Path:
        """The legacy state file this facade reads once."""
        return self._state_path

    @property
    def config_path(self) -> Path | None:
        """The configuration file that holds the decision."""
        return self._config_path

    # ----- Reads ---------------------------------------------------------

    def _read_section(self) -> Mapping[str, Any] | None:
        """Return the ``onboarding`` section of the configuration."""
        if self._config_path is None:
            return None
        from ..configs import read_config_yaml

        try:
            raw = read_config_yaml(self._config_path)
        except (OSError, ValueError):
            return None
        section = raw.get("onboarding")
        if not isinstance(section, Mapping):
            return None
        return section

    def decision(self) -> OnboardingDecision:
        """Return the account's onboarding decision.

        The configuration section is the source of truth. When it is
        missing, the legacy state file is consulted **once**: a
        pending legacy wizard seeds the configuration, and an account
        without either predates the wizard and is never interrupted.
        """
        decision, needs_seed = resolve_decision(self._read_section(), read_state(self._state_path))
        if needs_seed:
            self._write_decision(decision)
        return decision

    def is_pending(self) -> bool:
        """True while the bootstrap is still outstanding.

        This is the single gate the app asks before it decides to
        suppress the navigation.
        """
        return not self.decision().is_decided

    def state(self) -> OnboardingState:
        """Return the decision in the legacy state shape.

        The Streamlit wizard reads this shape; the SPA reads the
        configuration field. Both read the same decision.
        """
        decision = self.decision()
        if decision.predates_wizard:
            status = OnboardingStatus.SKIPPED
        elif decision.completed and decision.skipped:
            status = OnboardingStatus.SKIPPED
        elif decision.completed:
            status = OnboardingStatus.COMPLETED
        elif decision.started_at is not None:
            status = OnboardingStatus.IN_PROGRESS
        else:
            status = OnboardingStatus.NOT_STARTED
        return OnboardingState(
            status=status,
            current_step=decision.current_step,
            started_at=decision.started_at,
            updated_at=decision.completed_at,
            completed_at=decision.completed_at,
            skipped_at=decision.completed_at if status is OnboardingStatus.SKIPPED else None,
            attempts=decision.attempts,
        )

    # ----- Writes --------------------------------------------------------

    def _write_decision(self, decision: OnboardingDecision) -> OnboardingDecision:
        """Persist a decision into the configuration file."""
        if self._writer is None:
            logger.warning("No configuration writer for the onboarding decision; nothing was written.")
            return decision
        self._writer(section_from_decision(decision))
        return decision

    def initialise(self) -> OnboardingDecision:
        """Give a brand-new account its decision.

        Writes ``completed: false``, which is the signal that the
        account was created after the wizard shipped and has to be
        offered the wizard. The wizard has not started yet, so
        ``started_at`` stays empty.
        """
        current = self.decision()
        if not current.predates_wizard:
            return current
        decision = OnboardingDecision(
            completed=False,
            skipped=False,
            started_at=None,
            attempts=0,
        )
        return self._write_decision(decision)

    def start(self, step: OnboardingStep = STEP_ORDER[0]) -> OnboardingDecision:
        """Open the wizard at ``step``.

        Moves a ``not_started`` account to ``in_progress``, stamps
        ``started_at`` the first time, and counts the attempt.
        Calling it on an account that is already running does not
        count a second attempt.
        """
        decision = self.decision()
        now = now_utc()
        if decision.started_at is None:
            decision.started_at = now
            decision.attempts += 1
        decision.current_step = step.value
        return self._write_decision(decision)

    def set_step(self, step: OnboardingStep) -> OnboardingDecision:
        """Record the step the wizard resumes at."""
        decision = self.decision()
        decision.current_step = step.value
        return self._write_decision(decision)

    def complete(self) -> OnboardingDecision:
        """Mark the bootstrap as completed."""
        decision = self.decision()
        now = now_utc()
        decision.completed = True
        decision.skipped = False
        decision.completed_at = now
        decision.current_step = None
        return self._write_decision(decision)

    def skip(self) -> OnboardingDecision:
        """Mark the bootstrap as skipped.

        Skipping is terminal in the same way completing is: the
        system does not ask again.
        """
        decision = self.decision()
        now = now_utc()
        decision.completed = True
        decision.skipped = True
        decision.completed_at = now
        decision.current_step = None
        return self._write_decision(decision)

    def restart(self) -> OnboardingDecision:
        """Start the wizard again from a terminal state.

        Moves the decision back to "not completed", resets the step
        to the first one, clears the completion timestamp, and counts
        the attempt.

        Only the onboarding decision is touched. The account's data is
        left exactly as it is.
        """
        decision = self.decision()
        now = now_utc()
        decision.completed = False
        decision.skipped = False
        decision.completed_at = None
        decision.started_at = now
        decision.current_step = STEP_ORDER[0].value
        decision.attempts += 1
        return self._write_decision(decision)


__all__ = [
    "STATE_FILENAME",
    "STEP_ORDER",
    "OnboardingDecision",
    "OnboardingFacade",
    "OnboardingState",
    "OnboardingStatus",
    "OnboardingStep",
]
