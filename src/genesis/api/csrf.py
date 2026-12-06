"""The CSRF defence for the cookie-authenticated requests.

The session cookie is attached by the browser to every request to its
origin. That is what makes a cookie forgeable by another site, so
every mutating route (POST, PATCH, PUT, DELETE) checks the ``Origin``
header (ADR-037 section 3a).

The rule:

- a request that authenticates with the **session cookie** must carry
  an ``Origin`` header whose host equals the request's ``Host``
  header. Otherwise the answer is ``403``.
- a request that authenticates with a **bearer token** is not subject
  to the check. A bearer token is not ambient, so it is not forgeable
  by another site, and the CLI is not a browser: it sends no
  ``Origin``.

The comparison uses the **host**, not the scheme, because the ingress
terminates TLS: the scheme uvicorn sees is ``http`` while the
browser's ``Origin`` says ``https``. The session config's
``allowed_origins`` is the escape hatch for a deployment where the SPA
and the API are on different origins.

The check lives in a dependency, so no router has to remember it.
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, params, status

from ..configs import load_session_config, resolve_config_path
from .auth import AUTH_METHOD_COOKIE, current_subject

MUTATING_METHODS: frozenset[str] = frozenset({"POST", "PUT", "PATCH", "DELETE"})

CSRF_EXCLUDED_PREFIXES: tuple[str, ...] = ("/api/v1/auth",)
"""The routes the check does not apply to.

The OAuth2 token routes are the CLI's: the CLI is not a browser and
sends no ``Origin``, and it does not ride on the cookie either. The
session routes are the SPA's login and sign-out: they establish and
drop the credential rather than use an ambient one.
"""


def _origin_host(origin: str) -> str:
    """Return the host (with the port) of an ``Origin`` header."""
    parsed = urlsplit(origin)
    if parsed.netloc:
        return parsed.netloc
    # A bare host, as some clients send it.
    return parsed.path.split("/")[0]


def csrf_protect(
    request: Request,
    subject: Annotated[str, Depends(current_subject)],
) -> None:
    """Reject a cross-origin mutating request that rides on the cookie.

    The dependency on :func:`~genesis.api.auth.current_subject` is
    what makes the order right: a signed-out caller gets the 401
    from the authentication step, never a 403 from this one.
    """
    if request.method.upper() not in MUTATING_METHODS:
        return
    if getattr(request.state, "auth_method", None) != AUTH_METHOD_COOKIE:
        return

    origin = request.headers.get("origin")
    if not origin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cross-site request blocked: the Origin header is required.",
        )

    session = load_session_config(resolve_config_path(subject))
    if origin in session.allowed_origins:
        return

    host = request.headers.get("host")
    if host and _origin_host(origin) == host:
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Cross-site request blocked: the Origin does not match this host.",
    )


def csrf_dependencies() -> list[params.Depends]:
    """Return the dependency list a router carries.

    The check is registered on the routers that own the mutating
    routes. It only acts on a mutating method, so a read route is
    unaffected.
    """
    return [Depends(csrf_protect)]


__all__ = ["CSRF_EXCLUDED_PREFIXES", "MUTATING_METHODS", "csrf_dependencies", "csrf_protect"]
