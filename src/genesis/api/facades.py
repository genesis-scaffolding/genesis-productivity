"""The per-subject facade cache.

Building a :class:`genesis.core.facade.Facade` is expensive: the
first CalDAV call re-runs the principal PROPFIND discovery plus the
calendar listing on a fresh client. Doing that on *every* request is
the dominant cost of the API.

The facade is stateless with respect to request data (it only holds
the config, the lazy caldav/carddav clients, and the server handle),
so one instance per subject is safe to share across requests and
worker threads. The Radicale liveness probe is kept per call (a
sub-millisecond localhost socket connect) so a dead Radicale
self-heals on the next request.

The cached facade is SHARED: a request must not shut it down.
Shutting it down would stop the Radicale server and the focus
scheduler that the next request depends on (ADR-036). A facade that
leaves the cache is closed, and the cache is closed when the process
exits.

The module owns the cache so that every router shares one cache: the
configuration router drops the cached facade of a subject after it
writes the configuration, so the new values take effect on the next
request instead of waiting for a restart (ADR-035's known staleness).
"""

from __future__ import annotations

import atexit
import threading

from ..configs import resolve_config_path
from ..core.facade import Facade

_facade_cache: dict[str, Facade] = {}
_facade_cache_lock = threading.Lock()


def _facade(subject: str) -> Facade:
    """Return the cached :class:`Facade` for ``subject``.

    The subject is the username the request authenticated as. Each
    user's facade points at their own config and data directory, so a
    valid token for ``alice`` reads ``alice``'s data, never anyone
    else's.

    The facade is built once per subject (the first request pays the
    CalDAV discovery cost; later requests reuse the live client).
    """
    facade = _facade_cache.get(subject)
    if facade is None:
        with _facade_cache_lock:
            facade = _facade_cache.get(subject)
            if facade is None:
                facade = Facade(resolve_config_path(subject))
                _facade_cache[subject] = facade
    # Cheap localhost socket probe; re-triggers Radicale startup if
    # the server died since the facade was cached.
    facade.ensure_server_running()
    return facade


def clear_facade(subject: str) -> None:
    """Drop the cached facade of one subject.

    The next request for that subject builds a fresh one, which
    re-reads the configuration file.
    """
    with _facade_cache_lock:
        facade = _facade_cache.pop(subject, None)
    if facade is not None:
        _close_facade(facade)


def _facade_cache_clear() -> None:
    """Drop all cached facades (tests, config reload).

    A facade that leaves the cache is closed: it stops the DAV server
    it started and the focus scheduler it registered.
    """
    with _facade_cache_lock:
        facades = list(_facade_cache.values())
        _facade_cache.clear()
    for facade in facades:
        _close_facade(facade)


def _close_facade(facade: Facade) -> None:
    """Close one facade: stop its scheduler and the DAV server it started."""
    try:
        facade.stop_focus_scheduler()
    except Exception:
        pass
    try:
        facade.shutdown()
    except Exception:
        pass


@atexit.register
def _shutdown_cached_facades() -> None:
    """Close every cached facade when the process exits.

    The API process owns the Radicale server it started and the focus
    scheduler it registered; both must be released on exit, not after
    every request.
    """
    _facade_cache_clear()


__all__ = ["clear_facade"]
