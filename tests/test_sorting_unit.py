"""Unit tests for the API's sort.

The rule: a missing value sorts last, in every direction. A field
with a real default (the priority's 5) keeps its missing value as
that default.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime

from genesis.api.query import TASK_SORT_FIELDS, parse_sort, sort_items
from genesis.api.tags import sorted_tags, tags_sort_key
from genesis.core.sorting import SORT_NONE_DEFAULTS, TASK_TABLE_DEFAULT_SORT


@dataclass
class _Row:
    """A row with the fields the sort levels name."""

    title: str
    assigned_date: date | None = None
    hard_deadline: datetime | None = None
    priority: int | None = None
    tags: list[str] | None = None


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
        "assigned_date",
        "created",
    }
    assert SORT_NONE_DEFAULTS == {"priority": 5}


# ---------------------------------------------------------------------------
# The tags sort (ADR-050)
# ---------------------------------------------------------------------------


def test_the_tags_key_is_the_alphabetical_tuple_of_the_tags() -> None:
    """The key does not depend on the order the tags were written
    in: a row whose tags are stored in the wrong order still sorts by
    their alphabetical tuple."""
    rows = [
        _Row("se first", tags=["se", "alpha"]),
        _Row("beta", tags=["beta"]),
        _Row("zebra", tags=["zebra"]),
    ]

    ordered = sort_items(rows, _levels("tags:asc"))

    # The stored order would have put "se first" after "beta".
    assert [row.title for row in ordered] == ["se first", "beta", "zebra"]


def test_two_rows_with_the_same_tags_sort_as_ties() -> None:
    """Two rows that carry the same tags have the same key, whatever
    order they were written in, so the next level breaks the tie."""
    rows = [
        _Row("se first", tags=["se", "alpha"]),
        _Row("alpha first", tags=["alpha", "se"]),
    ]

    ordered = sort_items(rows, _levels("tags:asc"))

    assert [row.title for row in ordered] == ["se first", "alpha first"]


def test_the_tags_key_is_case_insensitive() -> None:
    """The comparison ignores the case: `Review` and `review` are the
    same key, and the next level breaks the tie."""
    rows = [
        _Row("lower", tags=["review"]),
        _Row("upper", tags=["Review"]),
        _Row("zebra", tags=["zebra"]),
    ]

    ordered = sort_items(rows, _levels("tags:asc"))

    assert [row.title for row in ordered] == ["lower", "upper", "zebra"]


def test_the_rows_without_tags_sort_last() -> None:
    """A row with no tag has no key, so it sorts last in every
    direction."""
    rows = [
        _Row("no tags", tags=[]),
        _Row("no tags at all", tags=None),
        _Row("alpha", tags=["alpha"]),
    ]

    ascending = sort_items(rows, _levels("tags:asc"))
    descending = sort_items(list(rows), _levels("tags:desc"))

    assert [row.title for row in ascending] == ["alpha", "no tags", "no tags at all"]
    assert [row.title for row in descending] == ["alpha", "no tags", "no tags at all"]


def test_the_tags_helper_and_the_key_use_the_same_rule() -> None:
    """The payload and the key cannot drift: both helpers read the
    same order."""
    tags = ["se", "Alpha", "ready"]

    assert sorted_tags(tags) == ["Alpha", "ready", "se"]
    assert tags_sort_key(tags) == ("alpha", "ready", "se")
    assert tags_sort_key([]) is None
    assert tags_sort_key(None) is None
