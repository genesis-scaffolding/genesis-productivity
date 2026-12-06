"""The shared deadline snapping helper.

A deadline is a calendar day for the user, but the entity field is a
tz-aware UTC datetime. One rule, one place: the picked day is snapped
to 23:59:59 in the local timezone and stored as UTC.

The rule exists so two tasks with the same calendar date share the
same stored value, and the sort's next level (the priority) breaks
the tie. It is applied by the API's task routes and by the Streamlit
task table, so the two surfaces cannot drift (ADR-038).

The API also exposes the day itself on the wire: ``hard_deadline_date``
is the calendar day, and ``hard_deadline`` is the stored datetime.
The two are two spellings of one field, never two fields.
"""

from __future__ import annotations

from datetime import date, datetime, time

from ..tz import to_utc

#: The local time a calendar day snaps to.
DEADLINE_LOCAL_TIME = time(23, 59, 59)


def snap_deadline_date(value: date | None) -> datetime | None:
    """Snap a calendar day to the stored deadline datetime.

    ``None`` passes through: it is the "clear the deadline" signal on
    a patch (ADR-038, convention P).
    """
    if value is None:
        return None
    return to_utc(datetime.combine(value, DEADLINE_LOCAL_TIME))


def deadline_date_of(value: datetime | None) -> date | None:
    """Return the calendar day of a stored deadline.

    The value is converted to the local timezone first, so the day is
    the day the user sees, not the UTC day.
    """
    if value is None:
        return None
    return value.astimezone().date()
