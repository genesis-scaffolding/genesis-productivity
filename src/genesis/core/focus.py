"""The focus session's end: one rule for every surface (ADR-014).

A session that is stopped records the moment it stopped, or its
target when the target came first. The rule lived in the API route,
where it was wrong: a countdown stopped after three minutes recorded
its planned twenty-five. The rule belongs to the domain, so the API
route, the focus scheduler and the Streamlit page cannot drift.
"""

from __future__ import annotations

from datetime import datetime

from ..tz import to_utc


def session_end(start: datetime, due: datetime | None, stop_at: datetime | None) -> datetime | None:
    """The end a stopped focus session records.

    ``due`` is the session's target (the countdown's planned end,
    ``None`` for a count-up) and ``stop_at`` is the moment the
    session stopped. ADR-014's rule:

    - a countdown stopped before its target records the stop moment;
    - a countdown stopped at or after its target records the target;
    - a count-up records the stop moment;
    - the end is never before the start, so a client-supplied stop
      time before the start cannot produce a negative duration.

    A session with no known stop moment keeps its target.
    """
    target = to_utc(due) if due is not None else None
    if stop_at is None:
        return target
    stop = to_utc(stop_at)
    if target is None:
        return stop
    return max(min(stop, target), to_utc(start))
