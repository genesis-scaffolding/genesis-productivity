# Migrating a Streamlit UI to the SPA

This is the migration note from the SPA plan. It is guidance, not code.
Read it before porting a page.

> Copied from `genesis-template-python/docs/webui-migration.md` during the
> Vite + React SPA port (ADR-037). This repository is the productivity
> project: the mapping that applies is the "Productivity" one below. The
> "Backend" and "Toolkit" mappings describe the template's own projects and
> are kept as an illustration of the shape of the work.

## The rule

The SPA never imports Python. Everything the SPA shows comes from the
HTTP API. A page that moves to the SPA must first have its data access
expressed as an API route.

## What moves

Rendering and interaction only: layout, widgets, form state, charts,
navigation.

## What stays

The whole Python side: `core/`, `contracts/`, `utils/`, the facade, the
CLI, `configs.py`, the XDG layer, and the API. The Streamlit page
becomes a thin view over the same facade the API router uses.

## What has to move out of a Streamlit page first

Any logic that lives inside a Streamlit page today (calculation,
formatting, orchestration of several facades) must move into `core/` or
into an API router before the SPA version is written, so both UIs share
one implementation and do not drift.

## Per project mapping

### Backend

The framework pages `ui/dashboard.py`, `ui/catalog.py`,
`ui/services_catalog.py` and `ui/settings.py` become SPA routes
`/dashboard`, `/catalog`, `/services` and `/settings`.

The plugin owned pages (`services/<svc>/ui/*.py`, `sources/<src>/ui/*.py`,
described by `contracts.UiPage(label, icon, path, url_path)`) are the
hard case: a Python plugin cannot ship a React component. Three options:

1. Keep plugin pages on Streamlit until there is a generic view.
   Recommended for now.
2. Serve the page metadata from the API (`GET /api/v1/ui/pages` returning
   group, label, icon, order, path) and have the SPA render a schema
   driven generic view (table plus detail plus actions). This is the
   eventual answer, but it is a bigger piece of work.
3. Let a plugin ship its own JS bundle. This breaks the one repository,
   one lockfile model. Not recommended.

Recommendation: option 1 now, option 2 as the design target, and the API
exposes the metadata early so option 2 stays open.

### Productivity

`src/genesis/ui/pages/*.py` (dashboard, tasks, projects, calendar,
contacts, journal, focus, statistics, settings, profile, life_story,
onboarding, character) become one SPA route each. The API already exists
(`api/routers/productivity.py`), so this is mostly "write the view".

Auth carries over: the login and logout routes move to the FastAPI side
and the SPA calls them. The cookie stays HttpOnly and the same origin
proxy keeps it working. The Streamlit `st.App` ASGI wrapper
(`ui/asgi_app.py`) stays as long as the Streamlit UI exists.

### Toolkit

`ui/pages/1_Overview.py`, `1_Telemetry.py`, `2_Nodes.py`,
`3_LLM_Routing.py`, `4_Notifications.py`, `5_Ingress.py` and
`5_PI_Config.py` become SPA routes. The numeric filename prefix becomes
an explicit `order` field in the nav registry, because a SPA has no
filename ordering.

## Sequencing

1. Template: ship the SPA skeleton, the API layer and the shell. Done
   in the template; this repository ships the skeleton in phase 0 of
   ADR-037.
2. Pick the first real migration. The recommendation is the backend. Its
   API is read only and its UI is mostly read only dashboards, so it is
   the lowest risk first port and it exercises the whole shape without
   write semantics.
3. Port one page end to end, including the API route it needs.
4. Port the rest, page by page, deleting each Streamlit page when its
   SPA page lands.
5. When a project's last Streamlit page is gone: drop `streamlit` from
   the dependencies, delete the `ui/` package, the `myproject-ui` script
   and `.streamlit/config.toml`, and update the README.

## Risk of running both

Two UIs over one core means the API router and the Streamlit page can
drift. The mitigation is the rule above: no logic in a Streamlit page,
only rendering. The current Streamlit pages in the backend and the
productivity do hold logic, so that work comes first when a page is
ported.
