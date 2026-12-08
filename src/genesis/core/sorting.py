"""The shared sort of the task table.

One definition, two consumers: the Streamlit task table sorts its
rows with it and the API's task list uses it as its default sort
(ADR-038). The API expresses the same levels through its mixed
direction ``sort`` parameter, so the two surfaces cannot drift.

The levels, in display order:

1. ``assigned_date`` ascending, a missing assigned date sorts last;
2. ``priority`` descending, a missing priority sorts as 5 (the genesis
   convention is the opposite of RFC 5545, where 1 is the highest
   value; see ``Task.priority``'s docstring);
3. ``created`` ascending, a missing creation date sorts last.

The assigned date is the primary sort because it is the date the
human works by: it is when a task belongs in his week. The two levels
below it break the ties, so the order is the same on every page.

A level declares what a missing value sorts as. A level with a real
default (the priority's 5) sorts its missing value as that value, in
both directions. Every other level declares ``missing_sorts_last``:
its rows without a value go last, in every direction.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

type SortKey = tuple[str, Any] | tuple[str, Any, bool]

_DATETIME_MAX_UTC = datetime.max.replace(tzinfo=UTC)
_DATE_MAX = date.max


@dataclass(frozen=True)
class SortLevel:
    """One sort level: the field, its direction and how a missing
    value sorts.

    ``none_default`` is the value a missing field sorts as. It is
    ``None`` for a level that declares ``missing_sorts_last``: those
    rows go last instead of being compared against a value.

    The Streamlit table has no "sorts last" flag: it sorts a missing
    value as a value, so ``TASK_TABLE_DEFAULT_SORT_KEYS`` maps the
    "sorts last" levels to ``sorts_last_value``, the largest value of
    the field's own type, which puts them last in an ascending level.
    The value has to be of the field's type: the assigned date is a
    ``date`` and a datetime would not compare with it.
    """

    field: str
    descending: bool = False
    none_default: Any = None
    missing_sorts_last: bool = False
    sorts_last_value: Any = None


# The default sort of the task tables (project detail, global tasks,
# dashboard) and of the API's task list.
TASK_TABLE_DEFAULT_SORT: tuple[SortLevel, ...] = (
    SortLevel("assigned_date", missing_sorts_last=True, sorts_last_value=_DATE_MAX),
    SortLevel("priority", descending=True, none_default=5),
    SortLevel("created", missing_sorts_last=True, sorts_last_value=_DATETIME_MAX_UTC),
)


def _streamlit_none_default(level: SortLevel) -> Any:
    """The value the Streamlit table sorts a missing value as.

    A level that declares "the missing value sorts last" is mapped to
    the largest value of its field's type, which is the value that
    puts it last in an ascending level, which is the shape that
    surface understands.
    """
    return level.sorts_last_value if level.missing_sorts_last else level.none_default


# The Streamlit shape of the same levels: ``(field, none_default)`` or
# ``(field, none_default, True)`` for a descending level.
TASK_TABLE_DEFAULT_SORT_KEYS: list[SortKey] = [
    (level.field, _streamlit_none_default(level), True)
    if level.descending
    else (level.field, _streamlit_none_default(level))
    for level in TASK_TABLE_DEFAULT_SORT
]

# The API shape of the same levels: ``field[:direction]`` entries.
TASK_TABLE_DEFAULT_SORT_PARAM: tuple[str, ...] = tuple(
    f"{level.field}:{'desc' if level.descending else 'asc'}" for level in TASK_TABLE_DEFAULT_SORT
)

# The value a missing field sorts as, per field name: the real
# defaults only. The API's sort and the Streamlit table share it, so
# a task without a priority is in the same place in both. A level
# that declares "the missing value sorts last" has no real default:
# the API's sorter puts those rows last in every direction.
SORT_NONE_DEFAULTS: dict[str, Any] = {
    level.field: level.none_default for level in TASK_TABLE_DEFAULT_SORT if level.none_default is not None
}
