"""The rules of the tags (ADR-050).

One place for the two rules the API's tags answer with: the order the
tags of an item are in on the wire, and the sort key of a tags
field. Both helpers use the same rule, so the payload and the key
cannot drift.

The rules are about tags as strings. The API does not learn the
``state:`` prefix: the workflow vocabulary belongs to the SPA
(ADR-048), and a tag here is an opaque string.
"""

from __future__ import annotations

from collections.abc import Sequence


def sorted_tags(tags: Sequence[str]) -> list[str]:
    """The tags, alphabetically, case-insensitively.

    Two tags that differ only in case are ordered by the tag itself,
    so the order is total and the same for every writer.
    """
    return sorted(tags, key=lambda tag: (tag.casefold(), tag))


def tags_sort_key(tags: Sequence[str] | None) -> tuple[str, ...] | None:
    """The sort key of a tags field.

    The key is the alphabetical tuple of the casefolded tags, so it
    does not depend on the order the tags were written in. A row that
    carries no tag has no key, and therefore sorts last, in every
    direction.
    """
    if not tags:
        return None
    return tuple(tag.casefold() for tag in sorted_tags(tags))
