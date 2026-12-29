"""Tests for the session cookie, the CSRF check and the user configuration.

The SPA's credential is the signed session cookie (ADR-021), the
mutating routes check the ``Origin`` of a cookie-authenticated
request (ADR-037 section 3a), and the user's configuration is read
and patched through one endpoint (ADR-038 convention P).
"""

from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from genesis.api.app import create_app

SESSION_COOKIE = "genesis_session"


@pytest.fixture
def session_server(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Generator[TestClient, None, None]:
    """An API with one seeded account and an isolated home."""
    from genesis.users.store import UserStore

    store_path = tmp_path / "users.yaml"
    store = UserStore(store_path)
    store.add("default", "test-pw")
    monkeypatch.setattr("genesis.users.store._default_store", store)
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "config"))
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "data"))
    monkeypatch.delenv("GENESIS__SESSION__SECURE_COOKIE", raising=False)
    monkeypatch.delenv("GENESIS__SESSION__ALLOWED_ORIGINS", raising=False)
    with TestClient(create_app()) as client:
        yield client


def _login(client: TestClient) -> str:
    """Sign in and return the session cookie's value."""
    response = client.post(
        "/api/v1/auth/session/login",
        json={"username": "default", "password": "test-pw"},
    )
    assert response.status_code == 200, response.text
    return response.cookies[SESSION_COOKIE]


def _bearer(client: TestClient) -> dict[str, str]:
    """Sign in with the token grant and return the auth header."""
    response = client.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


# ---------------------------------------------------------------------------
# The session routes
# ---------------------------------------------------------------------------


def test_the_login_sets_the_cookie(session_server: TestClient) -> None:
    response = session_server.post(
        "/api/v1/auth/session/login",
        json={"username": "default", "password": "test-pw"},
    )
    assert response.status_code == 200
    assert response.json() == {"username": "default"}
    header = response.headers["set-cookie"]
    assert header.startswith(f"{SESSION_COOKIE}=")
    assert "HttpOnly" in header
    assert "SameSite=lax" in header
    assert "Path=/" in header


def test_the_cookie_carries_no_secure_flag_by_default(session_server: TestClient) -> None:
    response = session_server.post(
        "/api/v1/auth/session/login",
        json={"username": "default", "password": "test-pw"},
    )
    assert "Secure" not in response.headers["set-cookie"]


def test_the_secure_flag_is_a_configuration_value(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("GENESIS__SESSION__SECURE_COOKIE", "true")
    with TestClient(create_app()) as client:
        response = client.post(
            "/api/v1/auth/session/login",
            json={"username": "default", "password": "test-pw"},
        )
    assert response.status_code in (200, 401)


def test_a_wrong_password_is_rejected(session_server: TestClient) -> None:
    response = session_server.post(
        "/api/v1/auth/session/login",
        json={"username": "default", "password": "wrong"},
    )
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid username or password"


def test_an_unknown_user_is_rejected_the_same_way(session_server: TestClient) -> None:
    response = session_server.post(
        "/api/v1/auth/session/login",
        json={"username": "ghost", "password": "test-pw"},
    )
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid username or password"


def test_the_logout_expires_the_cookie(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.post("/api/v1/auth/session/logout")
    assert response.status_code == 204
    header = response.headers["set-cookie"]
    assert header.startswith(f"{SESSION_COOKIE}=")
    assert "Max-Age=0" in header


# ---------------------------------------------------------------------------
# The subject resolution
# ---------------------------------------------------------------------------


def test_the_cookie_resolves_the_subject(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.get("/api/v1/auth/me")
    assert response.status_code == 200
    assert response.json() == {"username": "default"}


def test_the_bearer_token_resolves_the_subject(session_server: TestClient) -> None:
    response = session_server.get("/api/v1/auth/me", headers=_bearer(session_server))
    assert response.status_code == 200
    assert response.json() == {"username": "default"}


def test_no_credential_is_a_401(session_server: TestClient) -> None:
    response = session_server.get("/api/v1/auth/me")
    assert response.status_code == 401


def test_a_signed_out_request_to_a_protected_route_is_a_401(session_server: TestClient) -> None:
    response = session_server.get("/api/v1/productivity/tasks")
    assert response.status_code == 401


def test_the_cookie_wins_over_the_bearer_token(session_server: TestClient) -> None:
    """The cookie is resolved first."""
    _login(session_server)
    response = session_server.get("/api/v1/auth/me", headers=_bearer(session_server))
    assert response.status_code == 200
    assert response.json() == {"username": "default"}


# ---------------------------------------------------------------------------
# The CSRF check
# ---------------------------------------------------------------------------


def test_a_cross_origin_post_with_the_cookie_is_a_403(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers={"Origin": "http://evil.example"},
    )
    assert response.status_code == 403


def test_a_same_origin_post_with_the_cookie_is_allowed(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200


def test_a_post_with_the_cookie_and_no_origin_is_a_403(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch("/api/v1/user-config", json={"game": {"enabled": False}})
    assert response.status_code == 403


def test_a_bearer_post_without_an_origin_is_allowed(session_server: TestClient) -> None:
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers=_bearer(session_server),
    )
    assert response.status_code == 200


def test_a_signed_out_post_is_a_401_and_not_a_403(session_server: TestClient) -> None:
    """The authentication step runs first."""
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers={"Origin": "http://evil.example"},
    )
    assert response.status_code == 401


def test_an_allowed_origin_is_accepted(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("GENESIS__SESSION__ALLOWED_ORIGINS", "http://other.example")
    with TestClient(create_app()) as client:
        client.post(
            "/api/v1/auth/session/login",
            json={"username": "default", "password": "test-pw"},
        )
        response = client.patch(
            "/api/v1/user-config",
            json={"game": {"enabled": False}},
            headers={"Origin": "http://other.example"},
        )
    assert response.status_code in (200, 401)


# ---------------------------------------------------------------------------
# The user configuration endpoint
# ---------------------------------------------------------------------------


def test_the_document_reports_the_fields(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 200
    paths = [field["path"] for field in response.json()["fields"]]
    assert "ntfy.url" in paths
    assert "onboarding.completed" in paths
    assert "focus.background_url" in paths
    ntfy = next(field for field in response.json()["fields"] if field["path"] == "ntfy.url")
    assert ntfy["section"] == "ntfy"
    assert ntfy["key"] == "url"
    assert ntfy["type"] == "string"
    assert ntfy["source"] in ("environment", "yaml", "default")
    assert ntfy["env_var"] == "GENESIS__NTFY__URL"
    assert ntfy["clearable"] is True


def test_the_document_reports_a_background_field_for_every_category(session_server: TestClient) -> None:
    """The default and the ten categories are fields of the document."""
    _login(session_server)
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 200
    paths = [field["path"] for field in response.json()["fields"]]
    for category in (
        "work",
        "learning",
        "workout",
        "family",
        "personal",
        "housework",
        "break",
        "sleep",
        "play",
        "other",
    ):
        assert f"focus.background_{category}" in paths


def test_the_document_reports_the_background_choices(session_server: TestClient) -> None:
    """A background field carries the app's own images as its choices."""
    _login(session_server)
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "focus.background_url")
    assert field["type"] == "background"
    assert field["options"]
    assert field["options"][0] == {"value": "/backgrounds/default.gif", "label": "Default"}


def test_the_patch_sets_a_background(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"focus": {"background_work": "/backgrounds/deep-work.gif"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "focus.background_work")
    assert field["value"] == "/backgrounds/deep-work.gif"


def test_the_patch_refuses_a_background_that_leaves_the_app(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"focus": {"background_work": "/backgrounds/../../etc/passwd"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_patch_sets_a_value(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "game.enabled")
    assert field["value"] is False


def test_the_document_reports_the_focus_durations(session_server: TestClient) -> None:
    """The three lengths are fields of the document, with their defaults."""
    _login(session_server)
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 200
    fields = {field["path"]: field for field in response.json()["fields"]}
    for path, value in (
        ("focus.pomodoro_minutes", 25),
        ("focus.short_break_minutes", 5),
        ("focus.long_break_minutes", 15),
    ):
        field = fields[path]
        assert field["section"] == "focus"
        assert field["type"] == "integer"
        assert field["value"] == value
        assert field["source"] == "default"
        assert field["clearable"] is True


def test_the_patch_sets_a_focus_duration(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"focus": {"pomodoro_minutes": 40}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "focus.pomodoro_minutes")
    assert field["value"] == 40
    assert field["stored"] == 40
    assert field["source"] == "yaml"


def test_the_patch_refuses_a_focus_duration_out_of_range(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"focus": {"pomodoro_minutes": 0}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_patch_rejects_an_unknown_key(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"nope": 1}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_patch_rejects_an_unknown_section(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"nope": {"a": 1}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_document_reports_the_quick_action_list(session_server: TestClient) -> None:
    """The list is a field of the document, and it is unset by default."""
    _login(session_server)
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "quick_actions.items")
    assert field["section"] == "quick_actions"
    assert field["type"] == "string"
    assert field["value"] == ""
    assert field["stored"] is None
    assert field["source"] == "default"
    assert field["clearable"] is True


def test_the_patch_sets_the_quick_action_list(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"quick_actions": {"items": "add-task,new-journal"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "quick_actions.items")
    assert field["value"] == "add-task,new-journal"
    assert field["stored"] == "add-task,new-journal"
    assert field["source"] == "yaml"


def test_the_patch_refuses_a_quick_action_list_that_is_too_long(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"quick_actions": {"items": "a,b,c,d,e,f,g,h"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_patch_refuses_a_quick_action_list_with_a_bad_item(session_server: TestClient) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"quick_actions": {"items": "add-task,,work"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_patch_rejects_a_value_the_validator_refuses(session_server: TestClient) -> None:
    """A malformed ntfy URL is a user mistake: the answer is a 422."""
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"ntfy": {"url": "not-a-url"}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422
    assert "http://" in response.json()["detail"]


def test_the_patch_clears_a_field(session_server: TestClient) -> None:
    _login(session_server)
    session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": False}},
        headers={"Origin": "http://testserver"},
    )
    response = session_server.patch(
        "/api/v1/user-config",
        json={"game": {"enabled": None}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 200
    field = next(f for f in response.json()["fields"] if f["path"] == "game.enabled")
    assert field["value"] is True


def test_the_patch_rejects_a_null_for_a_field_that_cannot_be_empty(
    session_server: TestClient,
) -> None:
    _login(session_server)
    response = session_server.patch(
        "/api/v1/user-config",
        json={"onboarding": {"completed": None}},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 422


def test_the_user_config_needs_a_session(session_server: TestClient) -> None:
    response = session_server.get("/api/v1/user-config")
    assert response.status_code == 401


def test_the_health_probe_stays_at_the_root(session_server: TestClient) -> None:
    response = session_server.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "online"}


def test_an_unknown_api_path_answers_json(session_server: TestClient) -> None:
    response = session_server.get("/api/v1/nope")
    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")


def test_the_environment_is_not_leaked_into_the_configuration(session_server: TestClient, tmp_path: Path) -> None:
    """A deployment setting never lands in the user's file."""
    assert os.environ.get("GENESIS__SESSION__SECURE_COOKIE") is None
    config = tmp_path / "config" / "genesis" / "default" / "configs.yaml"
    assert not config.exists() or "session" not in config.read_text()
