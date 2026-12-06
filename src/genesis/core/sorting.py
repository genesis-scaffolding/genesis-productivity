"""The shared sort of the task table.

One definition, two consumers: the Streamlit task table sorts its
rows with it and the API's task list uses it as its default sort
(ADR-038). The API expresses the same levels through its mixed
direction ``sort`` parameter, so the two surfaces cannot drift.

The levels, in display order:

1. ``hard_deadline`` ascending, a missing deadline sorts last;
2. ``priority`` descending, a missing priority sorts as 5 (the genesis
   convention is the opposite of RFC 5545, where 1 is the highest
   value; see ``Task.priority``'s docstring);
3. ``created`` ascending, a missing creation date sorts last.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

type SortKey = tuple[str, Any] | tuple[str, Any, bool]

_DATETIME_MAX_UTC = datetime.max.replace(tzinfo=UTC)


@dataclass(frozen=True)
class SortLevel:
    """One sort level: the field, its direction and the value a
    missing field sorts as."""

    field: str
    descending: bool = False
    none_default: Any = None


# The default sort of the task tables (project detail, global tasks,
# dashboard) and of the API's task list.
TASK_TABLE_DEFAULT_SORT: tuple[SortLevel, ...] = (
    SortLevel("hard_deadline", none_default=_DATETIME_MAX_UTC),
    SortLevel("priority", descending=True, none_default=5),
    SortLevel("created", none_default=_DATETIME_MAX_UTC),
)

# The Streamlit shape of the same levels: ``(field, none_default)`` or
# ``(field, none_default, True)`` for a descending level.
TASK_TABLE_DEFAULT_SORT_KEYS: list[SortKey] = [
    (level.field, level.none_default, True) if level.descending else (level.field, level.none_default)
    for level in TASK_TABLE_DEFAULT_SORT
]

# The API shape of the same levels: ``field[:direction]`` entries.
TASK_TABLE_DEFAULT_SORT_PARAM: tuple[str, ...] = tuple(
    f"{level.field}:{'desc' if level.descending else 'asc'}" for level in TASK_TABLE_DEFAULT_SORT
)

# The value a missing field sorts as, per field name. The API's sort
# and the Streamlit table share it, so a task without a priority is
# in the same place in both.
SORT_NONE_DEFAULTS: dict[str, Any] = {
    level.field: level.none_default for level in TASK_TABLE_DEFAULT_SORT if level.none_default is not None
}
