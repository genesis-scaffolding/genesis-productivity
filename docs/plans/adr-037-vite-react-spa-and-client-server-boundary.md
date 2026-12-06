# Plan for adr-037

The port of the Streamlit web UI to the Vite + React SPA, and the API
conventions the SPA relies on (ADR-038). The phases are ordered so the
toolchain lands first, then the API foundation, then the pages in the
order that pays for itself.

The design (the API conventions, the component tree, the state
placement, the task table and the focus clock) is in ADR-037 and
ADR-038. This file is the step list and the record of what landed.

## Steps

### Phase 0: the toolchain, the docs and the shell

1. Add the npm package root: `package.json` (name `genesis-webui`, the
   template's dependency set with exact versions), `package-lock.json`,
   `tsconfig.json`, `vite.config.ts`, `eslint.config.js`,
   `components.json`.
2. Add `webui/`: the template's skeleton, adapted. `index.html`,
   `public/favicon.svg`, `src/main.tsx`, `src/App.tsx`,
   `src/router.tsx`, `src/nav.ts`, `src/api/{client,queries}.ts`,
   `src/providers/*`, `src/components/*`, `src/lib/{utils,format}.ts`,
   `src/styles/index.css`, `src/test/setup.ts`,
   `src/boundaries.test.ts`, `src/api-paths.test.ts` and the vendored
   `src/components/ui/*`.
3. Copy the template's `docs/webui-{migration,frontend-conventions,shadcn,mobile-first}.md`,
   retarget their ADR references at ADR-037 and add a provenance note.
4. Copy the template's `Makefile` webui targets into the Makefile, in
   the repo's own `## comment` help style, and add `format-check`,
   `test-webui`, `check`, `dev` and `prod`.
5. Update `.gitignore` (`node_modules/`, `webui/dist/`) and
   `.dockerignore`.
6. Add the "Web UI" section to `AGENTS.md` and to `README.md`.
7. Update the `Dockerfile` with a Node builder stage that runs
   `npm ci && npm run build` and copies `webui/dist` into the Python
   stage.
8. The dev proxy list in `vite.config.ts`: `/api` and `/health`, with
   `changeOrigin: false`.
9. The client's base URL: `VITE_API_BASE_URL`. The default is empty
   (same origin) while the API is unprefixed; phase 1 changes it to
   `/api/v1`.
10. `src/genesis/api/static.py`: serve `webui/dist`, the asset mount,
    the SPA fallback, the JSON 404 for the API's prefixes and the CSP
    middleware. Register it in `src/genesis/api/app.py` **last**, after
    every router.

### Phase 1: the API conventions and the version prefix

1. `src/genesis/api/app.py`: the routers are mounted under `/api/v1`;
   `openapi_url` is `/api/v1/openapi.json`; the docs are at
   `/api/v1/docs`; `/health` stays at the root.
2. `src/genesis/api/auth.py`: `oauth2_scheme`'s `tokenUrl` becomes
   `/api/v1/auth/login`.
3. `src/genesis/api/query.py` (new): the collection parameter model,
   the `field[:dir]` sort parser, the legacy alias translation, the
   page slice.
4. `src/genesis/api/patch.py` (new): `PatchBody` and `merge_patch`
   (the null-clears applier). One applier, not two.
5. `src/genesis/api/routers/productivity.py` and
   `src/genesis/api/routers/contacts.py`: the collection endpoints
   adopt the convention, the patch endpoints adopt the null-clears rule
   and the `clear_*` flags are removed.
6. `src/genesis/api/schemas.py`: the new wire models and the removal
   of every `clear_*` field from a request model.
7. `src/genesis/core/sorting.py` (new): the default task sort, shared
   with `ui/_table.py`.
8. `tests/test_api_conventions.py` (new): the contract tests.
9. The path sweep: the API test suite's path literals.
10. The client's base URL default becomes `/api/v1`.

### Phase 2: the auth, the user config and the static mount

1. `src/genesis/session/cookie.py` (new): the pure part of the ADR-021
   cookie helper, moved out of `genesis.ui`.
2. `src/genesis/api/auth.py`: `current_subject` resolves the cookie
   first and the bearer second.
3. `src/genesis/api/csrf.py` (new): the `Origin` check dependency.
4. `src/genesis/configs.py`: the `SessionConfig` model with
   `secure_cookie` and `allowed_origins`.
5. `src/genesis/api/routers/user_config.py` (new): `GET` and `PATCH
   /api/v1/user-config`.
6. `src/genesis/api/routers/backup.py` (new): the backup routes.
7. `src/genesis/onboarding/copy.json` (new): the onboarding copy, read
   by Python and by the SPA.
8. The SPA side: the API client, the query keys, the queries, the
   mutations, the login route and the router guard.

### Phase 3: the tasks page, as the reference port

The task list and the task detail. The list is server-driven (the
filters, the sort and the page live in the URL), the table is the
shared `TaskTable` component, the bulk bar applies the patch
convention, and the row actions are a menu.

### Phase 4: the dashboard and the projects

The dashboard (three task views and four counts, each its own query),
the projects list (grouped by status) and the project detail (the
summary, the progress and the project's tasks).

### Phase 5: the journal, the entry and the markdown editor

The journal list (the "Today" row asks the API which entry owns the
period), the entry page, the markdown editor and the markdown
renderer.

### Phase 6: the focus page, the shell clock and the statistics

The focus page and its start dialog, the clock in the shell's top bar,
the active-session card, the statistics page and its chart.

### Phase 7: the calendar and the contacts

The calendar (the week grid and the week's tasks), the events route,
the contacts list (a table from `md` up, cards below) and the contact
detail.

### Phase 8: the settings, the profile, the life story, the character and the wizard

The settings page (the configuration document and the backup), the
profile and the life story (one markdown document, two targets), the
character page (the stats and the XP events) and the onboarding
wizard.

### Phase 9: reconcile the two surfaces, and the documentation

1. Close the parity gaps: the task table's row actions gain **Focus**
   and **Log Session** (the retrospective log), the task detail's
   journal entries gain a link to the entry's own page and an **add a
   journal entry** action, the dashboard gains the daily briefing, the
   focus page gains the post-session completion prompt, the statistics
   page gains the retrospective log and the editable recent sessions,
   the series table gains the current occurrence, and the calendar's
   week list is the shared task table again.
2. The Streamlit surface is **frozen**, not retired: it is marked
   deprecated in the README, in `genesis.ui`'s package docstring and
   in `genesis.ui.app`'s module docstring, and nothing is added to it.
3. The API documentation: the OpenAPI descriptions of the routes the
   port added, and the shared convention texts reach the document
   (they were placeholders in the docstrings and the framework does
   not interpolate them).
4. `docs/adr/adr-037-*.md` and `docs/adr/adr-038-*.md` move from
   Proposed to Accepted, after every statement was checked against the
   code.
5. This file: the record of what landed and the open follow-ons.

## What landed

| Phase | What | Commit |
|---|---|---|
| 0 | The toolchain, the docs, the shell, the static mount, the CSP | `f27b328` |
| 1 | The API conventions and the version prefix | `19189b9` |
| 2 | The session cookie, the CSRF check, the user config, the backup, the SPA's auth | `3040b77` |
| 3 | The tasks page and the task detail, as the reference port | `181bd71` |
| 4 | The dashboard and the projects | `ddb52f0` |
| 5 | The journal, the entry and the markdown editor | `5a765a7` |
| 6 | The focus page, the shell clock and the statistics | `736d8ca` |
| 7 | The calendar, the contacts and the event list | `5a386b3` |
| 8 | The settings, the profile, the life story, the character and the wizard | `42513e2` |
| 9 | The parity gaps, the frozen Streamlit surface and the documentation | the phase 9 commit (the tip of this branch) |
| 9.1 | The code review, round 1: the open redirect, the conventions, the mobile sort, the bulk bar | `0d404ad` |
| 9.2 | The review's follow-ups: the cell editor's focus and the `readonly` field | `09b7a64` |
| 9.3 | The mobile card: the title is the card's heading and a link, the status and the deadline are always shown (section 7.7) | `347430e` |

The SPA has nineteen routes: `/` (the dashboard), `/tasks`,
`/tasks/:uid`, `/projects`, `/projects/:uid`, `/journal`,
`/journal/:uid`, `/focus`, `/statistics`, `/calendar`, `/contacts`,
`/contacts/:uid`, `/settings`, `/profile`, `/life-story`,
`/character`, `/setup`, `/login` and the not-found page.

The configuration field descriptor carries a tenth field,
`readonly` (a boolean, false by default). A read-only field is the
application's own state: the document shows it, the settings page
renders it without an editor, and a patch of it is refused with a
`422`. It was added in the review fix round 1, when the onboarding
section's `current_step` and `attempts` were registered as fields and
the document and the configuration file had to agree.

## The reconciliation of the row's open affordance

Two sections of the plan pull in opposite directions here, and the
code has to pick one and say so.

- Section 6.5 A: "A row's 'Open' affordance is a Link, not a button
  that calls a router function, so it can be middle-clicked and
  copied."
- Section 7.8: the title is an **editable cell**. The edit happens in
  the cell, on blur, with one PATCH per changed row.

A cell that is edited is a control: the title text cannot be an
anchor at the same time, or the click that starts the edit would
leave the page.

**The reconciliation.** The title cell stays an editable cell, and
the "Open" affordance of the row menu is the link. It is a real
anchor (`<Link>` as the child of the menu item), it carries the row's
own URL, and the caller builds that URL: the task table takes an
`openHref` and navigates nowhere itself. So the row is openable with
a middle click, with a right-click "open in a new tab", and with a
copy of the link, and the title cell keeps its inline edit.

The card layout below `md` has no cell editing, so there the title
is the card's heading (section 7.7), and it is a link: the card's
heading is a `<Link>` to the same URL the row menu's "Open" carries.
The generic table owns the mechanics (a column declares that it is
the card's heading, and the URL of the row); the task table owns the
meaning (the title is the heading, and the status and the deadline
are the two fields always shown). The card's heading is never an
editable cell: the table branch owns the editing and the card branch
owns the reading.

## The open follow-ons

None of these is in this repository's scope for the port. They are
recorded here so they are not forgotten.

| # | Repository | What it changes | When |
|---|---|---|---|
| 1 | `my-agent-skills` (the extension) | **The coordinated release's first half.** The `API_PREFIX` constant and its use in `api/client.py:164` and `auth.py:324,357`; the null fix in `commands/tasks.py:883`, `commands/task_bodies.py:199`, `commands/projects.py:235`, `commands/contacts.py:241`; the deliberate clear as an explicit `null`; the batch item construction at `commands/tasks.py:870`; the `models.py:3` docstring; the pinned paths in `tests/genesis/test_api_client.py` and the other test files that name a path | **Before** the API deploy |
| 2 | `my-agent-skills` (the extension) | The overview's two fetches pass a limit or paginate (`overview.py:952`, `overview.py:972`), because the default page size becomes 50 (ADR-038, convention Q) | With or after #1 |
| 3 | `my-agent-skills` (the extension) | The deep-link table (`links.py:44-60`) moves from the Streamlit convention (`/tasks?uid=`) to the SPA's path convention (`/tasks/:uid`), and `/life_story` becomes `/life-story`, `/dashboard` becomes `/` | After the SPA is accepted (phase 9) |
| 4 | `genesis-productivity` (this repo) | The API deploy: the prefix, the uniform patch convention, the retired `clear_*` flags, the collection convention | The coordinated release, run by the human |
| 5 | `genesis-agent-backend` | The declarative service spec `genesis_worker/services/_declarative/genesis-productivity.yaml`: the canonical name is repointed at the SPA (the API's port becomes the UI's port in the framework's model), and the UI port's probe is revisited. **The health check needs no change** | After the SPA is accepted (phase 9) |
| 6 | `genesis-agent-backend` | ADR-018's planned health routes become `/api/v1/health/*` when that module is implemented (ADR-018 is Proposed and the module does not exist yet) | When ADR-018 is implemented |
| 7 | `genesis-productivity` (this repo) | ADR-018's path list is amended in place at that point | With #6 |

Follow-ons 3 and 5 live in other repositories and are not implemented
here. Follow-on 4 is the coordinated release, which the human runs.

## The retirement of the legacy surface

The Streamlit surface is frozen, not retired. Retiring it is a small,
separate change, taken once the SPA has been live for a while:

- drop `streamlit` from the dependencies;
- delete `src/genesis/ui/`, the `genesis-ui` script and
  `.streamlit/config.toml`;
- update the README and the Dockerfile's Streamlit stage.

It is not taken here because the deployment that serves the Streamlit
surface lives in another repository (follow-on 5) and because the
coordinated release window is the riskiest moment to change anything.

## Status

All nine phases are implemented. ADR-037 and ADR-038 are Accepted.
The Streamlit surface is frozen and deprecated. The follow-ons above
are open.
