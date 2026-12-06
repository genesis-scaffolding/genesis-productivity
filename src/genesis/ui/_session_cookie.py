"""The Streamlit half of the session cookie (ADR-021).

The pure part of this module - the secret, the sign, the verify and
the two response helpers - moved to :mod:`genesis.session.cookie`.
It lives there because ADR-004 and ADR-015 forbid
:mod:`genesis.api` importing :mod:`genesis.ui`, and the API needs
the sign and the verify: the signed cookie is the SPA's credential.

What stays here is the one function that needs Streamlit:
:func:`rehydrate_from_cookie`, which reads ``st.context.cookies`` and
restores the session state.

The names below are re-exported from the moved module, so the
existing call sites (:mod:`genesis.ui._auth`,
:mod:`genesis.ui.asgi_app`) keep working unchanged.

The cookie value format is::

    <expiry>.<username>.<hex-hmac-sha256>

The HMAC secret is persisted at
``<XDG_DATA_HOME>/genesis/session_cookie.key`` (mode 0o600),
generated on first use. Rotating the file invalidates every
outstanding cookie at once.
"""

from __future__ import annotations

import logging

import streamlit as st

from ..session.cookie import (
    INTENT_TTL_SECONDS,
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE_SECONDS,
    _load_or_create_secret,
    _secret_path,
    _sign,
    _verify,
    clear_session_cookie_response,
    set_session_cookie_response,
    sign_intent,
    sign_session,
    verify_intent,
    verify_session,
)

_log = logging.getLogger(__name__)


def rehydrate_from_cookie() -> bool:
    """Read ``st.context.cookies``, verify it, and set
    ``st.session_state['username']`` if valid. Returns whether
    rehydration happened.

    Called by the Streamlit entrypoint on every script run.
    Idempotent: if ``st.session_state`` already has a username,
    the cookie is ignored.
    """
    if st.session_state.get("username"):
        _log.debug("rehydrate: session_state already has username, skipping")
        return False
    cookies = st.context.cookies
    token = cookies.get(SESSION_COOKIE_NAME, "")
    _log.info(
        "rehydrate: cookie %s (cookies seen: %s)",
        "present" if token else "absent",
        list(cookies.keys()),
    )
    if not token:
        return False
    username = _verify(token)
    if not username:
        _log.info("rehydrate: cookie failed verification")
        return False
    _log.info("rehydrate: restored username=%r", username)
    st.session_state["username"] = username
    return True


__all__ = [
    "INTENT_TTL_SECONDS",
    "SESSION_COOKIE_NAME",
    "SESSION_MAX_AGE_SECONDS",
    "_load_or_create_secret",
    "_secret_path",
    "_sign",
    "_verify",
    "clear_session_cookie_response",
    "rehydrate_from_cookie",
    "set_session_cookie_response",
    "sign_intent",
    "sign_session",
    "verify_intent",
    "verify_session",
]
