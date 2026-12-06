# 037. Vite and React SPA for the web UI, and the client/server boundary

## Context

The web UI of this project is a Streamlit app. It was the right
choice when the backend was new: ADR-013 picked it for speed of
delivery, and the app grew thirteen pages on top of it
(dashboard, focus, projects, tasks, calendar, journal, contacts,
statistics, settings, profile, life story, onboarding, character).

The app now shows its age.

- Every interaction is a round trip that re-renders the whole script.
  The focus page ticks once a second through a `st.fragment`, and the
  task table re-renders on every inline edit.
- There is no URL for a thing. A task detail is `?uid=<uid>` on the
  tasks page, a project detail is `?project=<uid>` on the projects
  page, and a journal entry is `?uid=<uid>&edit=1`. Nothing is
  linkable, nothing can be bookmarked, and the browser back button
  does not behave the way a user expects.
- The task table is a `st.data_editor`, so sorting is a cache-based
  trick (ADR-023), filtering is a session-state pill, bulk actions do
  not exist, and the row actions are five buttons in a column.
- The markdown surfaces (journal entries, profile, life story) are
  plain text areas with no preview.
- The layout is a desktop layout. There is no phone layout.

The platform has moved. `genesis-template-python` now ships a Vite +
React 19 + TypeScript + Tailwind 4 + TanStack Query 5 + react-router
7 SPA, a vendored shadcn/ui primitive layer, and four documents that
define how a page is built: `docs/webui-frontend-conventions.md`,
`docs/webui-migration.md`, `docs/webui-shadcn.md` and
`docs/webui-mobile-first.md`. The template records its own decisions
in its `docs/arch/adr-005` (HTTP API and web UI served by FastAPI),
`adr-008` (shadcn/ui primitives), `adr-009` (frontend state
placement) and `adr-010` (mobile-first web UI).

This project also has a FastAPI server (ADR-015, hardened by ADR-019
and ADR-021) that exposes projects, tasks, journals, time log,
contacts, profiles and game state over HTTP. It was built for the
agent extension, and it is already the single implementation of the
domain rules that both UIs share.

The question this ADR answers is: which surface does the browser
talk to, and where does the code that renders it live?

## Decision

We will port the web UI to a Vite + React SPA and make the HTTP API
the only channel between the browser and the domain.

### 1. The stack

The SPA lives in `webui/` and holds its source only. The npm package
root is the repository root, so `package.json`,
`package-lock.json`, `tsconfig.json`, `vite.config.ts`,
`eslint.config.js` and `components.json` sit at the root and Vite is
pointed at `webui/` with `root: "webui"`.

The stack is fixed by this decision:

| Concern | Choice |
|---|---|
| Build | Vite |
| UI | React 19 with TypeScript |
| Routing | react-router-dom 7, one explicit route table |
| Server state | TanStack Query 5, one typed query key per query |
| Styling | Tailwind CSS 4 |
| Primitives | shadcn/ui, vendored into `webui/src/components/ui/` |
| API client | a thin typed `fetch` wrapper |
| Tests | vitest and Testing Library |

There is no runtime component library. The shadcn files are vendored
source, not a dependency: the CLI writes the file, the repository owns
it afterwards, and the peer packages the vendored files import are
the only runtime dependencies.

### 2. The client/server boundary

The SPA never imports Python. Everything it shows comes from the HTTP
API. A page that moves to the SPA must first have its data access
expressed as an API route.

The API is the shared implementation. Any calculation, formatting or
orchestration that today lives inside a Streamlit page moves into
`core/` or into an API router before the SPA version of that page is
written, so the two UIs share one implementation and cannot drift.

The import direction of ADR-004 is extended with a third consumer:
`webui/` is not a Python module and is not importable by Python. It
is an HTTP client of `genesis.api`, and it holds no domain rule. The
Python side stays one-way: `api -> core`, `ui -> core`, `cli -> core`.

### 3. The SPA is served from the same origin as the API

FastAPI serves the built SPA from `webui/dist` and falls back to
`index.html` for a client-side route. The SPA catch-all is registered
after the API routers, and it answers an unknown path under an API
prefix with a JSON 404, so a mistyped API call never gets the SPA
shell back.

In development the Vite dev server proxies the API prefixes to
FastAPI, so the browser sees one origin in development and in
production. There is no CORS configuration for the SPA and session
cookies keep working. The proxied prefix is the API's own: `/api`
(which covers `/api/v1/*` and `/api/v1/openapi.json`), plus
`/health`. The proxy keeps the browser's `Host` header
(`changeOrigin: false`), so the cookie's scope and the CSRF `Origin`
check see the same origin the browser used.

Because the SPA is served from the API's origin, a script that runs in
the SPA's pages runs in the API's origin. There is no second boundary
to lean on, so every response the API serves carries a strict
`Content-Security-Policy`: `default-src 'self'`, `script-src 'self'`
with no `unsafe-inline`, `object-src 'none'`, `base-uri 'none'`,
`frame-ancestors 'none'`. Inline styles stay allowed, because the
shadcn layer sets style attributes. The header is set from the
FastAPI side, where it is cheap, rather than retrofitted later.

A client-side route may not shadow an API path. The API owns
`/api/v1/*` and `/health`; the SPA's own pages live under paths the
API does not serve. A test in the Python gate compares the two lists
and fails on a collision.

### 3a. The API is versioned: every route lives under `/api/v1`

Every API route moves under the version prefix `/api/v1`. The
routers are mounted at `/api/v1` and keep their own prefixes, so
`/api/v1/productivity/tasks`, `/api/v1/auth/login`,
`/api/v1/profile`, `/api/v1/game/character`, `/api/v1/user-config`
and `/api/v1/backup` are the paths. The API's own contract document
travels with them: `openapi_url` is `/api/v1/openapi.json` and the
interactive documentation is at `/api/v1/docs`.

The prefix buys two things.

1. **The separation is structural, not a convention.** The API owns
   `/api/v1/*` and the SPA owns everything else, so the two can never
   collide: no API route can answer a browser page request, and no
   page route can shadow an API route. The profile page is therefore
   `/profile` and the settings page is `/settings`, with no
   workaround and no special case. The `/me` workaround is retired
   with this decision.
2. **A version boundary for the wire contract.** When the contract
   has to change incompatibly, `/api/v2` is a new mount and `/api/v1`
   stays as it is.

The prefix is a breaking change for the agent extension, which
builds every URL as `host + path` with no notion of a path prefix.
That is accepted, and it is accepted **because** it makes the
incompatible half of this change safe: with the prefix in place, an
extension that has not been updated 404s on every call instead of
reaching a handler whose semantics have changed. The extension patch
and the API deployment are one coordinated release, and ADR-038
records the ordering constraint.

The prefix lives in the extension's client, not in the host the
tokens are stored against. The stored `api_host` is a host and a
port, and it is the base of the login and refresh URLs as well as of
the API calls; folding a path into it would change the meaning of a
value that is persisted in every workspace's token file.

`GET /health` stays at the root, unversioned. It is an
infrastructure endpoint (the container health check and the ingress
probe read it), not part of the resource contract, and its payload
does not change with the API's version. Versioning it would couple
the deployment's health check to the API's version number and buy
nothing. It is the only root path the API owns, and the SPA defines
no `/health` route.

### 4. The frontend buckets and the import direction

The SPA has nine buckets, and each kind of state has exactly one
home.

| Bucket | Path | Holds |
|---|---|---|
| Server state | `webui/src/api/` | TanStack Query hooks, one typed key per query |
| Linkable state | the URL query string | filters, search terms, the active tab, the selected week |
| Local state | `useState` in the owning component | open and closed, the selected row, a form draft |
| App-global state | `webui/src/providers/` | theme, the collapsed rail, the open drawer, toasts |
| Pure helpers | `webui/src/lib/` | functions and constants, no React |
| Hooks | `webui/src/hooks/` | reusable hooks that read no provider |
| Pages | `webui/src/routes/` | one file per route |
| Application components | `webui/src/components/` | reusable pieces that are not pages |
| Vendored components | `webui/src/components/ui/` | the shadcn layer, no application logic |

The import direction is fixed and mirrors ADR-004:

| Layer | May import |
|---|---|
| root (App, main, router, nav) | everything |
| `routes/` | root, `components/`, `components/ui/`, `providers/`, `api/`, `lib/` |
| `components/` | root, `components/`, `components/ui/`, `providers/`, `api/`, `lib/` |
| `providers/` | `providers/`, `components/ui/`, `lib/` |
| `api/` | `api/`, `lib/` |
| `hooks/` | `hooks/`, `lib/` |
| `lib/` | nothing from the application |
| `components/ui/` | `components/ui/`, `lib/` |

A provider is created only when the state is needed by two or more
unrelated parts of the tree, is not server state and is not linkable
state. A provider never fetches, never reads the URL and never holds
a form draft. Server data in a context is always wrong: it duplicates
the query cache and adds a second staleness rule.

The boundary is a test, not a convention. `webui/src/boundaries.test.ts`
walks `webui/src` and fails when a file imports from a layer above it.

### 5. The primitives are vendored, not consumed

The files in `webui/src/components/ui/` are upstream shadcn/ui source.
They are not hand-edited. A component that carries application
behaviour does not live there: sorting and filtering live in
`components/table/DataTable.tsx`, the empty state lives in
`components/EmptyState.tsx`, the toast provider lives in
`providers/toast-provider.tsx`, and the status badge lives in
`components/StatusBadge.tsx`.

The palette is expressed as shadcn's semantic tokens, derived from
the template's own tokens with `var()`, so a component added later
matches the pages that are already there.

### 6. The UI is mobile first

The base layout is the phone layout. The navigation is a drawer below
`lg` and a persistent rail from `lg` up; both are the same markup.
The content column is centred and capped, so the content never grows
past 1280px. A data table is a table at `md` and above and a set of
cards below `md`. Interactive targets are at least 44 by 44 CSS pixels
on a touch device. A breakpoint never removes a capability.

The checklist in `docs/webui-mobile-first.md` is part of the review of
a page. The gate has no browser, so the widths are checked by hand.

### 7. Deep navigation is a route, not a query parameter

A task, a project, a journal entry and a contact each get their own
path: `/tasks/:uid`, `/projects/:uid`, `/journal/:uid`,
`/contacts/:uid`. The detail view is a real history entry, so the
browser back button works, and the list view is reachable by a
breadcrumb and a back link.

The Streamlit convention of `?uid=<uid>` on the list page is retired
with the Streamlit pages.

### 8. The Streamlit surface is frozen, not retired

Streamlit stays in the dependencies and `src/genesis/ui/` stays in
the tree. It is the legacy surface, and the port does not add to it:
every page of it has an SPA counterpart, so a change to a Streamlit
page would be a change to a surface nobody is meant to use any more.
A change to the Streamlit code is a mechanical compatibility fix that
the port requires, never an improvement.

The surface is marked deprecated where a reader meets it: in the
README, in the package docstring of `genesis.ui` and in the module
docstring of `genesis.ui.app`.

Retiring the surface is a later decision, not this ADR's: dropping
`streamlit` from the dependencies, deleting `src/genesis/ui/`, the
`genesis-ui` script and `.streamlit/config.toml`, and updating the
README are one small change, taken once the SPA has been live for a
while. The deployment that serves the Streamlit surface lives in
another repository (the `genesis-agent-backend` service spec), so the
retirement is coordinated with that repository and not taken here.

### 9. Two gates

The Python gate and the SPA gate are separate, because a machine
without Node is not blocked by the Python gate. `make test-webui` runs
the SPA gate, and `make check` runs both.

### 10. The API conventions are one convention

The SPA writes a filter bar, a sort control, a pager and a settings
form once and points them at every list and every editable resource.
That is only possible if the API has one spelling for a filter, a
sort, a page and a patch. The convention, the shared helpers that
implement it and the contract tests that enforce it are recorded in
ADR-038. The rules that matter here:

- a collection endpoint answers with `{items, total, offset, limit}`,
  pages with `limit` and `offset`, and sorts with a repeatable
  `sort=field[:dir]`;
- a patch body says "not patched" with an absent key and "cleared"
  with an explicit `null`, and rejects an unknown key. The rule has
  no exceptions: every `PATCH` endpoint follows it, and the
  `clear_*` boolean flags are retired with it (ADR-038);
- the names the agent extension already uses keep working as
  documented aliases.

### 11. The user's configuration has one endpoint, and so does onboarding

The browser needs the user's configuration: the ntfy settings and the
layer each value came from (ADR-035), the recurrence default, the game
switch. There is no route for it today, and the round-one proposal for
this port had two (`/productivity/config` and
`/productivity/settings/ntfy`), which was one too many.

`GET /user-config` returns the configuration as a list of field
descriptors: the effective value, the stored value, the layer it came
from, whether it can be cleared and whether it is read-only. A
read-only field is the application's own state: the document shows it
(the wizard's current step and its attempt count), the settings page
renders it without an editor, and a patch of it is refused with a
`422`. The `readonly` flag was added to the descriptor in the review
fix round 1, when the onboarding section's `current_step` and
`attempts` were registered as fields and the document and the
configuration file had to agree. `PATCH /user-config` takes a nested
JSON body of plain values and follows ADR-038: an absent key is not
patched, an explicit `null` clears the setting, a value sets it. The
response is the whole document after the patch.

The route is `/api/v1/user-config` and not `/settings`, for two
reasons. The first is the collision: the SPA has a settings page, and
the API and the SPA share one origin, so an API route at `/settings`
would swallow the page. (With the version prefix the collision is
structurally impossible, but the name is still wrong.) The second is
the name: this is the user's configuration, not a productivity data
entity, so it does not belong under `/productivity`.

The onboarding decision lives in that same configuration, as the
field `onboarding.completed`. There are no onboarding endpoints. The
wizard's progress is client-side state (the current step lives in the
query string of the wizard route), and the one durable question, "has
this account been onboarded", is answered by the configuration. The
frontend decides whether to show the wizard. The storage of the
onboarding state moves from its own JSON file into the user's
configuration file, so the decision has exactly one home; the
existence of the field keeps the meaning ADR-032 gave it, namely that
an account which predates the wizard is never interrupted.

### 12. The browser authenticates with the session cookie, and the cookie is defended

The SPA authenticates with the ADR-021 signed cookie, not with a
bearer token. `genesis.api.auth.current_subject` is extended, not
duplicated: it resolves the subject from the session cookie first and
falls back to the bearer token, so none of the existing
`Depends(current_subject)` call sites change and the CLI keeps
working. The `Secure` attribute of the cookie is a configuration
value, not a derived one, because a `Secure` cookie is rejected by
the browser when it arrives over plain HTTP, and the deployment is
not always behind TLS.

A cookie is attached by the browser to every request to its origin,
which is exactly what makes it forgeable by another site. So every
mutating route checks the `Origin` header against the request's own
host. The check lives in a dependency in `genesis.api`, so no router
has to remember it. A request that authenticates with a bearer token
is not subject to the check: a bearer token is not ambient, so it is
not forgeable.

## Status

Accepted

## Consequences

Positive:

- The browser talks to one implementation, the HTTP API. A rule that
  exists in Python cannot drift between the two UIs.
- Every entity is linkable. A task can be sent to a phone, bookmarked
  and opened in a new tab.
- The task table gains sorting, filtering, bulk actions, cell editing
  and a row action menu, none of which the Streamlit widget could
  express.
- The markdown surfaces gain a preview.
- The layout is phone first, which is the primary use case (ADR-021
  exists because of the phone).
- The extension needs one small patch, not a rewrite: the version
  prefix is one constant in its client, and the null fix is one
  construction site per command.

Negative:

- Two frontends over one core can drift. The mitigation is the rule
  in section 2: no logic in a Streamlit page and no logic in the
  SPA, only rendering and interaction.
- The SPA needs its own gate, its own dependency tree and a Node
  toolchain on the developer machine.
- The SPA needs routes the API does not have yet. The port lands
  those routes as it goes, which makes the port a backend change as
  well as a frontend change.
- The API now serves static files, so the FastAPI process owns a
  second kind of asset lifecycle.
- The legacy Streamlit surface stays in the tree, in the dependencies
  and in the deployment until it is retired. It is frozen, so it
  costs nothing to keep and it is one small change to remove.
- **The agent extension's paths change.** Every route moves under
  `/api/v1`, so the extension 404s until it is patched. The extension
  patch carries the prefix and the null fix together, and the two
  releases are one coordinated release (ADR-038 section 4). The
  failure in the window is a loud 404, never a silently misread
  request.

Neutral:

- The API's paths are versioned under `/api/v1`, and `GET /health`
  stays at the root, unversioned, because it is read by the
  deployment's container health check and by the ingress probe.
- The template's four `docs/webui-*.md` guides are copied into this
  repository and their references to the template's ADRs are retargeted
  at this ADR.
- The shadcn CLI is not a build dependency. The vendored files are
  committed and the gate never needs the registry.

## References

- ADR-004: module boundaries and the facade pattern. Extended by
  section 2.
- ADR-013: the Streamlit multi-page UI. Superseded for the browser
  surface by this ADR; the surface itself is frozen (section 8) and
  is retired later.
- ADR-015: the agent-facing FastAPI server. The API stays the domain
  boundary.
- ADR-019, ADR-021: multi-user auth and the session cookie. The SPA
  authenticates against the same user store.
- ADR-023, ADR-034: the Streamlit table's cache-based sort and row
  identity. Both are Streamlit workarounds and do not travel to the
  SPA. ADR-034's lesson does travel: the SPA's table binds its rows
  to the task UID, never to a row index.
- ADR-032: the onboarding wizard and its durable state. The storage
  of the onboarding decision moves into the user configuration
  (section 11); the wizard's steps and its copy stay.
- ADR-035: the settings edit surface. The configuration endpoint
  reports the same layers.
- ADR-038: the API request conventions. The collection query and the
  patch semantics the SPA relies on, and the coordinated release
  with the agent extension that the version prefix requires.
- genesis-template-python `docs/arch/adr-005`, `adr-008`, `adr-009`,
  `adr-010`: the source of the stack, the primitive layer, the state
  placement and the mobile-first rule adopted here.
