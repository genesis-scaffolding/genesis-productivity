"""FastAPI application for the agent-facing productivity API.

Wires up CORS, the auth router, and the productivity router under a
single ``app`` instance, and serves the built SPA from the same origin
(ADR-037). Every route the API owns lives under ``/api/v1``, except
the liveness probe ``/health``, which stays at the root so the
deployment's container health check keeps working.

``genesis.api.cli`` runs this with ``uvicorn``.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .auth import router as auth_router
from .csrf import csrf_dependencies
from .paths import API_PREFIX
from .routers.backup import router as backup_router
from .routers.contacts import router as contacts_router
from .routers.game import router as game_router
from .routers.productivity import router as productivity_router
from .routers.profile import router as profile_router
from .routers.user_config import router as user_config_router
from .static import register_backgrounds, register_music, register_spa

logger = logging.getLogger(__name__)


def create_app() -> FastAPI:
    app = FastAPI(
        title="Genesis Productivity API",
        description=(
            "REST API for the genesis productivity system. Authentication: OAuth2 password grant with bearer tokens. "
            "Every route lives under /api/v1; the liveness probe /health is the one unversioned path."
        ),
        version="0.1.0",
        openapi_url=f"{API_PREFIX}/openapi.json",
        docs_url=f"{API_PREFIX}/docs",
        redoc_url=f"{API_PREFIX}/redoc",
    )

    # Loopback-only CORS in v1 — the Streamlit frontend talks to
    # Facade directly, so this only matters for the agent extension.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost",
            "http://127.0.0.1",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:8765",
            "http://127.0.0.1:8765",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        """The liveness probe.

        The one unversioned path of the API: it is an infrastructure
        endpoint read by the container health check and by the ingress
        probe, not part of the resource contract (ADR-037 section 3a).
        """
        return {"status": "online"}

    # The auth router carries no CSRF dependency, and that is the
    # exclusion the check needs: the CLI's token routes are not a
    # browser's requests (the CLI sends no ``Origin`` and does not
    # ride on the cookie either), and the session routes establish and
    # drop the credential rather than use an ambient one
    # (ADR-037 section 3a).
    app.include_router(auth_router, prefix=API_PREFIX)
    app.include_router(productivity_router, prefix=API_PREFIX, dependencies=csrf_dependencies())
    app.include_router(profile_router, prefix=API_PREFIX, dependencies=csrf_dependencies())
    app.include_router(game_router, prefix=API_PREFIX, dependencies=csrf_dependencies())
    app.include_router(contacts_router, prefix=API_PREFIX, dependencies=csrf_dependencies())
    app.include_router(user_config_router, prefix=API_PREFIX, dependencies=csrf_dependencies())
    app.include_router(backup_router, prefix=API_PREFIX, dependencies=csrf_dependencies())

    # The app's own background images are a static mount of their
    # own, like the built bundle's assets (ADR-045).
    register_backgrounds(app)

    # The app's own music tracks are a static mount of their own, the
    # way the images are (ADR-048).
    register_music(app)

    # The SPA mount goes last: it is a catch-all, so a router registered
    # after it would be shadowed (ADR-037 section 3).
    register_spa(app)

    return app


app = create_app()
