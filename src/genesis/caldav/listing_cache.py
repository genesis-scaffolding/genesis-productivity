"""Etag-keyed cache for the unfiltered collection listings.

Every full-collection read in this layer is a REPORT plus a parse of
every file in the collection: ~1 s for the tasks collection, ~0.9 s
for XP events, on every request, against data that changes only when
a write lands. The collections answer a depth-0 PROPFIND for
``{DAV:}getetag`` in a few milliseconds, and Radicale computes that
etag from the collection's content, so a changed etag means a write
happened somewhere. A cached listing is therefore only ever served
while the etag is unchanged; any write, by any client, invalidates
the entry on the next call. When the etag is unavailable the cache is
bypassed and the listing is fetched every time.

The cache lives on the facade instance and holds one entry per
collection name, so the entry is dropped with the facade. The API
caches one facade per subject (``genesis.api.facades``), so one entry
per collection per subject is the steady state.

Only unfiltered listings are cached: they are the shape the
expensive call takes (no server-side filter to narrow the scan), and
the cached result is the whole collection, so filtered calls still
go through the REPORT. Callers must not mutate the returned list;
copy it before modifying.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any, TypeVar
from urllib.parse import urlparse

from caldav.elements.dav import GetEtag

T = TypeVar("T")

_lock = threading.Lock()


def _collection_etag(calendar: Any) -> str | None:
    """Return the ``{DAV:}getetag`` of ``calendar``, or ``None``.

    Degrades to ``None`` on any failure (a mock facade without
    calendars, an unreachable server), which bypasses the cache for
    that call, exactly as the statistics store's drift detection
    degrades.
    """
    try:
        props = calendar.get_properties([GetEtag()])
    except Exception:
        return None
    if not isinstance(props, dict):
        return None
    etag = props.get("{DAV:}getetag")
    return str(etag) if etag is not None else None


def cached_list[T](facade: Any, collection: str, fetch: Callable[[], list[T]]) -> list[T]:
    """Return the unfiltered listing of ``collection``, etag-keyed.

    ``fetch`` is the uncached listing (the REPORT plus parse). It is
    called only when the collection's etag has changed since the last
    fetch, or when no etag is available. The cached list is returned
    as-is; callers must not mutate it.
    """
    try:
        calendar = facade._get_calendar(collection)
    except Exception:
        return fetch()
    etag = _collection_etag(calendar)
    if etag is None:
        return fetch()
    # Read the instance dict directly: a facade that never carried
    # the cache must start with an empty one, not with whatever a
    # generic attribute lookup invents.
    cache = facade.__dict__.get("_listing_cache")
    if cache is None:
        cache = {}
        facade._listing_cache = cache
    with _lock:
        hit = cache.get(collection)
        if hit is not None and hit[0] == etag:
            return hit[1]
    result = fetch()
    with _lock:
        cache[collection] = (etag, result)
    return result


def _per_item_cache(facade: Any, collection: str) -> dict:
    """Return the per-item cache for ``collection`` on ``facade``.

    Same lifetime discipline as :func:`cached_list`: the dict lives in
    the facade instance's ``__dict__`` and is dropped with the facade.
    Entries map a member href to ``(etag, item)``.
    """
    caches = facade.__dict__.get("_per_item_caches")
    if caches is None:
        caches = {}
        facade._per_item_caches = caches
    return caches.setdefault(collection, {"items": {}, "_collection_etag": None})


def _hrefs_to_etags(calendar: Any) -> dict[str, str] | None:
    """Return ``{href: etag}`` for every member of ``calendar``.

    One depth-1 PROPFIND for ``{DAV:}getetag`` only (the member
    resourcetypes carry no information: Radicale answers every member
    with an empty resourcetype). The collection's own entry is
    dropped. Returns ``None`` when the PROPFIND fails, the response
    is not parseable, or any member lacks an etag, so the caller
    falls back to the whole-collection cache instead of serving a
    listing built on a partial view.
    """
    try:
        response = calendar.get_properties([GetEtag()], depth=1, parse_response_xml=False)
        results = response.parse_propfind()
    except Exception:
        return None
    try:
        collection_path = urlparse(str(calendar.url)).path.rstrip("/")
    except Exception:
        return None
    hrefs: dict[str, str] = {}
    for result in results:
        etag = result.properties.get("{DAV:}getetag")
        if not etag:
            return None
        path = urlparse(result.href).path
        if path.rstrip("/") == collection_path:
            continue  # the collection itself, not a member
        # parse_propfind normalises hrefs to path-only form; resolve
        # against the collection URL so the fetch gets an absolute URL.
        hrefs[urlparse(str(calendar.url))._replace(path=path).geturl()] = str(etag)
    return hrefs


def _fallback[T](
    facade: Any,
    collection: str,
    fetch: Callable[[], list[T]],
    cache: dict,
    etag: str,
) -> list[T]:
    """Serve via the whole-collection cache after a degraded probe/fetch.

    Records ``etag`` as the degraded one on the per-item cache, so
    the next call with the same collection etag goes straight to
    :func:`cached_list` instead of re-running the depth-1 probe
    that just failed. The flag is cleared when a full successful
    probe populates the cache. The whole-collection fallback still
    re-fetches on etag change, so no stale item is ever served.
    """
    with _lock:
        cache["_fallback_etag"] = etag
    return cached_list(facade, collection, fetch)


def cached_list_per_item[T](
    facade: Any,
    collection: str,
    fetch: Callable[[], list[T]],
    load_item: Callable[[str], T | None],
    seed: Callable[[], list[tuple[str, T]]] | None = None,
) -> list[T]:
    """Return the unfiltered listing of ``collection``, per-item etag-keyed.

    The whole-collection cache in :func:`cached_list` invalidates on
    every write anywhere in the collection. This variant keeps one
    entry per member, keyed by href and guarded by the member's own
    etag, so one write costs one refetch, not the whole collection.
    The depth-1 PROPFIND that carries the member etags is ~130 ms on
    a thousand-item collection, so it is only paid when the depth-0
    collection etag has moved since the last call (a write landed);
    steady state pays the same depth-0 probe as :func:`cached_list`.
    When the per-item probe or any member fetch is unavailable, the
    call falls back to :func:`cached_list` for that call and leaves
    the per-item cache untouched, so a degraded call never poisons
    it. An item is served only while its per-item etag matches, so a
    stale item is never returned.

    On a cold cache (no ``_collection_etag`` and no items) with a
    ``seed`` given, the cache is seeded from one whole-collection
    REPORT instead of one direct GET per member: the seed is
    accepted only when its href set and count exactly match the
    depth-1 probe's, and the entries are recorded with the probe's
    etags, so a member whose REPORT fetch raced a write is
    refetched next time on mismatch, never served stale. A rejected
    or raising seed falls through to the per-item GET loop, which
    is correct by construction. Without a ``seed``, a cold cache
    fills with one direct GET per member, as before.
    """
    try:
        calendar = facade._get_calendar(collection)
    except Exception:
        return fetch()
    etag = _collection_etag(calendar)
    if etag is None:
        return fetch()
    cache = _per_item_cache(facade, collection)
    with _lock:
        known = cache.get("_collection_etag")
        fallback_etag = cache.get("_fallback_etag")
    if known == etag:
        with _lock:
            return [entry[1] for entry in cache["items"].values()]
    if fallback_etag == etag:
        # The depth-1 probe (or a member fetch) failed for this
        # etag on a previous call; the whole-collection cache is
        # the only path that can serve fresh data, so skip the
        # doomed probe until the collection etag moves.
        return cached_list(facade, collection, fetch)
    hrefs = _hrefs_to_etags(calendar)
    if hrefs is None:
        return _fallback(facade, collection, fetch, cache, etag)
    with _lock:
        cold = seed is not None and known is None and not cache["items"]
    if cold and seed is not None:
        try:
            seeded = seed()
        except Exception:
            seeded = None
        if seeded is not None:
            by_href = dict(seeded)
            if len(seeded) == len(hrefs) and set(by_href) == set(hrefs):
                with _lock:
                    cache["items"] = {href: (hrefs[href], by_href[href]) for href in hrefs}
                    cache["_collection_etag"] = etag
                    cache.pop("_fallback_etag", None)
                return [by_href[href] for href in hrefs]
    items: dict[str, T] = {}
    for href, member_etag in hrefs.items():
        with _lock:
            cached = cache["items"].get(href)
        if cached is not None and cached[0] == member_etag:
            items[href] = cached[1]
            continue
        try:
            item = load_item(href)
        except Exception:
            return _fallback(facade, collection, fetch, cache, etag)
        if item is None:
            return _fallback(facade, collection, fetch, cache, etag)
        items[href] = item
    with _lock:
        cache["items"] = {href: (hrefs[href], item) for href, item in items.items()}
        cache["_collection_etag"] = etag
        cache.pop("_fallback_etag", None)
    return list(items.values())
