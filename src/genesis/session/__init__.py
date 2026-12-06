"""The signed session cookie (ADR-021).

The package holds the pure part of the old
:mod:`genesis.ui._session_cookie` module: the secret, the sign,
the verify, and the two response helpers. It is a leaf, so both
:mod:`genesis.api` and :mod:`genesis.ui` can use it (ADR-004 forbids
the API importing the UI package).

The SPA's credential is this cookie: the browser holds it, the
JavaScript never sees it, and the API resolves the subject from it.
"""

from .cookie import (
    INTENT_TTL_SECONDS,
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE_SECONDS,
    clear_session_cookie_response,
    set_session_cookie_response,
    sign_intent,
    sign_session,
    verify_intent,
    verify_session,
)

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
