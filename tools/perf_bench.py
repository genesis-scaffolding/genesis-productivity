"""Backend performance benchmark for the dev instance.

Hits the read endpoints the web UI fetches on load, each N times,
and reports p50, p95, mean and min wall-clock latency per endpoint.
Deterministic request set: the same URLs, in the same order, on
every run; no writes, no state changes.

Authentication: a session cookie minted with the repo's own signing
code (``genesis.session.cookie.sign_session``), the same mechanism
``make dev-cookie`` uses. The cookie is minted for the account named
by ``--user`` (default ``gentran1991``, the account the real backup
loads into; see scripts/import_backup.py).

Timing: each request opens a fresh connection and times from just
before the request is sent to when the full response body has been
read. The first call to each endpoint is a warm-up and is discarded
(the first CalDAV call pays principal discovery; later calls reuse
the cached facade, see src/genesis/api/facades.py).

Results are written as JSON to ``--out`` (default
``.dev/perf-baseline.json``) and printed as a human-readable table.
The JSON contains only timings and status codes, never response
bodies, so it is safe to keep in the working tree.

Usage::

    uv run python tools/perf_bench.py [--api http://127.0.0.1:8770] \
        [--runs 15] [--user gentran1991] [--out .dev/perf-baseline.json]

The dev instance must be running (``make dev-up``) with the data
loaded, and ``--home`` (default ``.dev/home``) must point at its
data home, so the cookie is signed with its session secret.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_HOME = REPO_ROOT / ".dev" / "home"
DEFAULT_API = "http://127.0.0.1:8770"
DEFAULT_USER = "gentran1991"
DEFAULT_OUT = REPO_ROOT / ".dev" / "perf-baseline.json"


def endpoint_set() -> list[tuple[str, str]]:
    """The deterministic request set: (name, path).

    Read endpoints only, covering every list/overview the web UI
    fetches on load (see webui/src/api/queries.ts). Paths are
    relative to the API base. ``limit`` is the collection maximum
    (500) for the list endpoints so the server does the full scan
    and parse; the statistics periods mirror the Statistics page
    (today / this-week / this-month).
    """
    return [
        ("health", "/health"),
        ("auth/me", "/api/v1/auth/me"),
        ("user-config", "/api/v1/user-config"),
        ("game/status", "/api/v1/game/status"),
        ("game/character", "/api/v1/game/character"),
        ("game/stats", "/api/v1/game/stats"),
        ("game/curve", "/api/v1/game/curve"),
        ("game/xp-events", "/api/v1/game/character/xp-events?limit=500"),
        ("projects", "/api/v1/productivity/projects?limit=500"),
        ("tasks", "/api/v1/productivity/tasks?limit=500"),
        ("tags", "/api/v1/productivity/tags?limit=500"),
        ("journals", "/api/v1/productivity/journals?limit=500"),
        ("journal-period-daily", "/api/v1/productivity/journals/period?type=daily"),
        ("journal-period-weekly", "/api/v1/productivity/journals/period?type=weekly"),
        ("journal-period-monthly", "/api/v1/productivity/journals/period?type=monthly"),
        ("time_log", "/api/v1/productivity/time_log?limit=500"),
        ("time_log-active", "/api/v1/productivity/time_log/active"),
        ("events", "/api/v1/productivity/events?limit=500"),
        ("recurrences", "/api/v1/productivity/recurrences?limit=500"),
        ("statistics-today", "/api/v1/productivity/statistics?period=today"),
        ("statistics-this-week", "/api/v1/productivity/statistics?period=this-week"),
        ("statistics-this-month", "/api/v1/productivity/statistics?period=this-month"),
        ("statistics-all-time", "/api/v1/productivity/statistics?period=all-time"),
        ("contacts", "/api/v1/productivity/contacts?limit=500"),
        ("profile-list", "/api/v1/profile"),
    ]


def mint_cookie(home: Path, user: str) -> str:
    """Mint a session cookie for ``user`` against the dev home's secret."""
    os.environ["XDG_DATA_HOME"] = str(home / "share")
    from genesis.session.cookie import sign_session

    return sign_session(user)


def timed_get(url: str, cookie: str | None) -> tuple[float, int]:
    """One GET. Returns (seconds, status code). Reads the whole body."""
    request = urllib.request.Request(url, method="GET")
    if cookie:
        request.add_header("Cookie", f"genesis_session={cookie}")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            response.read()
            return time.perf_counter() - started, response.status
    except urllib.error.HTTPError as exc:
        exc.read()
        return time.perf_counter() - started, exc.code


def percentile(samples: list[float], pct: float) -> float:
    """Nearest-rank percentile of a sorted sample list."""
    ordered = sorted(samples)
    index = max(0, min(len(ordered) - 1, int(len(ordered) * pct / 100.0) - 1 if len(ordered) * pct / 100.0 >= 1 else 0))
    return ordered[index]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default=DEFAULT_API, help="the dev API base URL")
    parser.add_argument("--home", default=str(DEFAULT_HOME), help="the dev home")
    parser.add_argument("--user", default=DEFAULT_USER, help="the account to benchmark as")
    parser.add_argument("--runs", type=int, default=15, help="timed runs per endpoint (default: 15)")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="JSON results file")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be at least 1")

    cookie = mint_cookie(Path(args.home), args.user)
    endpoints = endpoint_set()
    results: list[dict] = []
    for name, path in endpoints:
        url = args.api.rstrip("/") + path
        timed_get(url, cookie)  # warm-up, discarded
        samples: list[float] = []
        statuses: list[int] = []
        for _ in range(args.runs):
            elapsed, status = timed_get(url, cookie)
            samples.append(elapsed)
            statuses.append(status)
        results.append(
            {
                "endpoint": name,
                "path": path,
                "calls": len(samples),
                "statuses": sorted(set(statuses)),
                "min_ms": round(min(samples) * 1000, 2),
                "p50_ms": round(percentile(samples, 50) * 1000, 2),
                "p95_ms": round(percentile(samples, 95) * 1000, 2),
                "mean_ms": round(statistics.fmean(samples) * 1000, 2),
            }
        )

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"api": args.api, "user": args.user, "results": results}, indent=2) + "\n")

    header = f"{'endpoint':<28} {'calls':>5} {'min':>10} {'p50':>10} {'p95':>10} {'mean':>10}  status"
    print(header)
    print("-" * len(header))
    for row in results:
        print(
            f"{row['endpoint']:<28} {row['calls']:>5} "
            f"{row['min_ms']:>9.2f}ms {row['p50_ms']:>9.2f}ms {row['p95_ms']:>9.2f}ms {row['mean_ms']:>9.2f}ms  "
            f"{','.join(map(str, row['statuses']))}"
        )
    print(f"\nWrote {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
