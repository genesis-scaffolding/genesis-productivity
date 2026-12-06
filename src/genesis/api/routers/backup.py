"""The backup routes: ``GET /api/v1/backup``, ``POST /api/v1/backup/validate``,
``POST /api/v1/backup/restore``.

The backup archive is the user's data, not a productivity entity, so
it lives under its own prefix (ADR-037 section 2.6).

The restore is destructive. The route refuses an archive that does
not validate, and the SPA asks for the destructive acknowledgement
before it uploads one.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response

from ...backup.facade import ArchiveError
from ...core.facade import Facade
from ..auth import current_subject
from ..facades import _facade as _shared_facade

router = APIRouter(tags=["backup"])

MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
"""The biggest archive the routes accept (512 MiB)."""


def _facade(subject: str) -> Facade:
    """Return the facade of one account."""
    return _shared_facade(subject)


@router.get("/backup")
def download_backup(subject: Annotated[str, Depends(current_subject)]) -> Response:
    """Return the account's backup archive.

    The archive is a zip whose top level matches the on-disk layout
    under the data home (ADR-024). It is served as an attachment, so
    the browser downloads it rather than rendering it.
    """
    data = _facade(subject).backup.export_to_bytes()
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="genesis-backup.zip"'},
    )


@router.post("/backup/validate")
async def validate_backup(
    file: Annotated[UploadFile, File(description="The backup archive to validate.")],
    subject: Annotated[str, Depends(current_subject)],
) -> dict:
    """Validate an uploaded archive without changing anything.

    The response reports whether the archive is usable and what it
    found inside it.
    """
    data = await _read_archive(file)
    report = _facade(subject).backup.validate_archive(data)
    manifest = report.manifest
    return {
        "ok": report.ok,
        "issues": list(report.issues),
        "present_sections": sorted(report.present_sections),
        "manifest": manifest.model_dump(mode="json") if manifest is not None else None,
    }


@router.post("/backup/restore")
async def restore_backup(
    file: Annotated[UploadFile, File(description="The backup archive to restore.")],
    subject: Annotated[str, Depends(current_subject)],
) -> dict:
    """Restore the account's data from an uploaded archive.

    The restore wipes the account's Radicale and journal subtrees and
    unpacks the archive into them. The facade takes a safety snapshot
    of the current state first, so a bad restore is recoverable.
    """
    data = await _read_archive(file)
    try:
        report = _facade(subject).backup.import_from_bytes(data)
    except ArchiveError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {
        "projects": report.projects,
        "tasks": report.tasks,
        "events": report.events,
        "time_log": report.time_log,
        "journal": report.journal,
        "contacts": report.contacts,
        "safety_backup": str(report.safety_backup) if report.safety_backup else None,
    }


async def _read_archive(file: UploadFile) -> bytes:
    """Read the uploaded archive, refusing one that is too big."""
    data = await file.read()
    if len(data) > MAX_ARCHIVE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The archive is too large.",
        )
    return data
