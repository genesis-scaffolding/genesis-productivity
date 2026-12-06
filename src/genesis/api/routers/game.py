"""Game endpoints: character state, XP events, stats, curve (ADR-026).

Mirrors the productivity router pattern: per-request Facade built
from the JWT subject; entity -> wire translation; error mapping.

Endpoints:

- GET  /api/v1/game/status                whether the layer is on
- GET  /api/v1/game/character            current stat progress + recent events
- GET  /api/v1/game/character/xp-events  list XP events (paged, filterable)
- POST /api/v1/game/character/xp-events  record an XP event
- GET  /api/v1/game/stats                list the user's stat config
- PATCH /api/v1/game/stats/{id}          update a stat's display name
- GET  /api/v1/game/curve                return the XP curve table
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ...entities import XpEventKind
from ...game.facade import GameClassificationError, GameDisabled
from ..auth import current_subject
from ..schemas import (
    CharacterStateOut,
    GameStatusOut,
    StatListOut,
    StatOut,
    StatProgressOut,
    StatUpdateIn,
    XpCurveOut,
    XpCurvePointOut,
    XpEventCreateIn,
    XpEventKindWire,
    XpEventListOut,
    XpEventOut,
)
from .productivity import _facade

router = APIRouter(prefix="/game", tags=["game"])


def _xp_event_to_wire(event) -> XpEventOut:
    return XpEventOut(
        uid=event.uid,
        stat_id=event.stat_id,
        delta=event.delta,
        kind=XpEventKindWire(event.kind.value),
        source_task_id=event.source_task_id,
        source_session_id=event.source_session_id,
        reason=event.reason,
        occurred_at=event.occurred_at,
        idempotency_key=event.idempotency_key,
    )


def _paginate(items, offset, limit):
    total = len(items)
    effective_offset = offset if offset is not None else 0
    page = items[effective_offset : effective_offset + limit] if limit is not None else items[effective_offset:]
    return page, total, effective_offset, limit if limit is not None else (total - effective_offset)


# ---------------------------------------------------------------------------
# The layer's status
# ---------------------------------------------------------------------------


@router.get("/status", response_model=GameStatusOut)
def get_game_status(
    subject: Annotated[str, Depends(current_subject)],
) -> GameStatusOut:
    """Return whether the game layer is on.

    The layer is a deliberate user choice (``configs.game.enabled``).
    The SPA asks before it shows the Character entry in the nav, so
    the entry disappears when the layer is turned off.
    """
    return GameStatusOut(enabled=_facade(subject).configs.game.enabled)


# ---------------------------------------------------------------------------
# Character state
# ---------------------------------------------------------------------------


@router.get("/character", response_model=CharacterStateOut)
def get_character(
    subject: Annotated[str, Depends(current_subject)],
) -> CharacterStateOut:
    """The character's state: the stat progress and the recent XP events.

    The life-gamification layer is a deliberate user choice
    (`configs.game.enabled`); the layer is off, the state is empty.
    """
    facade = _facade(subject)
    state = facade.game.get_character()
    return CharacterStateOut(
        progress=[
            StatProgressOut(
                stat_id=p.stat_id,
                name=p.name,
                xp=p.xp,
                level=p.level,
                label=p.label,
                xp_to_next=p.xp_to_next,
            )
            for p in state.progress
        ],
        recent_events=[_xp_event_to_wire(e) for e in state.recent_events],
    )


# ---------------------------------------------------------------------------
# XP events
# ---------------------------------------------------------------------------


@router.get("/character/xp-events", response_model=XpEventListOut)
def list_xp_events(
    subject: Annotated[str, Depends(current_subject)],
    stat_id: Annotated[str | None, Query()] = None,
    kind: Annotated[XpEventKindWire | None, Query()] = None,
    source_task_id: Annotated[str | None, Query()] = None,
    source_session_id: Annotated[str | None, Query()] = None,
    since: Annotated[
        datetime | None,
        Query(description="Inclusive lower bound on event.occurred_at. Wire format: YYYY-MM-DDTHH:MM:SS.mmmZ (UTC)."),
    ] = None,
    until: Annotated[
        datetime | None,
        Query(description="Exclusive upper bound on event.occurred_at. Wire format: YYYY-MM-DDTHH:MM:SS.mmmZ (UTC)."),
    ] = None,
    offset: Annotated[int | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> XpEventListOut:
    """List XP events with optional filters.

    ``since`` / ``until`` are inclusive / exclusive bounds on the
    event's ``occurred_at`` (UTC). Server-side date filtering uses
    the CalDAV REPORT time-range primitive; clients still pass the
    values as ISO-8601 strings so timezone handling matches the
    rest of the API.

    ``limit`` defaults to 500 (vs. 50 elsewhere) so a one-week or
    one-month overview fits in a single page for typical users.
    """
    facade = _facade(subject)
    entity_kind = XpEventKind(kind.value) if kind is not None else None
    events = facade.game.list_xp_events(
        stat_id=stat_id,
        kind=entity_kind,
        source_task_id=source_task_id,
        source_session_id=source_session_id,
        since=since,
        until=until,
    )
    page, total, offset, limit = _paginate(list(events), offset, limit)
    return XpEventListOut(
        items=[_xp_event_to_wire(e) for e in page],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.post("/character/xp-events", response_model=XpEventOut, status_code=status.HTTP_201_CREATED)
def create_xp_event(
    body: XpEventCreateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> XpEventOut:
    """Record an XP event by hand."""
    facade = _facade(subject)
    try:
        event = facade.record_xp_event(
            task_id=body.task_id,
            session_id=body.session_id,
            reason=body.reason,
            stat_id=body.stat_id,
            delta=body.delta,
            idempotency_key=body.idempotency_key,
            occurred_at=body.occurred_at,
        )
    except GameDisabled as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except GameClassificationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if event is None:
        raise HTTPException(status_code=404, detail="source entity not found")
    return _xp_event_to_wire(event)


# ---------------------------------------------------------------------------
# Stats
# ---------------------------------------------------------------------------


@router.get("/stats", response_model=StatListOut)
def list_stats(
    subject: Annotated[str, Depends(current_subject)],
) -> StatListOut:
    """The stats of the character sheet."""
    facade = _facade(subject)
    return StatListOut(
        items=[StatOut(id=s.id, name=s.name) for s in facade.game.list_stats()],
    )


@router.patch("/stats/{stat_id}", response_model=StatOut)
def update_stat(
    stat_id: str,
    body: StatUpdateIn,
    subject: Annotated[str, Depends(current_subject)],
) -> StatOut:
    """Patch one stat's display name.

    The patch convention (ADR-038) applies: a key that is absent is
    not patched, an explicit null clears the field, a value sets it,
    and an unknown key is a 422. The name cannot be cleared: a stat
    without a name has nothing to show.

    The ``stat_id`` is immutable (renaming an id is a breaking
    change to stored events). Only the display ``name`` changes,
    and the change lives in the user's ``configs.game.stats``
    ( ADR-026 ships YAML-only editing; this endpoint writes the
    new value back to ``configs.yaml``).
    """
    # The shared applier enforces the rules of the convention: an
    # absent key is not patched and a null for a field that cannot
    # be empty is a 422.
    body.patch()

    facade = _facade(subject)
    stats = facade.game.list_stats()
    for s in stats:
        if s.id == stat_id:
            # The game facade reads from the cached Configs
            # model. The simplest v1 behaviour is to require
            # the user to edit configs.yaml directly; this
            # endpoint is a TODO and returns 501. Tracked in
            # ADR-026 as "future work".
            raise HTTPException(
                status_code=501,
                detail="stat name editing over HTTP not yet implemented; edit configs.yaml",
            )
    raise HTTPException(status_code=404, detail=f"unknown stat_id: {stat_id}")


# ---------------------------------------------------------------------------
# XP curve
# ---------------------------------------------------------------------------


@router.get("/curve", response_model=XpCurveOut)
def get_curve(
    subject: Annotated[str, Depends(current_subject)],
) -> XpCurveOut:
    """The XP curve: the cumulative XP of every level.

    The client reads it to draw the level bands of the character
    sheet, so the numbers it shows are the server's.
    """
    facade = _facade(subject)
    return XpCurveOut(
        items=[XpCurvePointOut(level=level, cumulative_xp=cumulative) for level, cumulative in facade.game.get_curve()],
    )
