"""Unit tests for the API's sort.

The rule: a missing value sorts last, in every direction. A field
with a real default (the priority's 5) keeps its missing value as
that default.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime

from genesis.api.query import TASK_SORT_FIELDS, parse_sort, sort_items
from genesis.core.sorting import SORT_NONE_DEFAULTS, TASK_TABLE_DEFAULT_SORT


@dataclass
class _Row:
    """A row with the fields the sort levels name."""

    title: str
    assigned_date: date | None = None
    hard_deadline: datetime | None = None
    priority: int | None = None


def _levels(*entries: str):
    """The sort levels of a request, as the API parses them."""
    return parse_sort(list(entries), TASK_SORT_FIELDS)


def test_a_descending_level_without_a_default_puts_the_missing_values_last() -> None:
    """The bug: a descending level reversed the group flag, so the
    rows without a value came first."""
    rows = [
        _Row("no date"),
        _Row("old", assigned_date=date(2026, 1, 1)),
        _Row("new", assigned_date=date(2026, 12, 1)),
    ]

    ordered = sort_items(rows, _levels("assigned_date:desc"))

    assert [row.title for row in ordered] == ["new", "old", "no date"]


def test_a_descending_level_on_hard_deadline_puts_the_missing_deadlines_last() -> None:
    """The deadline's missing value used to sort as the maximum
    datetime, which a descending level put first."""
    rows = [
        _Row("no deadline"),
        _Row("soon", hard_deadline=datetime(2026, 12, 2, 9, 0, tzinfo=UTC)),
        _Row("later", hard_deadline=datetime(2026, 12, 9, 9, 0, tzinfo=UTC)),
    ]

    ordered = sort_items(rows, _levels("hard_deadline:desc"))

    assert [row.title for row in ordered] == ["later", "soon", "no deadline"]


def test_a_descending_priority_level_sorts_a_missing_priority_as_five() -> None:
    """The priority has a real default (5), so its missing value
    sorts as 5, in both directions."""
    rows = [
        _Row("none", priority=None),
        _Row("one", priority=1),
        _Row("nine", priority=9),
    ]

    ordered = sort_items(rows, _levels("priority:desc"))

    assert [row.title for row in ordered] == ["nine", "none", "one"]


def test_the_ascending_order_is_unchanged() -> None:
    rows = [
        _Row("no date"),
        _Row("old", assigned_date=date(2026, 1, 1)),
        _Row("new", assigned_date=date(2026, 12, 1)),
    ]

    ordered = sort_items(rows, _levels("assigned_date:asc"))

    assert [row.title for row in ordered] == ["old", "new", "no date"]


def test_the_missing_rows_keep_the_order_the_less_significant_level_gave_them() -> None:
    """The rows without a value are sorted by whatever other key."""
    rows = [
        _Row("zebra"),
        _Row("apple"),
        _Row("dated", assigned_date=date(2026, 12, 1)),
    ]

    ordered = sort_items(rows, _levels("assigned_date:desc", "title:asc"))

    assert [row.title for row in ordered] == ["dated", "apple", "zebra"]


def test_the_shared_default_sort_declares_the_levels_that_sort_the_missing_last() -> None:
    """The declaration, not a sentinel value, says what a missing
    value sorts as."""
    assert {level.field for level in TASK_TABLE_DEFAULT_SORT if level.missing_sorts_last} == {
        "hard_deadline",
        "created",
    }
    assert SORT_NONE_DEFAULTS == {"priority": 5}
