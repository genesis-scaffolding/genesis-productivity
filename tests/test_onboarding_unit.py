"""Unit tests for the onboarding decision.

No Streamlit, no server, no DAV client. The decision lives in the
user's configuration file; the legacy JSON state file is read once,
to seed it, and is ignored afterwards. ADR-032.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

import pytest
import yaml

from genesis.onboarding import (
    STATE_FILENAME,
    STEP_ORDER,
    OnboardingFacade,
    OnboardingState,
    OnboardingStatus,
    OnboardingStep,
    read_state,
    write_state,
)


@pytest.fixture
def config_path(tmp_path: Path) -> Path:
    """The configuration file the decision is stored in."""
    path = tmp_path / "genesis" / "alice" / "configs.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")
    return path


@pytest.fixture
def facade(tmp_path: Path, config_path: Path) -> OnboardingFacade:
    """Return a facade bound to a temp state file and configuration."""
    return OnboardingFacade(tmp_path / "genesis" / "alice" / STATE_FILENAME, config_path)


def _section(config_path: Path) -> dict:
    raw = yaml.safe_load(config_path.read_text()) or {}
    return raw.get("onboarding") or {}


# ---------------------------------------------------------------------------
# Step order
# ---------------------------------------------------------------------------


def test_step_order_is_the_agreed_order() -> None:
    assert STEP_ORDER == (
        OnboardingStep.PURPOSE,
        OnboardingStep.PROFILE,
        OnboardingStep.PROJECTS,
        OnboardingStep.TASKS,
        OnboardingStep.JOURNALS,
        OnboardingStep.CONTACTS,
    )


def test_purpose_is_the_first_step() -> None:
    assert STEP_ORDER[0] is OnboardingStep.PURPOSE


def test_step_order_has_six_steps() -> None:
    assert len(STEP_ORDER) == 6


def test_life_story_is_not_a_step() -> None:
    """The life story step was dropped at the PR gate: too much to
    ask of a new user."""
    assert "life_story" not in [step.value for step in STEP_ORDER]


# ---------------------------------------------------------------------------
# Reading: the legacy state file
# ---------------------------------------------------------------------------


def test_missing_file_reads_as_terminal(tmp_path: Path) -> None:
    path = tmp_path / "nope.json"
    state = read_state(path)
    assert state.status is OnboardingStatus.SKIPPED
    assert state.is_terminal is True
    assert state.never_run is True


def test_missing_file_is_not_pending(tmp_path: Path, config_path: Path) -> None:
    facade = OnboardingFacade(tmp_path / "nope.json", config_path)
    assert facade.is_pending() is False


def test_corrupt_file_reads_as_terminal(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    path = tmp_path / "broken.json"
    path.write_text("{not json at all")
    with caplog.at_level(logging.WARNING):
        state = read_state(path)
    assert state.status is OnboardingStatus.SKIPPED
    assert state.is_terminal is True
    assert any("onboarding state" in record.getMessage() for record in caplog.records)


def test_corrupt_file_does_not_lock_the_user_out(tmp_path: Path, config_path: Path) -> None:
    path = tmp_path / "broken.json"
    path.write_text("nonsense")
    facade = OnboardingFacade(path, config_path)
    assert facade.is_pending() is False


# ---------------------------------------------------------------------------
# Round trip of the legacy file
# ---------------------------------------------------------------------------


def test_write_then_read_round_trips(tmp_path: Path) -> None:
    path = tmp_path / "state.json"
    state = OnboardingState(
        status=OnboardingStatus.IN_PROGRESS,
        current_step=OnboardingStep.PROJECTS.value,
        attempts=2,
    )
    write_state(path, state)
    reloaded = read_state(path)
    assert reloaded.status is OnboardingStatus.IN_PROGRESS
    assert reloaded.current_step == OnboardingStep.PROJECTS.value
    assert reloaded.attempts == 2


def test_written_file_is_private(tmp_path: Path) -> None:
    path = tmp_path / "state.json"
    write_state(path, OnboardingState())
    assert oct(os.stat(path).st_mode)[-3:] == "600"


# ---------------------------------------------------------------------------
# Facade: initialise
# ---------------------------------------------------------------------------


def test_initialise_writes_not_started(facade: OnboardingFacade) -> None:
    state = facade.initialise()
    assert state.completed is False
    assert facade.state().status is OnboardingStatus.NOT_STARTED


def test_initialise_writes_the_configuration_section(facade: OnboardingFacade, config_path: Path) -> None:
    facade.initialise()
    section = _section(config_path)
    assert section["completed"] is False
    assert section["skipped"] is False


def test_initialise_makes_the_account_pending(facade: OnboardingFacade) -> None:
    facade.initialise()
    assert facade.is_pending() is True


def test_initialise_does_not_overwrite_an_existing_decision(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    facade.set_step(OnboardingStep.TASKS)
    facade.initialise()
    state = facade.state()
    assert state.status is OnboardingStatus.IN_PROGRESS
    assert state.current_step == OnboardingStep.TASKS.value


# ---------------------------------------------------------------------------
# Facade: start, step
# ---------------------------------------------------------------------------


def test_start_from_not_started_opens_the_wizard(facade: OnboardingFacade) -> None:
    facade.initialise()
    state = facade.start()
    assert state.completed is False
    assert facade.state().status is OnboardingStatus.IN_PROGRESS
    assert facade.state().current_step == OnboardingStep.PURPOSE.value
    assert facade.state().attempts == 1
    assert facade.state().started_at is not None


def test_start_twice_counts_one_attempt(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    facade.start()
    assert facade.state().attempts == 1


def test_set_step_round_trips(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    facade.set_step(OnboardingStep.CONTACTS)
    assert facade.state().current_step == OnboardingStep.CONTACTS.value


# ---------------------------------------------------------------------------
# Facade: terminal states
# ---------------------------------------------------------------------------


def test_complete_is_terminal(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    decision = facade.complete()
    assert decision.completed is True
    assert facade.state().status is OnboardingStatus.COMPLETED
    assert facade.state().completed_at is not None
    assert facade.state().current_step is None
    assert facade.is_pending() is False


def test_skip_is_terminal(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    decision = facade.skip()
    assert decision.skipped is True
    assert facade.state().status is OnboardingStatus.SKIPPED
    assert facade.state().skipped_at is not None
    assert facade.state().current_step is None
    assert facade.is_pending() is False


def test_skipped_is_not_never_run(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.skip()
    assert facade.state().never_run is False


# ---------------------------------------------------------------------------
# Facade: restart
# ---------------------------------------------------------------------------


def test_restart_returns_to_the_first_step(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    facade.set_step(OnboardingStep.JOURNALS)
    facade.complete()
    facade.restart()
    state = facade.state()
    assert state.status is OnboardingStatus.IN_PROGRESS
    assert state.current_step == OnboardingStep.PURPOSE.value
    assert facade.is_pending() is True


def test_restart_bumps_the_attempt_counter(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    before = facade.state().attempts
    facade.restart()
    assert facade.state().attempts == before + 1


def test_restart_clears_the_timestamps(facade: OnboardingFacade) -> None:
    facade.initialise()
    facade.start()
    facade.complete()
    facade.restart()
    state = facade.state()
    assert state.completed_at is None
    assert state.skipped_at is None
    assert state.started_at is not None


def test_restart_from_a_missing_file_opens_the_wizard(tmp_path: Path, config_path: Path) -> None:
    """An account that predates the wizard can still be given it."""
    facade = OnboardingFacade(tmp_path / "legacy" / STATE_FILENAME, config_path)
    assert facade.is_pending() is False
    facade.restart()
    assert facade.state().status is OnboardingStatus.IN_PROGRESS
    assert facade.is_pending() is True


# ---------------------------------------------------------------------------
# The legacy file seeds the configuration once
# ---------------------------------------------------------------------------


def test_a_pending_legacy_file_seeds_the_configuration(tmp_path: Path, config_path: Path) -> None:
    state_path = tmp_path / "legacy" / STATE_FILENAME
    write_state(
        state_path,
        OnboardingState(
            status=OnboardingStatus.IN_PROGRESS,
            current_step=OnboardingStep.PROJECTS.value,
            started_at=OnboardingState().started_at,
        ),
    )
    facade = OnboardingFacade(state_path, config_path)
    assert facade.is_pending() is True
    assert _section(config_path)["completed"] is False


def test_the_legacy_file_is_ignored_after_the_seed(tmp_path: Path, config_path: Path) -> None:
    state_path = tmp_path / "legacy" / STATE_FILENAME
    write_state(state_path, OnboardingState(status=OnboardingStatus.IN_PROGRESS))
    facade = OnboardingFacade(state_path, config_path)
    facade.decision()
    # The account completes the wizard; the legacy file still says
    # "in progress" and must not resurrect it.
    facade.complete()
    assert facade.is_pending() is False
    assert facade.state().status is OnboardingStatus.COMPLETED


def test_an_account_without_a_section_predates_the_wizard(tmp_path: Path, config_path: Path) -> None:
    facade = OnboardingFacade(tmp_path / "legacy" / STATE_FILENAME, config_path)
    decision = facade.decision()
    assert decision.predates_wizard is True
    assert facade.is_pending() is False
    # Nothing was written: the account keeps its file untouched.
    assert _section(config_path) == {}


# ---------------------------------------------------------------------------
# Isolation and failure handling
# ---------------------------------------------------------------------------


def test_two_accounts_do_not_share_the_decision(tmp_path: Path) -> None:
    alice_config = tmp_path / "alice" / "configs.yaml"
    bob_config = tmp_path / "bob" / "configs.yaml"
    for path in (alice_config, bob_config):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("")

    alice = OnboardingFacade(tmp_path / "alice" / STATE_FILENAME, alice_config)
    bob = OnboardingFacade(tmp_path / "bob" / STATE_FILENAME, bob_config)
    alice.initialise()
    alice.complete()
    assert alice.is_pending() is False
    assert bob.state().never_run is True
    assert bob.is_pending() is False


def test_failed_write_leaves_no_temp_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "state.json"

    def _boom(*args: object, **kwargs: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", _boom)
    with pytest.raises(OSError):
        write_state(path, OnboardingState())
    monkeypatch.undo()

    leftovers = [p.name for p in tmp_path.iterdir() if p.name.startswith(".onboarding.")]
    assert leftovers == []
    assert not path.exists()
