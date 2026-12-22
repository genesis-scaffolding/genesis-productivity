"""The collection query convention (ADR-038, convention Q).

Every collection endpoint answers with the envelope
``{items, total, offset, limit}``, honours ``limit`` (default 50,
max 500) and ``offset``, accepts one repeatable ``sort`` parameter of
``field[:direction]`` entries, and accepts ``q`` as the free-text
filter.

The legacy parameter names the agent extension already uses
(``search_query``, ``sort_by`` plus ``order``) keep working as
documented aliases: ``q`` wins when both are sent, and the legacy
pair expands to one ``field:order`` entry per ``sort_by`` value.

The module holds the parameter model, the sort parser, the legacy
alias translation and the page slice. Every collection endpoint
builds its parameters through it.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated, Any

from fastapi import HTTPException, Query

from ..core.sorting import SORT_NONE_DEFAULTS
from .tags import tags_sort_key

# The page size every collection endpoint uses when the client sends
# no ``limit``, and the largest page a client may ask for.
DEFAULT_LIMIT = 50
MAX_LIMIT = 500

# The directions a sort entry may name.
SORT_DIRECTIONS: tuple[str, ...] = ("asc", "desc")

# The fields each collection endpoint may be sorted by. A field that
# is not listed is a 422: a typo in a sort field is silent otherwise.
TASK_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "title",
        "description",
        "status",
        "assigned_date",
        "hard_deadline",
        "scheduled_start",
        "duration_minutes",
        "priority",
        "project_id",
        "completed_at",
        "created",
        "modified",
        "tags",
    }
)
PROJECT_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "name",
        "description",
        "status",
        "start_date",
        "deadline",
        "created",
        "modified",
    }
)
JOURNAL_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "type",
        "date",
        "reference_date",
        "title",
        "project_id",
        "task_id",
        "created",
        "modified",
    }
)
CONTACT_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "name",
        "given_name",
        "family_name",
        "organization",
        "title",
        "nickname",
        "note",
        "created",
        "modified",
    }
)
EVENT_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "summary",
        "start",
        "end",
        "location",
        "description",
        "status",
        "task_id",
        "created",
        "modified",
    }
)
TIME_LOG_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "label",
        "start",
        "due",
        "completed_at",
        "status",
        "mode",
        "task_id",
        "category",
        "created",
        "modified",
    }
)
SERIES_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "title",
        "project_id",
        "frequency",
        "interval",
        "anchor",
        "start_date",
        "end_date",
        "materialized_future_count",
        "active",
        "status",
        "next_occurrence_date",
        "created",
        "modified",
    }
)
ACTIVITY_EVENT_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "uid",
        "kind",
        "text",
        "occurred_at",
        "created",
    }
)
TAG_SORT_FIELDS: frozenset[str] = frozenset(
    {
        "tag",
        "count",
    }
)

# The key functions of the fields whose value is derived (ADR-051).
#
# A field whose value is read from the row itself is sorted by
# ``getattr``. A field whose value is derived (the tags, whose key is
# the alphabetical tuple of their casefolded text) is sorted by the
# function named here. The table is the one place that knows which
# fields are derived, so the partition that puts the rows without a
# value last and the sort itself read the value the same way.
SORT_KEY_FUNCTIONS: dict[str, Callable[[Any], Any]] = {
    "tags": tags_sort_key,
}

# The legacy names of a field, mapped to the canonical one. The
# extension's CLI names a task's length ``duration_minutes`` and the
# entity calls it ``scheduled_duration``; both spellings sort.
SORT_FIELD_ALIASES: dict[str, str] = {
    "scheduled_duration": "duration_minutes",
}


class SortDirection(StrEnum):
    """The direction of one sort level."""

    ASC = "asc"
    DESC = "desc"


@dataclass(frozen=True)
class SortLevel:
    """One sort level: the field, its direction and how a missing
    value sorts.

    ``missing_sorts_last`` declares that the rows without a value go
    last, in every direction. A field with a real default (the
    priority's 5) keeps its missing value as that default.
    """

    field: str
    direction: SortDirection = SortDirection.ASC
    missing_sorts_last: bool = False


@dataclass(frozen=True)
class CollectionParams:
    """The raw query parameters of a collection request.

    Both the canonical names and the legacy aliases are here; the
    resolution happens in :func:`resolve_collection`.
    """

    q: str | None = None
    search_query: str | None = None
    sort: tuple[str, ...] | None = None
    sort_by: tuple[str, ...] | None = None
    order: str | None = None
    offset: int = 0
    limit: int = DEFAULT_LIMIT


@dataclass(frozen=True)
class CollectionQuery:
    """The resolved collection query of one request."""

    q: str | None
    sort: tuple[SortLevel, ...]
    offset: int
    limit: int


def collection_params(
    q: Annotated[str | None, Query(description="Free-text filter.")] = None,
    search_query: Annotated[str | None, Query(description="Deprecated alias for `q`.")] = None,
    sort: Annotated[
        list[str] | None,
        Query(description="Sort levels, `field[:asc|desc]`, repeatable. The first level is the primary sort."),
    ] = None,
    sort_by: Annotated[list[str] | None, Query(description="Deprecated alias for `sort`.")] = None,
    order: Annotated[str | None, Query(description="Deprecated: the direction of the `sort_by` levels.")] = None,
    offset: Annotated[int, Query(ge=0, description="Index of the first row of the page.")] = 0,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT, description="Page size.")] = DEFAULT_LIMIT,
) -> CollectionParams:
    """The collection parameters every collection endpoint declares.

    The dependency is shared so that the parameter names, the
    defaults and the limits are the same on every endpoint.
    """
    return CollectionParams(
        q=q,
        search_query=search_query,
        sort=tuple(sort) if sort else None,
        sort_by=tuple(sort_by) if sort_by else None,
        order=order,
        offset=offset,
        limit=limit,
    )


def legacy_sort_entries(sort_by: Sequence[str] | None, order: str) -> tuple[str, ...]:
    """Expand the legacy ``sort_by`` + ``order`` pair into sort entries.

    The legacy pair names one direction for every field, so it
    expands to one ``field:direction`` entry per ``sort_by`` value.
    """
    if not sort_by:
        return ()
    direction = (order or "asc").strip().lower()
    if direction not in SORT_DIRECTIONS:
        raise HTTPException(status_code=422, detail=f"unknown sort order: {order}")
    return tuple(f"{field}:{direction}" for field in sort_by)


def parse_sort(entries: Sequence[str], allowed_fields: frozenset[str]) -> tuple[SortLevel, ...]:
    """Parse the ``field[:direction]`` entries of the ``sort`` parameter.

    A bare field name means ascending. An unknown field or an
    unknown direction is a 422.
    """
    levels: list[SortLevel] = []
    for entry in entries:
        raw_field, _, raw_direction = entry.partition(":")
        field = raw_field.strip()
        direction = raw_direction.strip().lower() or SortDirection.ASC.value
        if direction not in SORT_DIRECTIONS:
            raise HTTPException(
                status_code=422,
                detail=f"unknown sort direction: {raw_direction}",
            )
        field = SORT_FIELD_ALIASES.get(field, field)
        if field not in allowed_fields:
            raise HTTPException(
                status_code=422,
                detail=f"unknown sort field: {raw_field}",
            )
        levels.append(
            SortLevel(
                field=field,
                direction=SortDirection(direction),
                missing_sorts_last=field not in SORT_NONE_DEFAULTS,
            )
        )
    return tuple(levels)


def resolve_collection(
    params: CollectionParams,
    *,
    allowed_sort_fields: frozenset[str],
    default_order: str = "asc",
) -> CollectionQuery:
    """Resolve the raw parameters into the query of one request.

    The canonical names win over the legacy aliases: ``q`` over
    ``search_query`` and ``sort`` over the ``sort_by`` + ``order``
    pair.
    """
    entries = params.sort if params.sort else legacy_sort_entries(params.sort_by, params.order or default_order)
    return CollectionQuery(
        q=params.q if params.q is not None else params.search_query,
        sort=parse_sort(entries, allowed_sort_fields),
        offset=params.offset,
        limit=params.limit,
    )


def sort_items[T](items: list[T], levels: Sequence[SortLevel]) -> list[T]:
    """Sort the items by the levels, in order.

    The levels are the sort levels of one request: the first is the
    primary sort, the second breaks its ties. A missing value sorts
    last in every direction; a field with a real default (the
    priority's 5) sorts its missing value as that default.
    """
    ordered = list(items)
    for level in reversed(levels):
        if level.missing_sorts_last or level.field not in SORT_NONE_DEFAULTS:
            ordered = _sort_with_the_missing_last(ordered, level)
        else:
            ordered.sort(
                key=lambda item, field=level.field: _sort_key(_sort_value(item, field), field),
                reverse=level.direction is SortDirection.DESC,
            )
    return ordered


def _sort_value(item: Any, field: str) -> Any:
    """The value of one field of one row.

    A field with a key function is read through it: the value is
    derived, not read (the tags of a row are read as their
    alphabetical tuple). A field without one is read off the row.
    """
    key_function = SORT_KEY_FUNCTIONS.get(field)
    if key_function is not None:
        return key_function(getattr(item, field, None))
    return getattr(item, field, None)


def _sort_with_the_missing_last[T](items: list[T], level: SortLevel) -> list[T]:
    """Sort the rows of one level, the rows without a value last.

    The rows that have a value are sorted by it in the level's
    direction; the rows that have none are appended last, in the
    order the less significant levels gave them.

    The key is computed once per row: the rows are decorated with
    their key, sorted, and undecorated, so a derived key is not
    computed again for every comparison.
    """
    with_value: list[tuple[Any, T]] = []
    without_value: list[T] = []
    for item in items:
        value = _sort_value(item, level.field)
        if value is None:
            without_value.append(item)
        else:
            with_value.append((value, item))
    with_value.sort(
        key=lambda pair: pair[0],
        reverse=level.direction is SortDirection.DESC,
    )
    return [item for _value, item in with_value] + without_value


def _sort_key(value: Any, field: str) -> Any:
    """The sort key of one value.

    A missing value sorts as the field's real default (the shared
    one, so the API and the Streamlit table agree). A field without
    a real default never reaches this function: the caller
    partitions those rows out.
    """
    if value is None:
        return SORT_NONE_DEFAULTS.get(field)
    return value


def paginate[T](items: list[T], offset: int, limit: int) -> tuple[list[T], int, int, int]:
    """Cut the page out of the rows and return ``(page, total, offset, limit)``.

    ``total`` is the number of rows that match the filters, before
    the page is cut.
    """
    total = len(items)
    page = items[offset : offset + limit]
    return page, total, offset, limit
