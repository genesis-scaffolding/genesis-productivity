"""The HMAC-signed session cookie (ADR-021).

A signed, HttpOnly cookie named ``genesis_session`` carries the
logged-in username. The cookie value format is::

    <expiry>.<username>.<hex-hmac-sha256>

Usernames are restricted to ``[a-zA-Z0-9_-]{1,32}`` by
:mod:`genesis.users.store`, so they never contain ``.`` and the
``rsplit(".", 2)`` parser below is unambiguous.

The HMAC secret is persisted at
``<XDG_DATA_HOME>/genesis/session_cookie.key`` (mode 0o600),
generated on first use. Rotating the file invalidates every
outstanding cookie at once.

This module is a leaf: the standard library plus Starlette's
response classes. It does not import Streamlit and it does not
import :mod:`genesis.api`, so both the API and the Streamlit app
can use it. The API needs the sign and the verify (the SPA's
credential is the cookie), and the Streamlit app needs the same
plus the intent helpers.

The Streamlit-dependent half (reading ``st.context.cookies``) stays
in :mod:`genesis.ui._session_cookie`, which re-exports this module's
public names. ADR-004 forbids :mod:`genesis.api` importing
:mod:`genesis.ui`, which is why the pure part lives here.

Public surface:

- :data:`SESSION_COOKIE_NAME`, :data:`SESSION_MAX_AGE_SECONDS`
- :func:`sign_intent`, :func:`verify_intent`
- :func:`set_session_cookie_response`,
  :func:`clear_session_cookie_response`
- :func:`sign_session`, :func:`verify_session`
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import time
from pathlib import Path
from typing import Any

from starlette.responses import JSONResponse

from ..configs import DEFAULT_APP_NAME, DEFAULT_DATA_HOME

_log = logging.getLogger(__name__)

SESSION_COOKIE_NAME = "genesis_session"
"""Cookie name. Path=/ so it covers both the SPA and the API's
own routes."""

SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
"""30 days. Matches the default lifetime of ``st.login()``'s
identity cookie."""

INTENT_TTL_SECONDS = 60
"""How long an intent token minted by the Streamlit script run
stays valid for the cookie-setting route. Short on purpose: the
token travels from the script response to the same browser
within the same WebSocket connection, so a 60-second window is
plenty."""

_SECRET_FILENAME = "session_cookie.key"


def _secret_path() -> Path:
    data_home = Path(os.environ.get("XDG_DATA_HOME", str(DEFAULT_DATA_HOME)))
    return data_home / DEFAULT_APP_NAME / _SECRET_FILENAME


def _load_or_create_secret() -> bytes:
    """Return the HMAC secret, creating it on first call.

    File mode is 0o600 so other users on the host cannot read it.
    Rotating the file (deleting it) invalidates every outstanding
    cookie.
    """
    path = _secret_path()
    if path.exists():
        return path.read_bytes()
    path.parent.mkdir(parents=True, exist_ok=True)
    secret = os.urandom(32)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, secret)
    finally:
        os.close(fd)
    return secret


def _sign(username: str, ttl_seconds: int) -> str:
    """Sign ``username`` with the HMAC secret.

    Returns the cookie/intent value of the form
    ``<expiry>.<username>.<hex-hmac-sha256>``.
    """
    expiry = int(time.time()) + ttl_seconds
    payload = f"{expiry}.{username}"
    sig = hmac.new(_load_or_create_secret(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def _verify(token: str, *, max_ttl_seconds: int | None = None) -> str | None:
    """Return ``username`` iff ``token`` is well-formed, signed
    with the current secret, not expired, and (if
    ``max_ttl_seconds`` is set) was minted with a TTL no greater
    than that bound.

    ``max_ttl_seconds`` exists so the cookie-setting route can
    reject long-lived session cookies presented as intent tokens.
    """
    try:
        expiry_s, username, sig = token.rsplit(".", 2)
        expiry = int(expiry_s)
    except (ValueError, AttributeError):
        return None
    now = int(time.time())
    if expiry <= now:
        return None
    if max_ttl_seconds is not None and expiry > now + max_ttl_seconds:
        return None
    expected = hmac.new(
        _load_or_create_secret(),
        f"{expiry_s}.{username}".encode(),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    return username


def sign_session(username: str) -> str:
    """Mint a session cookie value for ``username``.

    The value lives for :data:`SESSION_MAX_AGE_SECONDS`.
    """
    return _sign(username, ttl_seconds=SESSION_MAX_AGE_SECONDS)


def verify_session(token: str) -> str | None:
    """Return the username a session cookie carries, or ``None``.

    ``None`` means the cookie is absent, malformed, expired, or
    not signed with the current secret.
    """
    return _verify(token)


def sign_intent(username: str) -> str:
    """Mint a short-lived intent token the script run hands to
    the browser so the cookie-setting route can mint a real
    session cookie without the password travelling twice."""
    return _sign(username, ttl_seconds=INTENT_TTL_SECONDS)


def verify_intent(token: str) -> str | None:
    """Verify an intent token.

    Rejects if the token's remaining lifetime exceeds
    :data:`INTENT_TTL_SECONDS` so a stolen long-lived session
    cookie cannot be replayed as an intent.
    """
    return _verify(token, max_ttl_seconds=INTENT_TTL_SECONDS)


def set_session_cookie_response(
    username: str,
    *,
    secure: bool = False,
    payload: dict[str, Any] | None = None,
) -> JSONResponse:
    """Return a Starlette response that sets the session cookie
    for ``username``.

    Attributes: HttpOnly, SameSite=Lax, Path=/, Max-Age=30d.

    ``Secure`` is a configuration value (ADR-037 section 3a), not a
    derived one: it is off by default because the deployment is
    LAN-only over HTTP, and a deployment behind TLS turns it on
    with ``GENESIS__SESSION__SECURE_COOKIE=true``.
    """
    response = JSONResponse({"ok": True} if payload is None else payload)
    response.set_cookie(
        SESSION_COOKIE_NAME,
        sign_session(username),
        max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
        secure=secure,
    )
    return response


def clear_session_cookie_response(*, secure: bool = False) -> JSONResponse:
    """Return a Starlette response that expires the session
    cookie. Path must match the original set-cookie path."""
    response = JSONResponse({"ok": True})
    response.delete_cookie(SESSION_COOKIE_NAME, path="/", secure=secure)
    return response


__all__ = [
    "INTENT_TTL_SECONDS",
    "SESSION_COOKIE_NAME",
    "SESSION_MAX_AGE_SECONDS",
    "clear_session_cookie_response",
    "set_session_cookie_response",
    "sign_intent",
    "sign_session",
    "verify_intent",
    "verify_session",
]
