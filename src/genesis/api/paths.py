"""The API's version prefix (ADR-037).

Every route the API serves lives under ``/api/v1``. The one exception
is the liveness probe ``/health``, which stays at the root so the
deployment's container health check keeps working.

The constant lives in its own module because both the application
and the static mount need it, and the application imports the static
mount.
"""

API_PREFIX = "/api/v1"
