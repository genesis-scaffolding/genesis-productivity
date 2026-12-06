"""Authentication endpoints.

Routes:

- ``POST /api/v1/auth/login`` - the OAuth2 password grant (the CLI).
- ``POST /api/v1/auth/refresh`` - a fresh token pair.
- ``GET /api/v1/auth/me`` - who the caller is.
- ``POST /api/v1/auth/session/login`` - the SPA's login: it sets the
  signed session cookie (ADR-021).
- ``POST /api/v1/auth/session/logout`` - it expires the cookie.

Two credentials are accepted: the **session cookie**, which the
browser holds and the JavaScript never sees, and the **bearer
token**, which the CLI holds. :func:`current_subject` resolves the
cookie first and the bearer token second (ADR-037 section 3a).
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel

from ..configs import load_session_config, resolve_config_path
from ..session.cookie import (
    SESSION_COOKIE_NAME,
    clear_session_cookie_response,
    set_session_cookie_response,
    verify_session,
)
from . import security
from .schemas import RefreshIn, TokenOut

router = APIRouter(prefix="/auth", tags=["auth"])

# tokenUrl is only used for OpenAPI documentation; the bearer scheme
# is what the dependency below enforces on protected routes.
#
# auto_error is False because the cookie is the primary credential
# for the SPA: the scheme must not raise a 401 before the cookie has
# been examined. The 401 is raised by ``current_subject`` itself,
# after both credentials have failed.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)

AUTH_METHOD_COOKIE = "cookie"
AUTH_METHOD_BEARER = "bearer"


class SessionLoginIn(BaseModel):
    """The body of ``POST /api/v1/auth/session/login``."""

    username: str
    password: str


def current_subject(
    request: Request,
    token: Annotated[str | None, Depends(oauth2_scheme)],
) -> str:
    """FastAPI dependency: resolve the subject and return it.

    The session cookie is tried first: it is the SPA's credential
    and it is ambient (the browser attaches it to every request).
    The bearer token is tried second: it is not ambient, so a
    request that carries one is not subject to the CSRF check.

    When neither works the 401 is raised here, so a signed-out
    caller gets a 401 and never a 403.

    The way the subject was resolved is recorded on
    ``request.state.auth_method``: the CSRF check needs to know
    whether the request rode on the cookie.
    """
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        username = verify_session(cookie_token)
        if username:
            request.state.auth_method = AUTH_METHOD_COOKIE
            return username

    if token:
        try:
            subject = security.decode_token(token, expected_type="access")
        except security.InvalidTokenError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=str(e),
                headers={"WWW-Authenticate": "Bearer"},
            ) from e
        request.state.auth_method = AUTH_METHOD_BEARER
        return subject

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


@router.post("/login", response_model=TokenOut)
def login(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
) -> TokenOut:
    """OAuth2 password grant.

    Accepts the standard form-encoded body (username, password,
    grant_type). Returns an access + refresh token pair.

    The username must exist in the users table
    (``genesis.users``); both missing-user and wrong-password
    return the same 401 to avoid leaking which usernames exist.
    """
    if not security.verify_user_credentials(form_data.username, form_data.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return TokenOut(
        access_token=security.create_access_token(form_data.username),
        refresh_token=security.create_refresh_token(form_data.username),
        expires_in=security.ACCESS_TOKEN_TTL_SECONDS,
    )


@router.post("/refresh", response_model=TokenOut)
def refresh(body: Annotated[RefreshIn, Body()]) -> TokenOut:
    """Exchange a valid refresh token for a fresh access + refresh pair."""
    try:
        subject = security.decode_token(body.refresh_token, expected_type="refresh")
    except security.InvalidTokenError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        ) from e

    return TokenOut(
        access_token=security.create_access_token(subject),
        refresh_token=security.create_refresh_token(subject),
        expires_in=security.ACCESS_TOKEN_TTL_SECONDS,
    )


@router.get("/me")
def me(subject: Annotated[str, Depends(current_subject)]) -> dict[str, str]:
    """Return the username the caller is signed in as.

    The subject comes from the session cookie or from the bearer
    token; the SPA calls this route to ask whether it has a session.
    """
    return {"username": subject}


@router.post("/session/login")
def session_login(body: Annotated[SessionLoginIn, Body()]):
    """Sign in with a username and a password and set the session cookie.

    The credentials are verified with the same Argon2id path the
    bearer login uses, so the two mechanisms cannot drift, and a
    failure answers with the same generic message, so the route
    does not leak which usernames exist.

    There is no intent token: the intent token exists because a
    Streamlit script run cannot set a cookie. The SPA posts the
    password once and the response carries the cookie.
    """
    if not security.verify_user_credentials(body.username, body.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    session = load_session_config(resolve_config_path(body.username))
    return set_session_cookie_response(
        body.username,
        secure=session.secure_cookie,
        payload={"username": body.username},
    )


@router.post("/session/logout", status_code=status.HTTP_204_NO_CONTENT)
def session_logout():
    """Expire the session cookie.

    The route does not require a subject: expiring a cookie that is
    not there is not an error, and the SPA calls it on sign-out.
    """
    response = clear_session_cookie_response()
    response.status_code = status.HTTP_204_NO_CONTENT
    # A 204 carries no body; the cookie header is what matters.
    response.body = b""
    del response.headers["content-length"]
    return response
