"""Import a genesis backup zip into a running dev instance.

Imports a backup zip from a path given as an argument. Never
hardcodes the zip path or any data: the operator supplies the zip,
the dev home, and the API address.

The restore is destructive (ADR-024). The archive's manifest
username must match the signed-in account, so this script:

1. Reads the manifest from the zip (read-only) and takes the
   archive's username from it.
2. Creates that account in the dev home, if it does not exist yet.
   The password is only used for the htpasswd entry; the script
   authenticates with a session cookie minted by the repo's own
   signing code, exactly as ``make dev-cookie`` does.
3. POSTs the zip to ``/api/v1/backup/restore`` as a multipart
   upload, with the cookie and a matching ``Origin`` header (the
   CSRF check requires both for cookie-authenticated mutations).
   The restore takes its own pre-restore safety snapshot first
   (ADR-024); this script does not duplicate that.

Only the dev home's XDG directories are touched. The script refuses
to run against a home without the ``DEV-INSTANCE`` marker, and
refuses to write anything into the source zip.

Usage::

    uv run python scripts/import_backup.py <backup.zip> [--home .dev/home] [--api http://127.0.0.1:8770]

The dev instance must already be running (``make dev-up``) on the
given API port.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_HOME = REPO_ROOT / ".dev" / "home"
MARKER = "DEV-INSTANCE"
"""The file that marks a directory as a dev home (see scripts/dev_seed.py)."""


def manifest_username(zip_path: Path) -> str:
    """Return the username declared in the zip's MANIFEST.json."""
    with zipfile.ZipFile(zip_path) as zf:
        raw = json.loads(zf.read("MANIFEST.json").decode("utf-8"))
    return str(raw["username"])


def require_dev_home(home: Path) -> None:
    """Refuse to write into a directory without the dev marker."""
    if not (home / MARKER).exists():
        raise SystemExit(
            f"{home} is not a dev home (no {MARKER} in it). "
            "Start the dev instance with `make dev-up` first."
        )


def ensure_account(home: Path, username: str) -> None:
    """Create the account in the dev home, if it does not exist yet.

    The XDG environment is pointed at the dev home before genesis
    reads it, so the users table and the Radicale htpasswd land
    inside the dev home only. A fresh account is fine for restore:
    ``import_from_bytes`` wipes and replaces its (empty) subtrees.
    """
    for key, value in {
        "XDG_DATA_HOME": str(home / "share"),
        "XDG_STATE_HOME": str(home / "state"),
        "XDG_CONFIG_HOME": str(home / "config"),
    }.items():
        os.environ[key] = value

    from genesis.users.store import UserStore, create_user

    if username in UserStore().list():
        print(f"  account {username!r} already exists")
        return
    create_user(username, "dev_password")
    print(f"  created account {username!r} in the dev home")


def mint_cookie(home: Path, username: str) -> str:
    """Mint a session cookie for ``username`` with the repo's signing code."""
    os.environ["XDG_DATA_HOME"] = str(home / "share")
    from genesis.session.cookie import sign_session

    return sign_session(username)


def restore(zip_path: Path, *, api: str, cookie: str) -> dict:
    """Upload the zip to the restore route and return its report."""
    boundary = "----import-backup-boundary"
    body = b"".join(
        [
            f"--{boundary}\r\n".encode(),
            b'Content-Disposition: form-data; name="file"; filename="genesis-backup.zip"\r\n',
            b"Content-Type: application/zip\r\n\r\n",
            zip_path.read_bytes(),
            f"\r\n--{boundary}--\r\n".encode(),
        ]
    )
    request = urllib.request.Request(
        f"{api}/api/v1/backup/restore",
        data=body,
        method="POST",
        headers={
            "Cookie": f"genesis_session={cookie}",
            # The CSRF check (src/genesis/api/csrf.py) requires an
            # Origin whose host matches the Host header.
            "Origin": api,
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=600) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise SystemExit(
            f"restore failed: HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}"
        ) from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip_path", help="the backup zip to import")
    parser.add_argument("--home", default=str(DEFAULT_HOME), help="the dev home (default: %(default)s)")
    parser.add_argument("--api", default="http://127.0.0.1:8770", help="the dev API base URL")
    args = parser.parse_args()

    zip_path = Path(args.zip_path).resolve()
    home = Path(args.home).resolve()
    if not zip_path.is_file():
        raise SystemExit(f"no such file: {zip_path}")
    require_dev_home(home)

    username = manifest_username(zip_path)
    print(f"  archive belongs to {username!r}")
    ensure_account(home, username)
    cookie = mint_cookie(home, username)
    report = restore(zip_path, api=args.api, cookie=cookie)
    print("  restored:")
    for key in ("projects", "tasks", "events", "time_log", "journal", "contacts"):
        print(f"    {key}: {report.get(key)}")
    if report.get("safety_backup"):
        print(f"    safety backup: {report['safety_backup']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
