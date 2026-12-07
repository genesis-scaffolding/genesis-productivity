"""Unit tests for ``genesis.core.focus``.

The rule ADR-014 gives for a stopped session's end, in one place:
the stop moment, or the countdown's target when the target came
first.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from genesis.core.focus import session_end

START = datetime(2026, 12, 8, 9, 0, tzinfo=UTC)
DUE = START + timedelta(minutes=25)


def test_a_countdown_stopped_early_records_the_stop_moment() -> None:
    """The bug: a 25 minute countdown stopped after 3 minutes
    recorded 25 minutes."""
    stop = START + timedelta(minutes=3)

    assert session_end(START, DUE, stop) == stop


def test_a_countdown_stopped_at_its_target_records_the_target() -> None:
    assert session_end(START, DUE, DUE) == DUE


def test_a_countdown_stopped_after_its_target_records_the_target() -> None:
    stop = DUE + timedelta(minutes=5)

    assert session_end(START, DUE, stop) == DUE


def test_a_count_up_records_the_stop_moment() -> None:
    """A count-up has no target, so the stop moment is the end."""
    stop = START + timedelta(minutes=42)

    assert session_end(START, None, stop) == stop


def test_the_end_is_never_before_the_start() -> None:
    """A client-supplied stop time before the start cannot produce a
    negative duration."""
    stop = START - timedelta(minutes=5)

    assert session_end(START, DUE, stop) == START


def test_a_session_without_a_stop_moment_keeps_its_target() -> None:
    assert session_end(START, DUE, None) == DUE
    assert session_end(START, None, None) is None
