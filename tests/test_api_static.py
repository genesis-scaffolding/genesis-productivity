"""The SPA mount, the client-side route fallback and the CSP.

The contract: the browser's page requests get the shell, the API's own
paths get JSON, and every response carries the policy.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from genesis.api.app import create_app
from genesis.api.static import (
    API_PREFIXES,
    CONTENT_SECURITY_POLICY,
    register_backgrounds,
    register_music,
    register_spa,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
ROUTER_SOURCE = REPO_ROOT / "webui" / "src" / "router.tsx"


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    """A built bundle with one asset and one shell."""
    build = tmp_path / "dist"
    (build / "assets").mkdir(parents=True)
    (build / "index.html").write_text("<!doctype html><title>shell</title>", encoding="utf-8")
    (build / "assets" / "app.js").write_text("console.log(1);", encoding="utf-8")
    return build


@pytest.fixture
def client(dist: Path) -> TestClient:
    app = FastAPI()

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "online"}

    register_spa(app, dist_dir=dist)
    return TestClient(app)


def test_the_root_serves_the_shell(client: TestClient) -> None:
    response = client.get("/")

    assert response.status_code == 200
    assert "shell" in response.text


def test_a_client_route_falls_back_to_the_shell(client: TestClient) -> None:
    response = client.get("/tasks/t-abc123")

    assert response.status_code == 200
    assert "shell" in response.text


def test_an_asset_is_served_as_it_is(client: TestClient) -> None:
    response = client.get("/assets/app.js")

    assert response.status_code == 200
    assert "console.log" in response.text


def test_an_unknown_api_path_answers_json(client: TestClient) -> None:
    response = client.get("/api/v1/productivity/nope")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    assert response.json() == {"detail": "Not Found"}


@pytest.mark.parametrize("prefix", API_PREFIXES)
def test_every_api_prefix_answers_json(client: TestClient, prefix: str) -> None:
    response = client.get(f"{prefix}/nope")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")


def test_the_health_route_is_not_shadowed(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "online"}


def test_every_response_carries_the_policy(client: TestClient) -> None:
    for path in ("/", "/health", "/tasks/t-abc123", "/api/v1/productivity/nope"):
        response = client.get(path)
        assert response.headers["content-security-policy"] == CONTENT_SECURITY_POLICY


def test_the_policy_forbids_inline_scripts() -> None:
    script_src = CONTENT_SECURITY_POLICY.split("script-src")[1].split(";")[0]
    style_src = CONTENT_SECURITY_POLICY.split("style-src")[1].split(";")[0]

    # The app's own scripts only, plus the YouTube IFrame Player API
    # and its asset host (ADR-053). Inline scripts stay forbidden.
    assert script_src.strip() == "'self' https://www.youtube.com https://s.ytimg.com"
    assert "unsafe-inline" in style_src
    assert "'unsafe-eval'" not in CONTENT_SECURITY_POLICY


def test_the_policy_allows_the_youtube_frames_and_scripts() -> None:
    """The YouTube music relaxation (ADR-053), pinned.

    The focus overlay's music can be a YouTube video: the IFrame
    Player API script loads from ``www.youtube.com`` (which loads its
    own assets from ``s.ytimg.com``), and the player's embed iframe
    lives on ``www.youtube.com`` or ``www.youtube-nocookie.com``.
    These are the only third-party origins the policy allows beyond
    the blanket ``img-src`` of ADR-044.
    """
    frame_src = CONTENT_SECURITY_POLICY.split("frame-src")[1].split(";")[0]

    assert frame_src.strip() == "https://www.youtube.com https://www.youtube-nocookie.com"


def test_the_policy_allows_an_arbitrary_origin_image() -> None:
    """The one relaxation of the policy (ADR-044), pinned.

    The fullscreen focus overlay draws a user-chosen image whose
    origin is unknowable, so ``img-src`` carries a blanket origin.
    An image cannot read the page it is drawn on; the relaxation is
    this one directive, and it is the only origin the policy allows
    beyond ``'self'`` and ``data:``.
    """
    img_src = CONTENT_SECURITY_POLICY.split("img-src")[1].split(";")[0]

    assert img_src.strip() == "'self' data: *"


def test_the_real_app_carries_the_policy() -> None:
    with TestClient(create_app()) as client:
        response = client.get("/health")

    assert response.headers["content-security-policy"] == CONTENT_SECURITY_POLICY


# ---------------------------------------------------------------------------
# The background mount (ADR-045)
# ---------------------------------------------------------------------------


def test_the_background_mount_serves_an_image(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The app's own backgrounds are a static resource of the app's own."""
    images = tmp_path / "backgrounds"
    images.mkdir()
    (images / "default.gif").write_bytes(b"GIF89a\x01\x00\x01\x00\x00\x00\x00;")
    monkeypatch.setenv("GENESIS_BACKGROUNDS_DIR", str(images))

    app = FastAPI()
    register_backgrounds(app)
    client = TestClient(app)

    response = client.get("/backgrounds/default.gif")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/gif"


def test_the_background_mount_is_not_shadowed_by_the_spa(dist: Path) -> None:
    """The mount comes first, so the SPA's catch-all never answers for it."""
    app = FastAPI()
    register_backgrounds(app)
    register_spa(app, dist_dir=dist)
    client = TestClient(app)

    response = client.get("/backgrounds/nope.gif")

    assert response.status_code == 404
    assert "shell" not in response.text


def test_the_spa_shell_still_serves_with_the_background_mount_first(dist: Path) -> None:
    """The mount does not take the shell's place."""
    app = FastAPI()
    register_backgrounds(app)
    register_spa(app, dist_dir=dist)
    client = TestClient(app)

    response = client.get("/")

    assert response.status_code == 200
    assert "shell" in response.text


def test_a_missing_backgrounds_directory_answers_404(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A deployment without the images answers 404, not a 500.

    The overlay falls back to the gradient for a missing image; a
    missing *directory* must not turn a wallpaper into a page error.
    """
    monkeypatch.setenv("GENESIS_BACKGROUNDS_DIR", str(tmp_path / "not-there"))

    app = FastAPI()
    register_backgrounds(app)
    client = TestClient(app)

    response = client.get("/backgrounds/default.gif")

    assert response.status_code == 404


def test_the_real_app_carries_the_policy_on_a_background() -> None:
    with TestClient(create_app()) as client:
        response = client.get("/backgrounds/nope.gif")

    assert response.status_code == 404
    assert response.headers["content-security-policy"] == CONTENT_SECURITY_POLICY


# ---------------------------------------------------------------------------
# The music mount (ADR-049)
# ---------------------------------------------------------------------------


def test_the_music_mount_serves_a_track(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The app's own tracks are a static resource of the app's own."""
    music = tmp_path / "music"
    music.mkdir()
    (music / "night-hum.mp3").write_bytes(b"ID3\x03\x00\x00\x00")
    monkeypatch.setenv("GENESIS_MUSIC_DIR", str(music))

    app = FastAPI()
    register_music(app)
    client = TestClient(app)

    response = client.get("/music/night-hum.mp3")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("audio/mpeg")


def test_the_music_mount_is_not_shadowed_by_the_spa(dist: Path) -> None:
    """The mount comes first, so the SPA's catch-all never answers for it."""
    app = FastAPI()
    register_music(app)
    register_spa(app, dist_dir=dist)
    client = TestClient(app)

    response = client.get("/music/nope.mp3")

    assert response.status_code == 404
    assert "shell" not in response.text


def test_a_missing_music_directory_answers_404(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A deployment without the tracks answers 404, not a 500.

    A missing track is a silent overlay, not a page error.
    """
    monkeypatch.setenv("GENESIS_MUSIC_DIR", str(tmp_path / "not-there"))

    app = FastAPI()
    register_music(app)
    client = TestClient(app)

    response = client.get("/music/night-hum.mp3")

    assert response.status_code == 404


def test_the_policy_rides_on_a_music_response(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every response the app serves carries the policy, the track too."""
    music = tmp_path / "music"
    music.mkdir()
    (music / "night-hum.mp3").write_bytes(b"ID3\x03\x00\x00\x00")
    monkeypatch.setenv("GENESIS_MUSIC_DIR", str(music))

    with TestClient(create_app()) as client:
        response = client.get("/music/night-hum.mp3")

    assert response.status_code == 200
    assert response.headers["content-security-policy"] == CONTENT_SECURITY_POLICY


def test_the_policy_keeps_the_media_of_the_apps_own_origin() -> None:
    """The bundled tracks need no relaxation of the policy.

    There is no ``media-src``, so ``default-src 'self'`` governs
    the media: a track of the app's own origin loads and a remote one
    does not. A relaxation is a deliberate act, and this pins it.
    """
    assert "media-src" not in CONTENT_SECURITY_POLICY
    default_src = CONTENT_SECURITY_POLICY.split("default-src")[1].split(";")[0]
    assert default_src.strip() == "'self'"


def test_the_spa_routes_do_not_collide_with_the_api_paths() -> None:
    """The SPA's own paths and the API's own paths do not meet."""
    source = ROUTER_SOURCE.read_text(encoding="utf-8")
    spa_paths = set(re.findall(r'path:\s*"([^"]*)"', source))
    api_paths = set(create_app().openapi()["paths"])

    assert spa_paths, "the router table was not found"
    for path in spa_paths:
        assert not any(path.startswith(prefix) for prefix in API_PREFIXES), path
        for api_path in api_paths:
            assert not path.startswith(api_path), path
