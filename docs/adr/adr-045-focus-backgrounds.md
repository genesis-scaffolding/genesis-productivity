# 045. The app serves its own focus backgrounds, and the settings assign one per session category

## Context

The fullscreen focus overlay (ADR-044) paints one background image
behind the clock, and one image serves every session. The image is a
URL to a remote resource: the field `focus.background_url` in the
account's `configs.yaml`, defaulted to a GIF hosted on Pinterest, and
read by the SPA through the user's configuration document. The overlay
falls back to a muted gradient when the image cannot be loaded.

The user wants three things:

- the app serves background images as static resources of its own, and
  ships a set of them out of the box;
- the settings can give a different background to each category of
  focus session, with the chain *category background -> default
  background -> the gradient*;
- the settings can pick the default background and the background of
  each category.

Forces at play:

- **The categories are a closed set.** `TimeLogCategory`
  (`src/genesis/category/enums.py`) has ten wire-stable values:
  `work`, `learning`, `workout`, `family`, `personal`, `housework`,
  `break`, `sleep`, `play`, `other`. They appear in iCal as
  `X-CATEGORY` and in the API as JSON strings, and the SPA mirrors
  them in `webui/src/lib/focus.ts` (`TIME_LOG_CATEGORIES`,
  `CATEGORY_LABELS`). Adding a category is a breaking change on both
  surfaces, so the per-category settings are generated from the enum
  and not written out by hand.
- **The settings page renders itself from the document.** ADR-035 and
  ADR-037 section 11 made the user's configuration a flat list of
  field descriptors and the settings page a renderer of that list: a
  new field needs no new page code. A field whose value is a *choice
  among named options* is a new kind of field, and the descriptor has
  to carry the options, or the page has to special-case a section and
  the two can drift.
- **The API owns the rules.** The layer resolution (environment ->
  YAML -> built-in default) lives in `genesis.settings`, and every
  field of the document reports its effective value, its stored value
  and the layer it came from. The fallback chain is a rule of the same
  kind: it belongs to the API, and the SPA draws what the API reports.
- **The app already serves static files.** FastAPI mounts the built
  SPA's assets at `/assets` (`src/genesis/api/static.py`). An
  app-owned mount for the app's own images is the same shape, not a
  new idea.
- **The dev server proxies two prefixes.** The Vite dev server
  forwards `/api` and `/health` to FastAPI, so a static mount outside
  those prefixes is not reachable in development until the proxy is
  extended. The images would 404 in dev, the overlay would silently
  fall back to the gradient, and the defect would look like a styling
  choice.
- **The policy already allows both options.** `img-src 'self' data:
  *` (ADR-044) allows an image of the app's own origin and an image
  of any origin. Serving the images ourselves needs no change to the
  Content-Security-Policy.
- **The values are per account, the images are per deployment.** The
  catalogue ships with the app and is the same for every account; the
  choice of a background is the account's own and lives in its
  `configs.yaml`.

## Decision

We will give the app its own catalogue of focus backgrounds, serve the
files as a static resource of the API, and let the user's
configuration name one background per session category.

### The catalogue and the files

- A new package `src/genesis/assets/` owns the images and their
  catalogue:
  - `src/genesis/assets/backgrounds/` holds the shipped images;
  - the package's `__init__.py` declares the catalogue: one
    `BackgroundOption` per image, with the value the settings store
    (`/backgrounds/<file>`), the label the picker shows and the file
    name. The catalogue is declared, not discovered, so the label of
    an image is a decision and not a derivation of its file name.
  - the package's `__init__.py` declares the **category
    associations** as well: `BUILTIN_CATEGORY_BACKGROUNDS` maps a
    category of `TimeLogCategory` to the image that category gets
    when the account has not chosen one. The mapping is declared, not
    derived: the image a category gets is a decision, and not a rule
    about file names.
  - `backgrounds_dir()` resolves the directory: the package's own, or
    the one `GENESIS_BACKGROUNDS_DIR` names, so an operator can
    supply their own images without touching the app.
- FastAPI mounts the directory at `/backgrounds`, registered before
  the SPA's catch-all so the SPA can never shadow it. The mount is
  the same shape as the `/assets` mount that serves the built bundle.
- The URL of a built-in image is `/backgrounds/<file>`: an
  app-relative path that the browser resolves against the app's own
  origin. It is the same origin in development (the dev server
  proxies `/backgrounds` to the API) and in production (the API
  serves the mount).
- The images are package data: the wheel carries them, so a
  deployment that installs the wheel has the catalogue too.
- The Vite dev server proxies `/backgrounds` to the API, next to
  `/api` and `/health`.

### The configuration

- `focus.background_url` is the **default** background. Its layers
  are the environment variable `GENESIS__FOCUS__BACKGROUND_URL` and the
  YAML layer. There is **no built-in default image**: an unset default
  means "no background" (the gradient), and the old remote Pinterest
  GIF constant is removed, so an account with nothing stored shows the
  gradient and the app no longer points a fresh user at a third-party
  host. The built-in `default.gif` is what an account *picks* in the
  settings to name a default background.
- `focus.background_<category>` is the **category's own** background,
  one field for each of the ten categories of `TimeLogCategory`. The
  YAML layer is the only layer: there is no environment variable per
  category. A category without a value of its own resolves through
  the chain below, and its reported layer is the layer that value came
  from, so the layer badge stays exact.
- **The built-in category associations** (the user's decision,
  2026-12-15) fill the gap an account leaves: a category the
  catalogue names gets that image when the account has stored
  nothing for it. The associations are:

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
  default background. A stored value still overrides the association:
  the association only fills the gap the account left.
- Both are fields of type `background`. The descriptor gains an
  `options` list, which carries the catalogue, and the settings page
  renders a type `background` field with a picker: the built-ins by
  name, and a custom URL.
- A background value is a *reference*: an absolute http(s) URL (the
  remote option that exists today) or an app-relative path (a
  built-in). The validator accepts both and refuses whitespace, an
  absolute URL without a host, a scheme-relative URL and a path that
  leaves the app's root.
- **The empty-value rule is deliberately unchanged (the user's
  decision, 2026-12-15): an empty value in a layer counts as unset,
  so the chain walks on.** An explicitly stored empty value behaves
  exactly like an unset one, and Clearing the field (the patch
  convention's `null`, ADR-038) removes the key. This is what makes
  the last step of the chain reachable: category -> association ->
  default -> gradient.

### The chain

The chain is resolved by the API, in `genesis.settings`:

1. the category's own stored background, when the account set one;
2. else the category's built-in association, when the catalogue names
   one for it;
3. else the default background: the environment variable, then the
   YAML value; an empty value in either counts as unset, so the chain
   walks on;
4. else nothing, and the overlay paints the gradient.

The default field itself keeps its own two layers (environment, then
YAML) and has no built-in image: an unset default is the gradient, and
the gradient is what a category without an association gets when the
default is unset too.

A category that sits on its association reports the built-in layer, so
the layer badge stays exact.

The SPA draws the effective value the document reports for the
session's category. It keeps one safety net: a category the document
does not know falls back to the default field, and an empty value
paints the gradient. A background that fails to load paints the
gradient, the way it does today (ADR-044): the chain selects the
image, and a broken image is not a selection.

### The settings surface

The settings page stays document-driven. The generic field renderer
(`webui/src/components/ConfigField.tsx`) gains one branch: a field of
type `background` renders a picker instead of a text input. The picker
is a control (a select of the built-ins, a custom URL field and a
preview of the current choice); the field card keeps owning the
effective value, the stored value, the layer, the save and the clear,
so there is one place that patches the document.

The `focus` section of the page therefore shows the default
background and the ten category backgrounds, each as a field of the
document. No new page code and no per-section special case.

## Status

Accepted (Gen approved the PR carrying this ADR, 2026-12-15). Task
t-anp2hb; the plan is `docs/plans/adr-045-focus-backgrounds.md`.

## Consequences

Positive:

- The app no longer depends on a third-party host for its own
  wallpaper: the built-in images ship with it and are served from its
  own origin, and the old remote default (a GIF on Pinterest) is
  removed; an account that sets nothing sees the app's own gradient.
- A fresh account is painted out of the box: the categories the
  catalogue names get their own image, with no setting to touch.
- The settings can paint a session by its category, and the chain is
  one rule in one place, resolved by the API and reported with the
  layer it came from.
- The settings page grows the feature without growing code: the
  picker is one branch of the generic field.
- The remote option stays: a user may still name any http(s) URL,
  and the policy that allows it (ADR-044) is unchanged.

Neutral:

- The document grows eleven fields in the `focus` section (the default
  and the ten categories), all generated from the enum.
- The descriptor grows an `options` list, empty for every other
  field.
- `/backgrounds` is a static path the API serves outside the version
  prefix, like `/assets` today. It is not a route, it has no OpenAPI
  entry, and the SPA has no page at that path.

Negative:

- The catalogue is a list of files in the repository. An image that is
  missing from the deployment is a 404, and the overlay falls back to
  the gradient without saying so. The catalogue is declared, so a
  missing file is a packaging mistake and not a silent difference.
- The empty-value rule is unchanged: an explicitly stored empty value
  counts as unset, so the gradient is the terminal step of the chain
  and there is no chosen "background: none" state for the default.
  Every other settings field already behaves this way, so the focus
  backgrounds follow the house rule rather than break it.
- The association sits **above** the default in the chain, so an
  account that sets a default background does not repaint the
  categories the catalogue names; it repaints the ones it does not
  (`personal` and `other`) and any category whose own value it
  clears. An account that wants a different image for a named
  category stores one for that category.
- The dev server needs the extra proxy entry, or the images 404 in
  development and the gradient hides the defect.
- The API's mount is not versioned, so a future change to the
  catalogue's layout is not covered by the `/api/v1` boundary. The
  path is stable (the file names are the contract), and the risk is
  named here.

## References

- ADR-035: the settings facade, the layers, the validation.
- ADR-037: the SPA, the CSP, the user configuration document.
- ADR-038: the patch convention the new fields follow.
- ADR-044: the fullscreen focus overlay, the background field, the
  gradient fallback.
- `src/genesis/category/enums.py`: the ten categories.
- `docs/webui-frontend-conventions.md`, `docs/webui-dev-workflow.md`.
