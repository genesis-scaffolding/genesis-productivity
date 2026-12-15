# Plan: adr-045 - The app's own focus backgrounds, one per session category

Task: t-anp2hb ("Improve the background image handling of the fullscreen
focus page"). Branch: `se/t-anp2hb-focus-bg`. Nothing is implemented
yet; this is the plan and the ADR that goes with it.

ADR: `docs/adr/adr-045-focus-backgrounds.md` (Proposed, written with
this plan).

## Goal

The fullscreen focus overlay stops having one image for every session.

- The app serves background images as static resources of its own and
  ships a set of them out of the box.
- The user's configuration can name a different background for each
  category of focus session.
- The chain is: the category's background, else the default
  background, else the gradient that is there today.
- The settings page can pick the default background and the background
  of every category, from the built-in images or from a remote URL.

## What I investigated (the current state)

**The background today, end to end.**

- `src/genesis/settings/facade.py`: the field `focus.background_url`
  (section `focus`, key `background_url`, type `string`, clearable) in
  `_FIELD_SPECS`; `DEFAULT_FOCUS_BACKGROUND_URL` is a remote GIF on
  Pinterest; the env override is `GENESIS__FOCUS__BACKGROUND_URL`; the
  layers are resolved by `_focus_background()` (environment -> YAML ->
  built-in default; an empty value in a layer counts as unset);
  `SECTIONS` already contains `focus`.
- `src/genesis/settings/validation.py`: `validate_focus_background_url()`
  accepts an empty value or an http(s) URL with a host and no
  whitespace.
- `webui/src/routes/focus.tsx` (line ~83): the overlay's image URL is
  read from the document with
  `config.data?.fields.find((field) => field.path === "focus.background_url")?.value ?? ""`.
- `webui/src/components/FocusSessionOverlay.tsx`: takes `imageUrl`,
  paints the scrim over the background.
- `webui/src/components/FocusOverlayBackground.tsx`: the gradient is
  always painted as the base layer, the image is drawn over it, and an
  `onError` drops the image for good (the gradient stays). That is the
  gradient fallback the task refers to.

**How settings are stored and edited today.**

- Storage: the account's `configs.yaml`
  (`genesis.configs.resolve_config_path(subject)`),
  `<xdg_config>/genesis/<user>/configs.yaml`. The
  `SettingsFacade` (`src/genesis/settings/facade.py`) is the only
  writer; `patch_config()` implements ADR-038 convention P (absent =
  untouched, `null` = clear, value = set, unknown = 422) and reads the
  file per request.
- API: `GET` and `PATCH /api/v1/user-config`
  (`src/genesis/api/routers/user_config.py`), body model
  `UserConfigPatch` (`src/genesis/api/schemas.py`, `extra="forbid"`,
  one optional dict per section), response `UserConfigOut` with a flat
  list of `ConfigFieldOut` (path, section, key, label, type, value,
  stored, source, env_var, clearable, readonly, help).
- SPA: `useUserConfig()` (`webui/src/api/queries.ts`),
  `usePatchUserConfig()` (`webui/src/api/mutations.ts`, writes the new
  document back into the cache), the generic field card
  `webui/src/components/ConfigField.tsx` (string -> text input,
  integer -> number input, boolean -> checkbox; effective value,
  stored value, layer badge, save, clear), and the page
  `webui/src/routes/settings.tsx`, which renders one section per
  section of the document and maps the section name to a title
  (`sectionTitle()` already knows `focus` -> "Focus").

**The categories of focus session (the taxonomy in this codebase).**

`TimeLogCategory`, a `StrEnum` in `src/genesis/category/enums.py`,
ten wire-stable values (iCal `X-CATEGORY`, API JSON strings):

    work, learning, workout, family, personal, housework, break,
    sleep, play, other

The SPA mirrors them exactly in `webui/src/lib/focus.ts`:
`TIME_LOG_CATEGORIES` (the same ten, in the same order),
`CATEGORY_LABELS` (Work, Learning, Workout, Family, Personal,
Housework, Break, Sleep, Play, Other) and `categoryLabel()`. The
start dialog (`webui/src/components/FocusStartDialog.tsx`) offers them
in a select, and the API can infer one
(`POST /api/v1/productivity/categories/infer`).

**How static resources are served today.**

- `src/genesis/api/static.py`: `register_spa()` adds the CSP
  middleware, mounts the built bundle's assets at `/assets`, and adds
  the catch-all `GET /{full_path:path}` that serves the shell, serves
  any file under `webui/dist`, and answers a JSON 404 for the API's
  prefixes (`/api/v1`). It is registered last in
  `src/genesis/api/app.py`, after every router.
- The SPA's own static assets live in `webui/public/` (today only
  `favicon.svg`); Vite copies them into `webui/dist/`, and FastAPI
  serves them from there. That is the existing "static resource of
  ours" path.
- The Vite dev server proxies `/api` and `/health` to FastAPI
  (`vite.config.ts`), so a static mount outside those prefixes is not
  reachable in development.
- The CSP's `img-src 'self' data: *` already allows an image of our
  own origin; no policy change is needed for the self-hosted option.

## Approach

1. The app owns a catalogue of backgrounds and serves the files
   itself, from a new package `src/genesis/assets/`.
2. The configuration document grows a `background` field type and one
   field per category, all generated from `TimeLogCategory`.
3. The API resolves the chain (category -> association -> default ->
   gradient) and reports it, so the SPA only draws.
4. The settings page keeps rendering itself from the document: the
   generic field card learns one branch (a picker) and nothing else.

### The catalogue and the static resource

- New package `src/genesis/assets/`:
  - `src/genesis/assets/backgrounds/*.gif`: the shipped images.
  - `src/genesis/assets/__init__.py`: the declared catalogue, one
    `BackgroundOption` per image (`value`, `label`, `file`), the
    declared category associations (`BUILTIN_CATEGORY_BACKGROUNDS`),
    and `backgrounds_dir()`, which resolves the package's own directory
    or the one `GENESIS_BACKGROUNDS_DIR` names (an operator's own
    images, the escape hatch the other settings have).
- `src/genesis/api/static.py`: a `register_backgrounds(app)` that
  mounts the directory at `/backgrounds`
  (`app.mount("/backgrounds", StaticFiles(directory=backgrounds_dir()),
  name="backgrounds")`), the same shape as the `/assets` mount.
  `create_app()` calls it before `register_spa(app)`, so the SPA's
  catch-all can never shadow it.
- The URL of a built-in is `/backgrounds/<file>`, an app-relative path
  the browser resolves against the app's origin.
- `vite.config.ts`: the dev proxy gains `/backgrounds` next to `/api`
  and `/health`, so development and production serve the images from
  the same place.

### The configuration

The `focus` section of `configs.yaml` grows from one key to eleven:

```yaml
focus:
  background_url: /backgrounds/default.gif   # the default background
  background_work: /backgrounds/deep-work.gif # a category's own background
  background_sleep: /backgrounds/night.gif
```

- `focus.background_url` is the **default**. Layers: environment
  (`GENESIS__FOCUS__BACKGROUND_URL`) -> YAML. There is **no built-in
  default image** in this chain: an unset default is "no background"
  (the gradient). The constant `DEFAULT_FOCUS_BACKGROUND_URL` (the
  remote Pinterest GIF) is removed, so an account with nothing stored
  shows the gradient, and the app no longer points a fresh user at a
  third-party host. (Gen's decision, 2026-12-15: empty falls back.)
  The `default.gif` built-in is what an account *picks* in the
  settings to name a default background.
- `focus.background_<category>` is the **category's own** background,
  for each of the ten categories. YAML only (no environment variable
  per category). A category without a value of its own resolves
  through the chain below, and reports the layer that value came
  from, so the layer badge stays exact.
- **The built-in category associations** (Gen's decision, 2026-12-15)
  fill the gap an account leaves. They are declared in the assets
  catalogue (`BUILTIN_CATEGORY_BACKGROUNDS`), not derived:

  | category | image |
  |---|---|
  | `work` | `deep-work.gif` |
  | `learning` | `reading.gif` |
  | `workout` | `workout.gif` |
  | `family` | `break.gif` |
  | `housework` | `housework.gif` |
  | `break` | `break.gif` |
  | `sleep` | `night.gif` |
  | `play` | `nature.gif` |

  `personal` and `other` have no association, so they take the
  default background. A stored value still overrides the association.
- All eleven are type `background`. The descriptor gains an `options`
  list carrying the catalogue; the settings page renders a
  `background` field with a picker.
- A value is a *reference*: an absolute http(s) URL (the remote option
  that exists today) or an app-relative path (a built-in). The
  validator accepts both; it refuses whitespace, an absolute URL
  without a host, a scheme-relative URL and a path that leaves the
  app's root.
- **The empty-value rule is unchanged from today (Gen's decision,
  2026-12-15): an empty value in a layer counts as unset, so the chain
  walks on.** An explicitly stored empty value therefore behaves
  exactly like an unset one: the field walks the chain. Clearing the
  field (the patch convention's `null`) still removes the key. This is
  what makes the last step of the chain reachable: category ->
  association -> default -> gradient.

### The fallback chain (exact)

For a session of category `C`:

1. `focus.background_<C>` when the account set one (a non-empty stored
   value) -> that image.
2. else the category's **built-in association**, when the catalogue
   names one for `C` -> that image. The layer reported is the
   built-in layer, so the badge stays exact.
3. else the default: `GENESIS__FOCUS__BACKGROUND_URL`, else
   `focus.background_url`. An environment value or a stored value that
   is empty counts as unset, so the chain walks on.
4. else no image: the overlay paints the gradient. This is what a
   category without an association gets when the default is unset: no
   built-in default image sits at the end of the chain.
5. The chosen image fails to load -> the gradient (today's `onError`
   behaviour, unchanged).

The API resolves steps 1 to 4 and reports the effective value in the
document, so the SPA draws what the API says. The SPA keeps one
safety net for a category the document does not know: it falls back to
the default field, and an empty value paints the gradient.

### The settings surface

- `webui/src/components/BackgroundPicker.tsx` (new): the control for
  one background field. A select of the built-ins (by label), a
  "Custom URL" text field, and a preview thumbnail of the current
  choice. There is no "none" state in the picker: an unset field
  already means "walk the chain", and the card's Clear button puts the
  field back to that. It is a control only: the value and the
  change are props, so the field card keeps owning the draft, the
  save and the clear.
- `webui/src/components/ConfigField.tsx`: one new branch. A field of
  type `background` renders the picker instead of a text input. Every
  other part of the card (effective value, stored value, layer badge,
  path, help, save, clear, the 422 message) stays as it is.
- `webui/src/routes/settings.tsx`: no structural change. The `focus`
  section of the document renders as the section "Focus" (the title
  already exists) and shows the default background and the ten
  category backgrounds, one field card each.
- The API contract grows two things: the field `type` gains the value
  `background`, and the descriptor gains `options` (empty for every
  other field). An old SPA against the new API renders a `background`
  field as a text input (the type falls through to the string
  branch), and a new SPA against an old API sees no `background` type
  and no options: both degrade to today's behaviour.

### The overlay

- `webui/src/lib/focus.ts`: a pure helper
  `focusBackgroundUrl(values, category)` that returns the effective
  background for a category: the category's field value, else the
  default field's value, else `""` (the gradient). It takes a plain
  map of path -> value, so `lib/` stays a leaf (it may not import the
  API layer).
- `webui/src/routes/focus.tsx`: the overlay's image URL becomes
  `focusBackgroundUrl(values, overlaySession?.category ?? "")`, where
  `values` is built from the document's fields (path -> effective
  value). The overlay itself does not change.
- `webui/src/components/FocusOverlayBackground.tsx`: unchanged. An
  app-relative path in `src` is resolved by the browser against the
  app's origin; the `onError` fallback to the gradient stays.

## The out-of-the-box images

They live in `src/genesis/assets/backgrounds/` and are declared in the
catalogue (`src/genesis/assets/__init__.py`). The shipped files are
GIFs: the artwork is content, and it is Gen's.

| file | label | the category it is associated with |
|---|---|---|
| `default.gif` | Default | none: it is what an account picks in the settings to name a default background (an unset default walks the chain to the gradient; Gen's decision 2026-12-15) |
| `deep-work.gif` | Deep work | `work` |
| `reading.gif` | Reading | `learning` |
| `nature.gif` | Nature | `play` |
| `break.gif` | Break | `break`, `family` |
| `workout.gif` | Workout | `workout` |
| `night.gif` | Night | `sleep` |
| `housework.gif` | Housework | `housework` |

`personal` and `other` have no association, so they take the default
background.

An image that is missing from the deployment is a 404 and the overlay
falls back to the gradient.

## Files and areas touched

Backend:

1. `src/genesis/assets/__init__.py` (new) - the catalogue
   (`BackgroundOption`, `BUILTIN_BACKGROUNDS`), the declared category
   associations (`BUILTIN_CATEGORY_BACKGROUNDS`), `backgrounds_dir()`
   and the `GENESIS_BACKGROUNDS_DIR` override.
2. `src/genesis/assets/backgrounds/*.gif` (new) - the shipped images.
3. `src/genesis/api/static.py` - `register_backgrounds(app)`, the
   `/backgrounds` mount.
4. `src/genesis/api/app.py` - call `register_backgrounds(app)` before
   `register_spa(app)`.
5. `src/genesis/settings/validation.py` - the background validator
   accepts an app-relative path as well as an http(s) URL; the empty
   value stays valid and stays unset (the rule is unchanged).
6. `src/genesis/settings/facade.py` - the eleven fields (one
   declared, ten generated from `TimeLogCategory`), the type
   `background`, the options in the descriptors, the layer resolution
   per category, the removal of the remote Pinterest GIF constant, the
   env override for the default only, and the patch validation for the
   new type.
7. `src/genesis/settings/__init__.py` - re-export what the new module
   adds.
8. `src/genesis/api/schemas.py` - `ConfigFieldOut.options` and the
   `ConfigOptionOut` model.
9. `src/genesis/api/routers/user_config.py` - pass the options
   through.

Frontend:

10. `webui/src/api/types.ts` - `ConfigFieldType` gains `background`;
    `ConfigField` gains `options`; the `ConfigOption` type.
11. `webui/src/components/BackgroundPicker.tsx` (new) - the picker.
12. `webui/src/components/ConfigField.tsx` - the `background` branch.
13. `webui/src/lib/focus.ts` - `focusBackgroundUrl()`.
14. `webui/src/routes/focus.tsx` - the overlay's image URL comes from
    the session's category.
15. `vite.config.ts` - the `/backgrounds` dev proxy.

Tests:

16. `tests/test_user_config_unit.py` - the document's paths, the
    chain, the layers, the env override, the clear, the validation of
    a relative path and of a refused value.
17. `tests/test_api_session.py` - the document carries the new paths
    and the options.
18. `tests/test_api_static.py` - the mount serves a file, the SPA
    fallback still works, the CSP is unchanged.
19. `webui/src/lib/focus.test.ts` - the chain helper.
20. `webui/src/components/ConfigField.test.tsx` - the picker renders
    the options and saves the chosen value.
21. `webui/src/routes/focus.test.tsx` - the overlay draws the
    category's background, the default, and the gradient.

Docs:

22. `docs/adr/adr-045-focus-backgrounds.md` (new) - written with this
    plan.
23. `docs/plans/adr-045-focus-backgrounds.md` (new) - this plan.

Not touched: `webui/src/components/ui/*` (the vendored shadcn layer),
the Streamlit surface (`src/genesis/ui/`, frozen), `webui/src/providers/*`,
the API's routes (no new endpoint: the catalogue travels in the
configuration document).

## Steps

1. Add `src/genesis/assets/` with the catalogue and the images, and
   `register_backgrounds()` in `src/genesis/api/static.py`, wired in
   `src/genesis/api/app.py`.
2. Extend the validator in `src/genesis/settings/validation.py` for
   app-relative paths, and add the unit tests for it.
3. Rework the `focus` section of `src/genesis/settings/facade.py`:
   the eleven fields, the type `background`, the options, the layer
   resolution, and the removal of the remote Pinterest GIF constant
   (the unset default is "no background", not a URL).
4. Add `options` to the descriptor in `src/genesis/api/schemas.py` and
   pass it through `src/genesis/api/routers/user_config.py`.
5. Extend the Python tests (16-18).
6. Add the picker and the `background` branch in the SPA
   (10-12), the chain helper in `lib/` (13), the focus page change
   (14) and the dev proxy (15).
7. Extend the SPA tests (19-21).
8. Run the QA plan below, in the dev instance and against the prod
   build.
9. Write the ADR's status line once the developer signs off.

## QA plan

### The in-repo gates (exact commands)

Python gate (the `make` targets, and the read-only forms of the two
that rewrite files):

    make test                      # uv run pytest -v -m "not integration"
    uv run ruff check src/ tests/  # read-only: `make lint` runs ruff with --fix
    uv run ruff format --check src/ tests/
    uv run pyright src/ tests/     # the same as `make typecheck`
    make test-all                  # optional: adds the slow integration tests

SPA gate:

    make webui-typecheck           # npm run typecheck (tsc --noEmit)
    make webui-lint                # npm run lint (eslint)
    make webui-test                # npm run test (vitest)
    make webui-build               # npm run build (vite build into webui/dist)

Together:

    make check                     # the Python gate and the SPA gate

**`make check` is red on `origin/master` today, before this task.**
The failures below are pre-existing (verified on this branch, which is
identical to `origin/master`: `git status` clean, `HEAD` =
`5b9bd24`), they come from the scorecard work that landed on master,
and this task does not fix them and does not let them block:

- `uv run ruff check src/ tests/` - 8 errors:
  `src/genesis/api/routers/productivity.py` (I001, F841),
  `src/genesis/api/schemas.py` (I001),
  `src/genesis/stats/scorecard.py` (B007),
  `tests/test_stats_scorecard.py` (4x E501).
- `uv run ruff format --check src/ tests/` - 6 files would be
  reformatted: `src/genesis/api/routers/productivity.py`,
  `src/genesis/core/facade.py`, `src/genesis/settings/facade.py`,
  `src/genesis/stats/scorecard.py`, `src/genesis/stats/store.py`,
  `tests/test_stats_scorecard.py`.
- `uv run pyright src/ tests/` - 4 errors: 3 in
  `src/genesis/api/routers/productivity.py`, 1 in
  `src/genesis/stats/scorecard.py`.

What passes today: `make test` (1317 passed, 115 deselected),
`npm run typecheck`, `npm run lint`, `npm run test` (65 files, 562
tests), `npm run build`.

The rule for this task: the gate must be **no worse than this
baseline**. Run the commands before the change and after it, and
compare the lists. Do not run `make lint` (it runs ruff with
`--fix` and would rewrite files that belong to other work); use the
read-only `uv run ruff check src/ tests/` and fix only the files this
task touches. Note that `src/genesis/settings/facade.py` is already
one of the six files ruff would reformat, so the implementer must
format their own edits by hand and leave the pre-existing drift
alone.

### The browser (per `docs/webui-dev-workflow.md`)

1. `make dev-up` and `make dev-info`. Take the baseline picture
   before touching anything: `make webui-shot ROUTE=/focus
   WIDTHS=390,1440`.
2. Drive it with `playwright-cli` (log in with `dev_user` /
   `dev_password`): on `/focus`, open the overlay from the running
   session's maximize button (the fixture's running session is a
   `work` countup session). The fixture stores no background, so the
   overlay paints the `work` category's **built-in association**
   (`deep-work.gif`); no image request for the default is expected.
   Step 4 then proves the chain: store a background for the `work`
   category and that image appears instead.
3. `make webui-shot ROUTE="/focus?fullscreen=1" WIDTHS=390,1440` and
   the same in the dark theme. The screenshot harness reports the
   console errors and the failed requests: a page that reported
   problems is not a clean page.
4. In Settings, pick an image for "Background: Work", save,
   reopen the overlay: the image is there. Clear it: the category's
   built-in image is back (nothing stored walks the chain to the
   association, Gen's rule). Set a default background and clear the
   `work` field: the overlay still shows the `work` association; the
   default shows on a category without one (`personal`).
5. `make webui-probe` (the committed probes: the frame never scrolls,
   the header fits, the columns stay put).
6. The production check (the dev server never enforces the CSP and
   never serves the mount the way FastAPI does):
   `make webui-build`, then
   `uv run uvicorn genesis.api.app:app --host 127.0.0.1 --port 8795`,
   then `curl -sSI http://127.0.0.1:8795/backgrounds/default.gif`
   (200, `content-type: image/gif`, the CSP header still
   `img-src 'self' data: *`) and open `/focus?fullscreen=1` through
   that server to see the image; stop the server afterwards.
7. `make dev-reset` (the settings patch wrote to the instance) and
   `make dev-down` when done. Leave no dev instance running.

### The tests this task adds

- `tests/test_user_config_unit.py`: the document carries the eleven
  focus paths; the default with nothing stored and no environment
  value is empty (unset, no built-in image); a category the catalogue
  names gets its association and reports the built-in layer; a
  category without an association resolves to the default's effective
  value and reports the default's layer; a category with its own
  value reports the YAML layer and beats its association; an
  explicitly stored empty value counts as unset and walks the chain
  (Gen's rule); the environment override still wins for the default,
  and an empty one counts as unset; a relative path is accepted and a
  bad value is refused with the file unchanged.
- `tests/test_api_session.py`: the document reports the new paths and
  the `options` of a background field.
- `tests/test_api_static.py`: `/backgrounds/<file>` is served by the
  mount, the SPA fallback still serves the shell and the assets, and
  the policy is unchanged.
- `webui/src/lib/focus.test.ts`: the chain helper (category ->
  default -> empty).
- `webui/src/components/ConfigField.test.tsx`: a `background` field
  renders the options, saving sends the chosen value, and clearing
  sends the explicit `null`.
- `webui/src/routes/focus.test.tsx`: the overlay draws the session's
  category background, the default when the category has none, and no
  image when both are empty.

## Risks and open decisions

- **The catalogue lives in the backend, the images are package data.**
  The files must reach the runtime: the Docker image copies `src`
  wholesale and `uv sync` installs the project editable, so they are
  there; a wheel build must include them. The implementer must
  confirm with `uv build` that the images are in the wheel, or add
  the explicit include. (The build backend of this repository is
  setuptools, not hatchling: `pyproject.toml` has no `[build-system]`
  section, so uv falls back to setuptools, and setuptools ships only
  the `.py` files of a package unless they are declared. The explicit
  include is `[tool.setuptools.package-data]`.) If they are missing,
  every background 404s and the overlay silently shows the gradient
  everywhere. The plan's step 1 ends with a check that the mount
  answers 200 for a file.
- **`/backgrounds` is a static path outside `/api/v1`.** It is the
  same shape as the `/assets` mount that is already there, and the
  SPA has no page at that path, so there is no collision. The ADR
  names the deviation.
- **The dev proxy.** Without the `/backgrounds` entry in
  `vite.config.ts`, the images 404 in development and the gradient
  hides the defect. This is the single most likely thing to be
  forgotten.
- **Eleven cards in the Focus section.** The generic rendering shows
  one card per field (the default plus the ten categories). Gen
  decided on 2026-12-15: eleven separate cards, not a grid.
- **The empty-value rule is deliberately unchanged (Gen's decision,
  2026-12-15).** An empty value in a layer counts as unset, so the
  chain walks on: category -> association -> default -> gradient. This
  is the existing rule for every settings field, and it is what makes
  the gradient the terminal step of the chain. The cost: there is no
  "background: none" state an account can *choose* for the default;
  "no background" is what an unset default means, and Clear is how an
  account gets there.
- **The association sits above the default (Gen's decision,
  2026-12-15).** A category the catalogue names gets its own image
  unless the account stores one for it. An account that sets a default
  background therefore repaints the categories the catalogue does not
  name (`personal` and `other`) and any category whose own value it
  clears, not the named ones. An account that wants a different image
  for a named category stores one for that category.
- **The default changes.** An account with nothing stored goes from
  the remote Pinterest GIF to the gradient, unless its session is of a
  category the catalogue names: then it gets that category's image.
  That is the point of the task (the app stops depending on a
  third-party host, and the app paints itself out of the box), but it
  is a visible change.
- **A failed image paints the gradient, not the default.** The chain
  selects the image; a broken image is not a selection. If the
  reviewer wants a failed category image to fall back to the default
  image, that is a change in `FocusOverlayBackground` (it would need
  both URLs) and a small extension of the plan.
- **The descriptor contract grows.** `options` and the type
  `background` are additive, and both old and new clients degrade to
  today's behaviour (see the approach). The API is versioned
  (`/api/v1`), so this is a compatible change inside the version.
- **The pre-existing gate failures** (above) make `make check` red.
  They are not this task's to fix, and fixing them would touch files
  other work owns.

## What I did not do

- Nothing is implemented: no code, no image files, no commit. The
  branch is `origin/master` plus the ADR and this plan.
- The images are named and described, not produced. They are content
  and Gen supplies them; no file was downloaded.
