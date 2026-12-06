# Genesis Productivity System

A productivity system that manages tasks, projects, calendar, contacts, and journal entries. Data is exposed for AI agents and human users.

## Data Backends

- **Tasks, Projects, Calendar**: CalDAV
- **Contacts**: CardDAV
- **Journal Entries**: Markdown files on disk

## Quick Start

```
make install-dev   # install with dev tools
make help          # see available commands
make test          # run tests
```

## The web UI

The web interface is a Vite + React SPA that lives in `webui/` and is
served by the FastAPI server from the same origin as the API
(ADR-037). It is the surface: the browser talks to the HTTP API and
to nothing else, so there is one implementation of the domain rules
and the two frontends cannot drift.

```
make webui-install   # npm ci, once
make dev             # FastAPI with reload on :8765 and vite on :5173
make prod            # build the SPA into webui/dist and serve it from FastAPI
```

In production the FastAPI server answers the page requests itself:
the built bundle is served from `webui/dist` and every route of the
SPA (`/`, `/tasks`, `/projects`, `/journal`, `/focus`, `/calendar`,
`/contacts`, `/settings`, `/profile`, `/setup`, ...) is served from
the API's own port, the same port the API answers on. The API's own
routes live under `/api/v1` and the liveness probe stays at
`/health`, so the two never collide.

The SPA never imports Python. Everything it shows comes from the HTTP
API. In development the vite dev server proxies the API's own paths
to FastAPI, so the browser sees one origin in both modes and the
session cookie rides along.

The frontend conventions (where code and state belong, the vendored
shadcn layer, the mobile-first layout and the checklist) are in
`docs/webui-frontend-conventions.md`, `docs/webui-shadcn.md`,
`docs/webui-mobile-first.md` and `docs/webui-migration.md`.

The pages are: Dashboard, Projects, Tasks, Calendar, Journal,
Contacts, Statistics, Settings, Profile, Life Story, Character and
Setup.

### The legacy Streamlit surface (frozen, deprecated)

The `src/genesis/ui/` pages are the legacy surface. They still run,
they are still served by the deployment that knows about them, and
they are **frozen**: nothing is to be added to them. Any change to
the Streamlit code is a mechanical compatibility fix that the port
requires, never an improvement. Retiring the surface is a later,
separate decision, once the SPA has been live for a while.

```
make ui            # http://127.0.0.1:3000
genesis ui --port 9000   # different port
```

### Accounts

The UI shows a login screen on first visit. Sign in with an existing
account or use the Create Account tab to add a new one. Each user
sees only their own data; switching accounts is a logout + sign-in.

Headless account management:

```
genesis user create alice          # prompts for password
genesis user list
genesis user change-password alice
genesis user delete alice
```

Data scope is per user (see ADR-010, ADR-019).

A new account is walked through a setup wizard on its first sign-in:
what Genesis Productivity is for, a bit about yourself, and then your
projects, tasks, journal entries, and contacts. The wizard owns the
session until it is finished or skipped, so no other page is
reachable while it runs. It can be run again at any time from
Settings (see ADR-032).

### Migrating an existing single-user setup

If you have live data under the legacy ``default`` user
(``~/.local/share/genesis/default/`` etc.), move it to a named
account before first login:

```
genesis user migrate-default alice
genesis user create alice
```

After the legacy migration, take one extra step to re-home the
per-user state into the shared Radicale layout
(``~/.local/share/genesis/radicale/``, ``.../journals/``, and
``.../api_secret.key``) so one Radicale serves every account:

```
genesis user migrate-shared alice
```

Run ``migrate-shared`` once per user. After all users are
migrated, restart Radicale so it picks up the merged htpasswd
(htpasswd is live-read so this is just for housekeeping) and
the freshly-written rights file.

See ADR-019 for the full story.

## Recurrent tasks

A recurrent task is a series of ordinary tasks. The current
occurrence renews itself: the next occurrence appears by itself, so
"Pay rent" no longer needs four manually cloned tasks. See ADR-033.

- **Create**: the task dialog has a "Recurring task" switch with the
  frequency, the interval, the anchor date field, and "Future
  occurrences to keep ready" (the materialized horizon, default 1).
- **Series table**: the tasks page shows a "Recurrence series" table
  under the task list. It is read-only and lists every series with
  its rule, its anchor, its start and end date, its horizon, its
  current occurrence, its next occurrence, and its status. The two
  row actions are "Edit" (the series form) and "Cancel series".
- **Series form**: the form edits the rule, the anchor, the start
  date, the optional end date, the content template, and the
  materialized horizon. Saving applies the change to the open
  occurrences of the series; the completed history is never
  rewritten.
- **Ownership**: the series owns the schedule of its occurrences
  (the assigned date, the deadline, the scheduled start and its
  duration, and the project). Those fields are read-only on an
  occurrence: a write that changes one is refused with a message
  that names the series. An occurrence owns its own title,
  description, priority, and status.
- **Cancel series**: the series table cancels a series without
  finding the original task. Every open occurrence after the current
  one is cancelled; the current occurrence and the completed history
  stay.
- **Delete**: deleting an occurrence removes it for good. The series
  keeps running and its next occurrence stays scheduled. The delete
  confirmation offers the series cancellation as an option.
- **Horizon**: the number of future occurrences kept ready can be
  changed per series. The global default for new series lives in
  `configs.yaml`:

```yaml
recurrence:
  default_materialized_future_count: 1
```

  or in the environment as
  `GENESIS__RECURRENCE__DEFAULT_MATERIALIZED_FUTURE_COUNT`. Changing
  the global default affects new series only; existing series keep
  their own count and can be resized from the series form or the API.

The API mirrors the same operations. Every route lives under the
version prefix `/api/v1`:
`POST /api/v1/productivity/tasks` with a `recurrence` object (with an
optional `end_date`),
`GET /api/v1/productivity/tasks?series_uid=...`,
`GET /api/v1/productivity/recurrences`,
`GET /api/v1/productivity/recurrences/{series_uid}`,
`PATCH /api/v1/productivity/recurrences/{series_uid}` (the series edit),
`POST /api/v1/productivity/recurrences/{series_uid}/cancel`, and
`DELETE /api/v1/productivity/tasks/{uid}?cancel_series=true`.
The liveness probe `GET /health` is the one unversioned path.

## Focus session notifications

Focus session timing (countdown auto-stop and 30-minute milestone
notifications) runs in a per-process daemon thread spawned by
the ``Facade``. As long as *some* long-lived process holds a
``Facade`` for your user, notifications fire even when every
browser tab is closed.

- ``make serve`` runs UI + API; both host a scheduler thread.
- ``make ui`` alone (Streamlit only) is enough for the
  scheduler — the daemon thread lives in the Streamlit worker
  process.
- ``genesis scheduler start`` runs the scheduler in the
  foreground for headless / systemd deployments. ``Ctrl+C`` to
  stop.

See ADR-029 for the design.

### Where the notifications go

The ntfy server URL and the topic are editable in the UI: Settings
-> Notifications. The edit is stored in ``configs.yaml`` under the
``ntfy:`` key, and it takes effect on the next notification, with
no restart. The page shows which layer owns each value:

- ``configs.yaml`` (the editable layer),
- the environment variable ``GENESIS__NTFY__URL`` /
  ``GENESIS__NTFY__TOPIC``, which keeps winning over the file
  while it is set, or
- the built-in default.

The topic defaults to ``genesis-<hostname>-<user>``. The hostname
is the container id when Genesis Productivity runs in a container,
so the default topic changes on every restart. Set an explicit
topic on the Settings page to pin it. See ADR-027 and ADR-035.

## Architecture

- **core**: Facade and shared infrastructure
- **caldav**: Tasks, projects, calendar via CalDAV
- **carddav**: Contacts via CardDAV
- **journal**: Markdown journal entries
- **cli**: Command-line interface (Typer)
- **ui**: The legacy Streamlit surface (frozen and deprecated)
- **webui**: The Vite + React SPA (the surface)

## Docs

- **AGENTS.md** — development rules and workflow for AI agents
- **docs/adr/** — architectural decision records (ADRs)

Read AGENTS.md before making any significant changes.
