"""The contract tests of ADR-038: the collection query and the patch.

The tests walk the OpenAPI document, so an endpoint that forgets the
convention is caught by its own addition. They pin the three rules
the API and the agent extension share:

- the version prefix: every route except ``/health`` lives under
  ``/api/v1``, and the document is at ``/api/v1/openapi.json``;
- convention Q: the envelope, ``limit`` (default 50, max 500),
  ``offset``, the repeatable ``sort`` and ``q``, with the legacy
  ``search_query`` and ``sort_by`` + ``order`` names as aliases;
- convention P: absent is not patched, ``null`` clears, a value sets,
  an unknown key is a 422, and a nested object is merged.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from genesis.api.app import app
from genesis.api.patch import PatchBody, apply_patch, merge_patch
from genesis.api.query import (
    DEFAULT_LIMIT,
    MAX_LIMIT,
    TASK_SORT_FIELDS,
    CollectionParams,
    parse_sort,
    resolve_collection,
)
from genesis.api.schemas import (
    ContactUpdateIn,
    JournalEntryUpdateIn,
    ProjectBatchUpdateIn,
    ProjectUpdateIn,
    RecurrenceSeriesUpdateIn,
    StatUpdateIn,
    TaskBatchUpdateIn,
    TaskUpdateIn,
    TimeLogEntryUpdateIn,
    UserConfigPatch,
)

# The collection endpoints the convention covers.
COLLECTION_PATHS: tuple[str, ...] = (
    "/api/v1/productivity/tasks",
    "/api/v1/productivity/tags",
    "/api/v1/productivity/projects",
    "/api/v1/productivity/journals",
    "/api/v1/productivity/contacts",
    "/api/v1/productivity/recurrences",
    "/api/v1/productivity/time_log",
    "/api/v1/productivity/events",
)

# The collection endpoints of one entity (ADR-047): the activity log
# of a task and of a project. The path names a uid, so the test that
# calls the endpoint creates the entity first.
ENTITY_COLLECTION_PATHS: tuple[tuple[str, str], ...] = (
    ("/api/v1/productivity/tasks/{uid}/events", "tasks"),
    ("/api/v1/productivity/projects/{uid}/events", "projects"),
)

# The patch endpoints the convention covers, with the body model of
# each one.
PATCH_MODELS: tuple[tuple[str, type[PatchBody]], ...] = (
    ("/api/v1/productivity/tasks/{uid}", TaskUpdateIn),
    ("/api/v1/productivity/tasks/batch", TaskBatchUpdateIn),
    ("/api/v1/productivity/projects/{uid}", ProjectUpdateIn),
    ("/api/v1/productivity/projects/batch", ProjectBatchUpdateIn),
    ("/api/v1/productivity/journals/{uid}", JournalEntryUpdateIn),
    ("/api/v1/productivity/contacts/{uid}", ContactUpdateIn),
    ("/api/v1/productivity/recurrences/{series_uid}", RecurrenceSeriesUpdateIn),
    ("/api/v1/productivity/time_log/{uid}", TimeLogEntryUpdateIn),
    ("/api/v1/game/stats/{stat_id}", StatUpdateIn),
)

# The legacy names the agent extension still sends.
LEGACY_ALIASES: frozenset[str] = frozenset({"search_query", "sort_by", "order"})

REPO_ROOT = Path(__file__).resolve().parents[1]
ROUTER_SOURCE = REPO_ROOT / "webui" / "src" / "router.tsx"


def _login(client: TestClient) -> str:
    response = client.post(
        "/api/v1/auth/login",
        data={"username": "default", "password": "test-pw", "grant_type": "password"},
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_task(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    body = {"title": "A task", **fields}
    response = client.post("/api/v1/productivity/tasks", json=body, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def _create_project(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    body = {"name": "A project", **fields}
    response = client.post("/api/v1/productivity/projects", json=body, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def _create_contact(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    body = {"name": "A contact", **fields}
    response = client.post("/api/v1/productivity/contacts", json=body, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def _create_journal(client: TestClient, token: str, **fields: object) -> dict[str, object]:
    body = {"type": "misc", "date": "2026-09-05", "content": "body", **fields}
    response = client.post("/api/v1/productivity/journals", json=body, headers=_auth(token))
    assert response.status_code == 201, response.text
    return response.json()


def _all_collection_paths() -> tuple[str, ...]:
    """Every path the collection convention covers.

    The entity-scoped ones are in their template form: that is the
    form the OpenAPI document holds.
    """
    return COLLECTION_PATHS + tuple(path for path, _kind in ENTITY_COLLECTION_PATHS)


def _entity_collection_paths(client: TestClient, token: str) -> list[str]:
    """The concrete paths of the entity-scoped collection endpoints."""
    task = _create_task(client=client, token=token, title="Logged")
    project = _create_project(client=client, token=token, name="Logged")
    return [
        f"/api/v1/productivity/tasks/{task['uid']}/events",
        f"/api/v1/productivity/projects/{project['uid']}/events",
    ]


# ---------------------------------------------------------------------------
# The version prefix
# ---------------------------------------------------------------------------


def test_every_route_except_the_health_probe_is_under_the_prefix() -> None:
    """No route is left unversioned by accident."""
    for path in app.openapi()["paths"]:
        if path == "/health":
            continue
        assert path.startswith("/api/v1/"), path


def test_the_document_is_at_the_version_prefix(api_server: TestClient) -> None:
    response = api_server.get("/api/v1/openapi.json")

    assert response.status_code == 200
    assert "paths" in response.json()


def test_the_health_probe_stays_at_the_root(api_server: TestClient) -> None:
    """The container health check curls /health; it is not versioned."""
    response = api_server.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "online"}

    # There is no versioned health route.
    assert api_server.get("/api/v1/health").status_code == 404


def test_the_spa_owns_no_api_path() -> None:
    """The SPA's route table never meets the API's."""
    source = ROUTER_SOURCE.read_text(encoding="utf-8")
    routes = [match.group(1) or "" for match in re.finditer(r'path:\s*"([^"]*)"', source)]

    assert routes
    for route in routes:
        assert not route.startswith("/api/v1"), route
    assert "/health" not in routes


# ---------------------------------------------------------------------------
# Convention Q: the collection query convention
# ---------------------------------------------------------------------------


def test_every_collection_endpoint_declares_the_convention() -> None:
    """Every collection endpoint declares the same parameters."""
    document = app.openapi()
    for path in _all_collection_paths():
        operation = document["paths"][path]["get"]
        names = {parameter["name"] for parameter in operation["parameters"]}

        # The convention's parameters, and the legacy names that keep
        # working as documented aliases.
        assert {"limit", "offset", "sort", "q"} <= names, path
        assert LEGACY_ALIASES <= names, path


def test_every_collection_endpoint_states_the_convention() -> None:
    """The shared text reaches the OpenAPI document.

    The shared text lives in one constant so the rules cannot drift
    from one endpoint to the next. The regression this pins: a
    placeholder written in a docstring is not interpolated by the
    framework, so the document shipped the placeholder instead of the
    rules.
    """
    document = app.openapi()
    for path in _all_collection_paths():
        description = document["paths"][path]["get"].get("description") or ""

        assert "{" not in description, path
        for rule in ("`items`", "`total`", "`offset`", "`limit`", "`sort`"):
            assert rule in description, (path, rule)


def test_the_default_page_size_is_the_same_everywhere() -> None:
    document = app.openapi()
    for path in _all_collection_paths():
        limit = next(p for p in document["paths"][path]["get"]["parameters"] if p["name"] == "limit")

        assert limit["schema"]["default"] == DEFAULT_LIMIT, path
        assert limit["schema"]["maximum"] == MAX_LIMIT, path


def test_every_collection_endpoint_answers_with_the_envelope(api_server: TestClient) -> None:
    token = _login(api_server)
    for path in [*COLLECTION_PATHS, *_entity_collection_paths(api_server, token)]:
        response = api_server.get(path, headers=_auth(token))

        assert response.status_code == 200, path
        body = response.json()
        assert set(body) == {"items", "total", "offset", "limit"}, path
        assert body["offset"] == 0, path
        assert body["limit"] == DEFAULT_LIMIT, path


def test_a_limit_above_the_maximum_is_a_422(api_server: TestClient) -> None:
    token = _login(api_server)

    response = api_server.get("/api/v1/productivity/tasks?limit=501", headers=_auth(token))

    assert response.status_code == 422


def test_an_offset_past_the_end_is_an_empty_page(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="One")
    _create_task(client=api_server, token=token, title="Two")

    response = api_server.get("/api/v1/productivity/tasks?offset=5", headers=_auth(token))

    assert response.status_code == 200
    body = response.json()
    assert body["items"] == []
    assert body["total"] == 2


def test_a_page_is_the_slice_of_the_whole(api_server: TestClient) -> None:
    token = _login(api_server)
    for index in range(3):
        _create_task(client=api_server, token=token, title=f"Task {index}")

    whole = api_server.get("/api/v1/productivity/tasks", headers=_auth(token)).json()
    page = api_server.get("/api/v1/productivity/tasks?limit=2&offset=1", headers=_auth(token)).json()

    assert len(whole["items"]) == 3
    assert len(page["items"]) == 2
    assert page["total"] == 3
    assert page["items"] == whole["items"][1:3]


def test_the_sort_parser_reads_the_field_and_the_direction() -> None:
    levels = parse_sort(["hard_deadline", "priority:desc", "created:asc"], TASK_SORT_FIELDS)

    assert [level.field for level in levels] == ["hard_deadline", "priority", "created"]
    assert [level.direction.value for level in levels] == ["asc", "desc", "asc"]


def test_the_sort_parser_rejects_an_unknown_field() -> None:
    with pytest.raises(HTTPException) as excinfo:
        parse_sort(["nope"], TASK_SORT_FIELDS)

    assert excinfo.value.status_code == 422


def test_the_sort_parser_rejects_an_unknown_direction() -> None:
    with pytest.raises(HTTPException) as excinfo:
        parse_sort(["priority:sideways"], TASK_SORT_FIELDS)

    assert excinfo.value.status_code == 422


def test_an_unknown_sort_field_is_a_422(api_server: TestClient) -> None:
    token = _login(api_server)

    response = api_server.get("/api/v1/productivity/tasks?sort=nope", headers=_auth(token))

    assert response.status_code == 422


def test_a_mixed_direction_sort_is_applied_in_order(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Low", priority=1)
    _create_task(client=api_server, token=token, title="High", priority=9)

    response = api_server.get("/api/v1/productivity/tasks?sort=priority:desc", headers=_auth(token))

    assert response.status_code == 200
    titles = [item["title"] for item in response.json()["items"]]
    assert titles == ["High", "Low"]


def test_a_descending_sort_puts_the_rows_without_a_value_last(api_server: TestClient) -> None:
    """A missing value sorts last, in every direction.

    A descending level used to reverse the "the missing value sorts
    last" group, so the tasks without an assigned date came first.
    """
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="No date")
    _create_task(client=api_server, token=token, title="Old", assigned_date="2026-01-01")
    _create_task(client=api_server, token=token, title="New", assigned_date="2026-12-01")

    response = api_server.get("/api/v1/productivity/tasks?sort=assigned_date:desc", headers=_auth(token))

    assert response.status_code == 200
    titles = [item["title"] for item in response.json()["items"]]
    assert titles == ["New", "Old", "No date"]


def test_the_default_sort_is_the_shared_task_table_sort(api_server: TestClient) -> None:
    """The default sort's order is unchanged.

    ``assigned_date`` ascending (a missing assigned date last),
    ``priority`` descending (a missing priority sorts as 5), then
    ``created`` ascending.
    """
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="No assigned date")
    _create_task(client=api_server, token=token, title="Soon", assigned_date="2026-12-02")
    _create_task(
        client=api_server,
        token=token,
        title="Soon, high priority",
        assigned_date="2026-12-02",
        priority=9,
    )
    _create_task(client=api_server, token=token, title="Later", assigned_date="2026-12-09")

    response = api_server.get("/api/v1/productivity/tasks", headers=_auth(token))

    assert response.status_code == 200
    titles = [item["title"] for item in response.json()["items"]]
    assert titles == ["Soon, high priority", "Soon", "Later", "No assigned date"]


def test_the_legacy_sort_pair_matches_the_canonical_sort(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Low", priority=1)
    _create_task(client=api_server, token=token, title="High", priority=9)

    legacy = api_server.get("/api/v1/productivity/tasks?sort_by=priority&order=desc", headers=_auth(token))
    canonical = api_server.get("/api/v1/productivity/tasks?sort=priority:desc", headers=_auth(token))

    assert legacy.status_code == 200
    assert legacy.json() == canonical.json()


def test_the_canonical_sort_wins_over_the_legacy_pair(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Low", priority=1)
    _create_task(client=api_server, token=token, title="High", priority=9)

    response = api_server.get(
        "/api/v1/productivity/tasks?sort=priority:desc&sort_by=title&order=asc",
        headers=_auth(token),
    )

    assert response.status_code == 200
    assert [item["title"] for item in response.json()["items"]] == ["High", "Low"]


def test_the_legacy_search_query_matches_the_canonical_q(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Report")

    legacy = api_server.get("/api/v1/productivity/tasks?search_query=Report", headers=_auth(token))
    canonical = api_server.get("/api/v1/productivity/tasks?q=Report", headers=_auth(token))

    assert legacy.status_code == 200
    assert legacy.json() == canonical.json()
    assert len(canonical.json()["items"]) == 1


def test_the_canonical_q_wins_over_the_legacy_search_query(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Report")

    response = api_server.get(
        "/api/v1/productivity/tasks?q=Report&search_query=Nothing",
        headers=_auth(token),
    )

    assert response.status_code == 200
    assert len(response.json()["items"]) == 1


def test_a_repeated_status_is_the_union(api_server: TestClient) -> None:
    token = _login(api_server)
    _create_task(client=api_server, token=token, title="Open")
    _create_task(client=api_server, token=token, title="Done", status="completed")

    response = api_server.get(
        "/api/v1/productivity/tasks?status=needs-action&status=completed",
        headers=_auth(token),
    )

    assert response.status_code == 200
    assert len(response.json()["items"]) == 2


def test_a_repeated_project_status_is_the_union(api_server: TestClient) -> None:
    """The project list's status filter is a multi-select."""
    token = _login(api_server)
    _create_project(client=api_server, token=token, name="Open")
    _create_project(client=api_server, token=token, name="Done", status="completed")

    response = api_server.get(
        "/api/v1/productivity/projects?status=needs-action&status=completed",
        headers=_auth(token),
    )

    assert response.status_code == 200
    assert len(response.json()["items"]) == 2
    assert response.json()["total"] == 2


def test_a_repeated_journal_type_is_the_union(api_server: TestClient) -> None:
    """The journal list's type filter is a multi-select."""
    token = _login(api_server)
    _create_journal(client=api_server, token=token, type="daily", date="2026-09-01")
    _create_journal(client=api_server, token=token, type="weekly", date="2026-09-07")
    _create_journal(client=api_server, token=token, type="misc", date="2026-09-08")

    both = api_server.get(
        "/api/v1/productivity/journals?type=daily&type=weekly",
        headers=_auth(token),
    )
    one = api_server.get("/api/v1/productivity/journals?type=daily", headers=_auth(token))

    assert both.status_code == 200
    assert {item["type"] for item in both.json()["items"]} == {"daily", "weekly"}
    assert both.json()["total"] == 2
    assert one.status_code == 200
    assert one.json()["total"] == 1


def test_an_unknown_journal_type_is_a_400(api_server: TestClient) -> None:
    """An unknown type value is refused, not ignored."""
    token = _login(api_server)

    response = api_server.get("/api/v1/productivity/journals?type=nonsense", headers=_auth(token))

    assert response.status_code == 400


def test_an_unknown_parameter_is_ignored(api_server: TestClient) -> None:
    """The extension sends parameters the API does not implement."""
    token = _login(api_server)

    response = api_server.get(
        "/api/v1/productivity/tasks?include_completed=true&query_logic=and",
        headers=_auth(token),
    )

    assert response.status_code == 200


def test_the_resolver_prefers_the_canonical_names() -> None:
    params = CollectionParams(q="needle", search_query="other", sort=("priority:desc",))

    query = resolve_collection(params, allowed_sort_fields=TASK_SORT_FIELDS)

    assert query.q == "needle"
    assert [level.field for level in query.sort] == ["priority"]


# ---------------------------------------------------------------------------
# Convention P: the patch convention
# ---------------------------------------------------------------------------


def test_every_patch_body_model_is_a_patch_body() -> None:
    for _path, model in PATCH_MODELS:
        assert issubclass(model, PatchBody), model
        assert model.model_config.get("extra") == "forbid", model


def test_the_user_config_patch_forbids_an_unknown_section(api_server: TestClient) -> None:
    """The document patch is checked by the settings facade's registry.

    The user-config body is the one patch body that is not a
    ``PatchBody``: its fields are checked against the settings
    facade's registry, which knows which field may be cleared. The
    rules are the convention's all the same.
    """
    assert UserConfigPatch.model_config.get("extra") == "forbid"

    token = _login(api_server)
    response = api_server.patch(
        "/api/v1/user-config",
        json={"nope": {"key": 1}},
        headers=_auth(token),
    )

    assert response.status_code == 422


def test_no_request_model_declares_a_clear_flag() -> None:
    """The retired spelling cannot come back quietly."""
    document = app.openapi()
    for schema_name, schema in document["components"]["schemas"].items():
        for field_name in schema.get("properties", {}):
            assert not field_name.startswith("clear_"), f"{schema_name}.{field_name}"


def test_apply_patch_reads_absent_null_and_value() -> None:
    values, cleared = apply_patch(
        {"title": "new", "description": None},
        clearable=frozenset({"description"}),
        known=frozenset({"title", "description"}),
    )

    assert values == {"title": "new", "description": None}
    assert cleared == ["description"]


def test_apply_patch_rejects_an_unknown_key() -> None:
    with pytest.raises(HTTPException) as excinfo:
        apply_patch({"nope": 1}, known=frozenset({"title"}))

    assert excinfo.value.status_code == 422


def test_apply_patch_rejects_a_null_for_a_field_that_cannot_be_empty() -> None:
    with pytest.raises(HTTPException) as excinfo:
        apply_patch({"title": None}, clearable=frozenset(), known=frozenset({"title"}))

    assert excinfo.value.status_code == 422


def test_merge_patch_merges_a_nested_object() -> None:
    current = {"ntfy": {"url": "http://p3:8092", "topic": "genesis"}}

    merged, cleared = merge_patch(current, {"ntfy": {"topic": None}}, clearable=frozenset({"ntfy.topic"}))

    assert merged["ntfy"]["url"] == "http://p3:8092"
    assert merged["ntfy"]["topic"] is None
    assert cleared == ["ntfy.topic"]


def test_every_patch_endpoint_states_the_patch_rules() -> None:
    """The shared patch text reaches the OpenAPI document.

    The regression this pins: a placeholder written in a docstring is
    not interpolated by the framework, so the document shipped the
    placeholder instead of the rules.
    """
    document = app.openapi()
    for path, _model in PATCH_MODELS:
        description = document["paths"][path]["patch"].get("description") or ""

        assert "{" not in description, path
        assert "absent" in description, path
        assert "null" in description, path
        assert "422" in description, path


def test_a_patch_that_omits_a_field_leaves_it_alone(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(client=api_server, token=token, description="Keep me")

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"title": "New title"},
        headers=_auth(token),
    )

    assert patched.status_code == 200, patched.text
    assert patched.json()["title"] == "New title"
    assert patched.json()["description"] == "Keep me"


def test_a_patch_that_sends_null_clears_the_field(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(client=api_server, token=token, description="Clear me")

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"description": None},
        headers=_auth(token),
    )

    assert patched.status_code == 200, patched.text
    assert patched.json()["description"] is None


def test_a_patch_with_an_unknown_key_is_a_422(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(client=api_server, token=token)

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"nope": 1},
        headers=_auth(token),
    )

    assert patched.status_code == 422


def test_a_null_for_a_field_that_cannot_be_empty_is_a_422(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(client=api_server, token=token)

    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"title": None},
        headers=_auth(token),
    )

    assert patched.status_code == 422


def test_the_project_patch_clears_a_field(api_server: TestClient) -> None:
    token = _login(api_server)
    project = _create_project(client=api_server, token=token, description="Clear me")

    patched = api_server.patch(
        f"/api/v1/productivity/projects/{project['uid']}",
        json={"description": None},
        headers=_auth(token),
    )

    assert patched.status_code == 200, patched.text
    assert patched.json()["description"] is None


def test_the_contact_patch_clears_a_field(api_server: TestClient) -> None:
    token = _login(api_server)
    contact = _create_contact(client=api_server, token=token, organization="ACME")

    patched = api_server.patch(
        f"/api/v1/productivity/contacts/{contact['uid']}",
        json={"organization": None},
        headers=_auth(token),
    )

    assert patched.status_code == 200, patched.text
    assert patched.json()["organization"] is None


def test_the_journal_patch_clears_a_field(api_server: TestClient) -> None:
    token = _login(api_server)
    entry = _create_journal(client=api_server, token=token, title="A title")

    patched = api_server.patch(
        f"/api/v1/productivity/journals/{entry['uid']}",
        json={"title": None},
        headers=_auth(token),
    )

    assert patched.status_code == 200, patched.text
    assert patched.json()["title"] is None


def test_the_game_stat_patch_follows_the_convention(api_server: TestClient) -> None:
    """The stat patch is a field patch, like every other one."""
    token = _login(api_server)

    unknown = api_server.patch(
        "/api/v1/game/stats/discipline",
        json={"nope": "x"},
        headers=_auth(token),
    )
    assert unknown.status_code == 422

    # The name cannot be cleared: a stat without a name has nothing
    # to show.
    cleared = api_server.patch(
        "/api/v1/game/stats/discipline",
        json={"name": None},
        headers=_auth(token),
    )
    assert cleared.status_code == 422


def test_the_extension_body_shapes_are_pinned(api_server: TestClient) -> None:
    """The bodies the patched extension sends mean what they say."""
    token = _login(api_server)
    project = _create_project(client=api_server, token=token)
    task = _create_task(client=api_server, token=token, description="Keep me", project_id=project["uid"])

    # A body that omits the fields leaves them alone.
    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"title": "new"},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["description"] == "Keep me"
    assert patched.json()["project_id"] == project["uid"]

    # A body that sends the null unassigns the project.
    patched = api_server.patch(
        f"/api/v1/productivity/tasks/{task['uid']}",
        json={"project_id": None},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["project_id"] is None
    assert patched.json()["description"] == "Keep me"


def test_the_batch_route_answers_with_the_batch_envelope(api_server: TestClient) -> None:
    token = _login(api_server)
    first = _create_task(client=api_server, token=token, title="One")
    second = _create_task(client=api_server, token=token, title="Two")

    response = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={"items": [{"uid": first["uid"], "title": "One patched"}, {"uid": second["uid"], "title": "Two patched"}]},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"items", "errors"}
    assert [item["title"] for item in body["items"]] == ["One patched", "Two patched"]


def test_the_batch_route_clears_a_field(api_server: TestClient) -> None:
    token = _login(api_server)
    task = _create_task(client=api_server, token=token, description="Clear me")

    response = api_server.patch(
        "/api/v1/productivity/tasks/batch",
        json={"items": [{"uid": task["uid"], "description": None}]},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    assert response.json()["items"][0]["description"] is None


def test_the_batch_delete_route_reaches_the_batch_handler(api_server: TestClient) -> None:
    """The literal path must not be read as the uid of a task.

    FastAPI matches the routes in declaration order, so a
    ``DELETE /tasks/batch`` declared after ``DELETE /tasks/{uid}``
    would be a delete of the task whose uid is the literal string
    "batch" (ADR-038, the route-ordering rule).
    """
    token = _login(api_server)
    task = _create_task(client=api_server, token=token, title="Doomed")

    response = api_server.request(
        "DELETE",
        "/api/v1/productivity/tasks/batch",
        json={"uids": [task["uid"]]},
        headers=_auth(token),
    )

    # The batch route answers with its own status, not with the 404
    # of a task whose uid is "batch".
    assert response.status_code == 204, response.text
    assert api_server.get(f"/api/v1/productivity/tasks/{task['uid']}", headers=_auth(token)).status_code == 404
    assert api_server.get("/api/v1/productivity/tasks/batch", headers=_auth(token)).status_code == 404


def test_the_batch_delete_route_is_declared_before_the_uid_route() -> None:
    """The declaration order is the guarantee; the test pins it."""
    from genesis.api.routers.productivity import router as productivity_router

    paths = [
        route.path
        for route in productivity_router.routes
        if isinstance(route, APIRoute)
        and "DELETE" in (route.methods or set())
        and route.path.startswith("/productivity/tasks")
    ]
    assert "/productivity/tasks/batch" in paths
    assert paths.index("/productivity/tasks/batch") < paths.index("/productivity/tasks/{uid}")


def test_the_project_batch_route_is_declared_before_the_uid_route() -> None:
    """The declaration order is the guarantee; the test pins it."""
    from genesis.api.routers.productivity import router as productivity_router

    paths = [
        route.path
        for route in productivity_router.routes
        if isinstance(route, APIRoute)
        and "PATCH" in (route.methods or set())
        and route.path.startswith("/productivity/projects")
    ]
    assert "/productivity/projects/batch" in paths
    assert paths.index("/productivity/projects/batch") < paths.index("/productivity/projects/{uid}")


def test_the_project_batch_route_follows_the_patch_convention(api_server: TestClient) -> None:
    """The batch route patches like every other patch route."""
    token = _login(api_server)
    project = _create_project(client=api_server, token=token, description="Keep me")

    # A body that omits a field leaves it alone.
    patched = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={"items": [{"uid": project["uid"], "name": "Renamed"}]},
        headers=_auth(token),
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["items"][0]["name"] == "Renamed"
    assert patched.json()["items"][0]["description"] == "Keep me"

    # An explicit null clears the field.
    cleared = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={"items": [{"uid": project["uid"], "description": None}]},
        headers=_auth(token),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["items"][0]["description"] is None

    # An unknown key is a 422.
    unknown = api_server.patch(
        "/api/v1/productivity/projects/batch",
        json={"items": [{"uid": project["uid"], "nope": 1}]},
        headers=_auth(token),
    )
    assert unknown.status_code == 422


def test_the_journal_period_route_reaches_the_period_handler(api_server: TestClient) -> None:
    """The literal path must not be read as the uid of an entry.

    FastAPI matches the routes in declaration order, so a
    ``GET /journals/period`` declared after ``GET /journals/{uid}``
    would be a read of the entry whose uid is the literal string
    "period" (ADR-038, the route-ordering rule).
    """
    token = _login(api_server)
    created = _create_journal(client=api_server, token=token, type="daily", date="2026-09-05")

    response = api_server.get(
        "/api/v1/productivity/journals/period",
        params={"type": "daily", "date": "2026-09-05"},
        headers=_auth(token),
    )

    # The period route answers with the entry it owns, not with the
    # 404 of an entry whose uid is "period".
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["entry"]["uid"] == created["uid"]
    assert body["reference_date"] == "2026-09-05"

    # The uid route still reads the entry.
    direct = api_server.get(f"/api/v1/productivity/journals/{created['uid']}", headers=_auth(token))
    assert direct.status_code == 200, direct.text
    assert direct.json()["uid"] == created["uid"]


def test_the_journal_period_route_answers_with_no_entry_for_an_empty_period(api_server: TestClient) -> None:
    """A period without an entry answers 200 with a null entry."""
    token = _login(api_server)

    response = api_server.get(
        "/api/v1/productivity/journals/period",
        params={"type": "daily", "date": "2026-09-06"},
        headers=_auth(token),
    )

    assert response.status_code == 200, response.text
    assert response.json()["entry"] is None


def test_the_journal_period_route_is_declared_before_the_uid_route() -> None:
    """The declaration order is the guarantee; the test pins it."""
    from genesis.api.routers.productivity import router as productivity_router

    paths = [
        route.path
        for route in productivity_router.routes
        if isinstance(route, APIRoute)
        and "GET" in (route.methods or set())
        and route.path.startswith("/productivity/journals")
    ]
    assert "/productivity/journals/period" in paths
    assert paths.index("/productivity/journals/period") < paths.index("/productivity/journals/{uid}")


def test_the_time_log_active_route_reaches_the_active_handler(api_server: TestClient) -> None:
    """The literal path must not be read as the uid of a session.

    FastAPI matches the routes in declaration order, so a
    ``GET /time_log/active`` declared after ``GET /time_log/{uid}``
    would be a read of the session whose uid is the literal string
    "active" (ADR-038, the route-ordering rule).
    """
    token = _login(api_server)
    started = api_server.post(
        "/api/v1/productivity/time_log",
        json={"label": "running", "mode": "countup"},
        headers=_auth(token),
    )
    assert started.status_code == 201, started.text

    response = api_server.get("/api/v1/productivity/time_log/active", headers=_auth(token))

    # The active route answers with its own shape, not with the 404
    # of a session whose uid is "active".
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"sessions", "count"}
    assert body["count"] == 1
    assert body["sessions"][0]["uid"] == started.json()["uid"]

    # The uid route still reads the session.
    direct = api_server.get(f"/api/v1/productivity/time_log/{started.json()['uid']}", headers=_auth(token))
    assert direct.status_code == 200, direct.text
    assert direct.json()["uid"] == started.json()["uid"]


def test_the_time_log_active_route_is_declared_before_the_uid_route() -> None:
    """The declaration order is the guarantee; the test pins it."""
    from genesis.api.routers.productivity import router as productivity_router

    paths = [
        route.path
        for route in productivity_router.routes
        if isinstance(route, APIRoute)
        and "GET" in (route.methods or set())
        and route.path.startswith("/productivity/time_log")
    ]
    assert "/productivity/time_log/active" in paths
    assert paths.index("/productivity/time_log/active") < paths.index("/productivity/time_log/{uid}")
