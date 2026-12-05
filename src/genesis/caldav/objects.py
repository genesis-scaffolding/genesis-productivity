"""Direct object addressing for the CalDAV collections.

Radicale stores a calendar object resource as one file named after the
object's UID. A GET or PUT on that href is O(1): the server looks up
one file. The filtered ``calendar-query`` that ``object_by_uid``
issues is O(n): the server walks the whole collection and parses every
item to evaluate the filter. With a thousand tasks in the collection
one label swap costs seconds instead of milliseconds (ADR-036).

This module addresses an object by href and falls back to the filtered
query when the server does not name its items by UID. The fallback is
remembered per collection, so a server with a different naming
convention degrades to the previous behaviour instead of breaking.

Only "find one object by UID" and "write that object back" go through
the direct path. Searches, creates, and deletes keep using
python-caldav.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from caldav.lib import error as caldav_error

from .ical import calendar_component, calendar_to_ical, parse_calendar

# Same content type python-caldav sends on a PUT.
ICAL_HEADERS = {"Content-Type": 'text/calendar; charset="utf-8"'}


def object_href(calendar: Any, uid: str) -> str:
    """Return the direct href of ``uid`` inside ``calendar``.

    The href is ``<collection url>/<uid>.ics``: the naming convention
    of Radicale's ``multifilesystem`` storage. It is a convention, not
    a CalDAV guarantee, so every load validates the answer.
    """
    base = str(calendar.url).rstrip("/")
    return f"{base}/{quote(uid, safe='')}.ics"


class CalDAVObject:
    """One calendar object loaded from a collection.

    ``component`` is the icalendar component (VTODO, VEVENT, ...).
    ``save()`` writes it back to the server, ``delete()`` removes it.
    Both work for an object loaded by href and for one loaded with the
    filtered query.
    """

    def __init__(
        self,
        component: Any,
        *,
        client: Any = None,
        href: str | None = None,
        etag: str | None = None,
        calendar: Any = None,
        fallback: Any = None,
    ) -> None:
        self.component = component
        self._client = client
        self._href = href
        self._etag = etag
        self._calendar = calendar
        self._fallback = fallback

    @property
    def etag(self) -> str | None:
        """Return the ETag the object was loaded with, if any."""
        return self._etag

    def save(self) -> None:
        """Write the component back to the server.

        The ETag from the load is sent as ``If-Match`` so a concurrent
        write is rejected with a 412, exactly as ``obj.save()`` does on
        the python-caldav path.
        """
        if self._fallback is not None:
            self._fallback.icalendar_component = self.component
            self._fallback.save()
            return
        if self._client is None or self._href is None or self._calendar is None:
            raise ValueError("object has no href: it cannot be saved")
        headers = dict(ICAL_HEADERS)
        if self._etag:
            headers["If-Match"] = self._etag
        response = self._client.request(self._href, "PUT", calendar_to_ical(self._calendar), headers)
        status = response.status
        if status == 412:
            raise caldav_error.ETagMismatchError(f"ETag mismatch on {self._href}")
        if status not in (200, 201, 204):
            raise caldav_error.PutError(f"PUT {self._href} failed with status {status}")
        etag = response.headers.get("Etag")
        if etag:
            self._etag = etag

    def delete(self) -> None:
        """Remove the object from the server."""
        if self._fallback is not None:
            self._fallback.delete()
            return
        if self._client is None or self._href is None:
            raise ValueError("object has no href: it cannot be deleted")
        response = self._client.request(self._href, "DELETE")
        if response.status not in (200, 202, 204):
            raise caldav_error.DeleteError(f"DELETE {self._href} failed with status {response.status}")


class ObjectResolver:
    """Loads one object per UID, addressed by href.

    The resolver remembers, per collection, whether the server names
    its items by UID:

    - unknown (the collection was never loaded): the href is tried
      first; a miss falls back to the filtered query to tell "the
      server does not name its items by UID" apart from "the object
      does not exist";
    - addressed by UID: a miss means the object does not exist, so no
      filtered query is issued;
    - not addressed by UID: the filtered query is used directly.
    """

    def __init__(self) -> None:
        # collection url -> True when the collection is addressed by
        # UID, False when it is not. A missing entry means unknown.
        self._direct: dict[str, bool] = {}

    def supports_direct(self, collection_url: str) -> bool:
        """Return True when ``collection_url`` is addressed by href."""
        return self._direct.get(collection_url, True)

    def _remember_fallback(self, collection_url: str) -> None:
        self._direct[collection_url] = False

    def load(self, calendar: Any, uid: str) -> CalDAVObject | None:
        """Return the object with ``uid`` in ``calendar``, or None.

        The object is addressed by href first. A href that does not
        resolve (404) or that resolves to a different UID falls back
        to the filtered query; the fallback is remembered for that
        collection only when the filtered query actually finds the
        object, so a UID that simply does not exist does not disable
        the fast path for the whole collection.
        """
        collection_url = str(calendar.url)
        state = self._direct.get(collection_url)
        if state is not False:
            obj, reason = self._load_direct(calendar, uid)
            if obj is not None:
                # The collection answers by href. Remember the
                # positive fact: a later 404 means the object does
                # not exist, so no filtered query is needed.
                self._direct[collection_url] = True
                return obj
            if state is True and reason == "missing":
                # The collection is known to name its items by UID, so
                # a 404 means the object does not exist. Asking the
                # filtered query would scan the whole collection to
                # learn nothing.
                return None
        obj = self._load_filtered(calendar, uid)
        if obj is not None:
            # The href did not resolve but the object exists: the
            # server does not name its items by UID.
            self._remember_fallback(collection_url)
        return obj

    def _load_direct(self, calendar: Any, uid: str) -> tuple[CalDAVObject | None, str | None]:
        """Load an object by href.

        Returns ``(object, None)`` on success and ``(None, reason)``
        on a miss, where reason is ``"missing"`` (the href does not
        exist) or ``"mismatch"`` (the href holds another UID).
        """
        client = calendar.client
        if client is None:
            return None, "missing"
        href = object_href(calendar, uid)
        response = client.request(href)
        status = response.status
        if status == 404:
            return None, "missing"
        if status >= 400:
            raise caldav_error.ResponseError(f"GET {href} failed with status {status}")
        calendar_doc = parse_calendar(response.raw)
        if calendar_doc is None:
            return None, "mismatch"
        component = calendar_component(calendar_doc)
        if component is None:
            return None, "mismatch"
        if str(component.get("uid") or "") != uid:
            return None, "mismatch"
        return (
            CalDAVObject(
                component,
                client=client,
                href=href,
                etag=response.headers.get("Etag"),
                calendar=calendar_doc,
            ),
            None,
        )

    def _load_filtered(self, calendar: Any, uid: str) -> CalDAVObject | None:
        """Load an object with the filtered calendar-query (O(n))."""
        try:
            obj = calendar.object_by_uid(uid)
        except Exception:
            return None
        if obj is None:
            return None
        try:
            component = obj.icalendar_component
        except Exception:
            return None
        return CalDAVObject(component, fallback=obj)
