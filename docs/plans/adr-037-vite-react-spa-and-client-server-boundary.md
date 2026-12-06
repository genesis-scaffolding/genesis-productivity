# Plan for adr-037

The port of the Streamlit web UI to the Vite + React SPA, and the API
conventions the SPA relies on (ADR-038). The phases are ordered so the
toolchain lands first, then the API foundation, then the pages in the
order that pays for itself.

The design (the API conventions, the component tree, the state
placement, the task table and the focus clock) is in ADR-037 and
ADR-038. This file is the step list.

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

### Phase 3 to 9: the pages

3. tasks (list and detail), 4. dashboard and projects, 5. journal,
6. focus and statistics, 7. calendar and contacts, 8. settings, profile,
life story, character and onboarding, 9. the Streamlit UI is frozen and
then deleted.

## Status

Phases 0 and 1 are implemented. Phase 2 has not started.
