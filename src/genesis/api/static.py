"""The SPA's static mount, the client-side route fallback and the CSP.

The SPA is served from the API's origin (ADR-037 section 3), so the
FastAPI process owns the built bundle in ``webui/dist``. The mount is
registered **last**, after every router, so it can never shadow an API
route.

Four things live here:

- the asset mount and the shell, for the browser's page requests;
- the JSON 404 for the API's own path prefixes, so a mistyped API call
  never gets the SPA shell back;
- the Content-Security-Policy, which every response the app serves
  carries (ADR-037 section 3);
- the mount of the app's own background images (ADR-045);
- the mount of the app's own music tracks (ADR-049).

The API's prefixes are the ones the API serves today: every route of
the API lives under the version prefix ``/api/v1`` (ADR-037), and
``/health`` is a real route that needs no entry here.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Receive, Scope, Send

from ..assets import BACKGROUNDS_URL_PREFIX, MUSIC_URL_PREFIX, backgrounds_dir, music_dir

# The policy of ADR-037 section 3, with the one relaxation ADR-044
# records and the two ADR-053 adds. ``script-src`` allows the YouTube
# IFrame Player API (ADR-053): the focus overlay's music can be a
# YouTube video, and the API script loads from ``www.youtube.com``,
# which in turn loads its own assets from ``s.ytimg.com``. Inline
# scripts stay forbidden. ``frame-src`` allows the player's embed
# iframe, on ``www.youtube.com`` (the nocookie host is allowed so the
# embed source can move there without another ADR). ``img-src``
# allows any origin (ADR-044): the fullscreen focus overlay draws a
# user-chosen image whose origin is unknowable, so an allowlist is
# not possible. An image cannot read the page it is drawn on.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self' https://www.youtube.com https://s.ytimg.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: *; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com; "
    "frame-ancestors 'none'"
)

# The path prefixes the API owns. A request under one of them is an API
# request, so it answers JSON, never the SPA shell. The API's routes
# live under the version prefix (ADR-037); ``/health`` is a real route
# and needs no entry here.
API_PREFIXES: tuple[str, ...] = ("/api/v1",)

# The environment override for the built bundle's location.
DIST_ENV_VAR = "GENESIS_WEBUI_DIST"


def default_dist_dir() -> Path:
    """Where the built SPA lives.

    The environment variable wins. Otherwise the bundle is looked for at
    the repository root (``webui/dist``), which is where the build puts
    it and where the container image copies it.
    """
    override = os.environ.get(DIST_ENV_VAR)
    if override:
        return Path(override).expanduser()

    package_root = Path(__file__).resolve().parents[3]
    candidates = [package_root / "webui" / "dist", Path.cwd() / "webui" / "dist"]
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return candidates[0]


class ContentSecurityPolicyMiddleware:
    """Sets the CSP header on every response the app serves."""

    def __init__(self, app: ASGIApp, policy: str = CONTENT_SECURITY_POLICY) -> None:
        self.app = app
        self.policy = policy

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_policy(message: Any) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["content-security-policy"] = self.policy
            await send(message)

        await self.app(scope, receive, send_with_policy)


def is_api_path(path: str) -> bool:
    """True when the path belongs to the API and not to the SPA."""
    return any(path == prefix or path.startswith(f"{prefix}/") for prefix in API_PREFIXES)


class OptionalStaticFiles(StaticFiles):
    """A static mount that answers 404 when its directory is missing.

    The app serves its background images from a directory that may
    not be there: a deployment without the images, or an operator who
    points ``GENESIS_BACKGROUNDS_DIR`` at a directory that is not
    there yet. The mount then answers 404, and the overlay falls
    back to the gradient, which is what the chain's last step is for
    (ADR-045). A 500 would be a page error for a wallpaper.
    """

    async def check_config(self) -> None:
        """Accept a missing directory: the lookup answers 404 for it."""
        return


def register_backgrounds(app: FastAPI) -> None:
    """Mount the app's own background images.

    The images the fullscreen focus overlay draws are static
    resources of the app's own (ADR-045). The mount has the same
    shape as the ``/assets`` mount that serves the built bundle, and
    it is registered before the SPA's catch-all, so the shell can
    never shadow it.
    """
    app.mount(
        BACKGROUNDS_URL_PREFIX,
        OptionalStaticFiles(directory=backgrounds_dir(), check_dir=False),
        name="backgrounds",
    )


def register_music(app: FastAPI) -> None:
    """Mount the app's own music tracks.

    The tracks the fullscreen focus overlay loops are static
    resources of the app's own (ADR-049). The mount has the same
    shape as the ``/backgrounds`` mount, and it is registered before
    the SPA's catch-all, so the shell can never shadow it.
    """
    app.mount(
        MUSIC_URL_PREFIX,
        OptionalStaticFiles(directory=music_dir(), check_dir=False),
        name="music",
    )


def register_spa(app: FastAPI, dist_dir: Path | None = None) -> None:
    """Register the CSP, the asset mount and the SPA fallback.

    Call it after every router is included: the fallback is a catch-all,
    so a route registered after it would be shadowed.
    """
    dist = (dist_dir or default_dist_dir()).resolve()
    index = dist / "index.html"
    assets = dist / "assets"

    app.add_middleware(ContentSecurityPolicyMiddleware)

    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=assets), name="spa-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str) -> FileResponse:
        # The path converter hands the path over without its leading slash.
        path = f"/{full_path.lstrip('/')}"

        if is_api_path(path):
            raise HTTPException(status_code=404, detail="Not Found")

        if not index.is_file():
            raise HTTPException(
                status_code=404,
                detail="The web UI is not built. Run `make webui-build` and reload.",
            )

        candidate = (dist / full_path.lstrip("/")).resolve()
        if full_path and candidate.is_relative_to(dist) and candidate.is_file():
            return FileResponse(candidate)

        if Path(path).suffix:
            raise HTTPException(status_code=404, detail="Not Found")

        return FileResponse(index)
