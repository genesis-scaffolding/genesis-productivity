# Plan: t-uir0x8 - Fullscreen focus session overlay in web UI

Branch: `se/t-uir0x8-focus-fullscreen` (worktree at
`/home/gentran/Documents/worktrees/t-uir0x8-focus-fullscreen/genesis-productivity`).
No commit, no push; the developer signs off before commit.

## Goal

Give the running focus session a striking, linkable view: a theme-aware
fullscreen overlay on the focus page that shows only the clock (count up
or count down, matching the running session), the task label and a stop
button. It opens from the focus page's `?fullscreen` URL parameter
(opened by a maximize button on the running-session card, by tapping the
desktop top bar's clock pill, or by tapping the phone's floating clock
pill), dismisses via a cross at the top right (without stopping the
session), stops the session and closes when its stop button is used, and
paints a user-configurable calming background image with a muted
theme-token gradient as the fallback. No pause, no music.

## Approach

The overlay is URL-driven linkable state (the brief names it, and the
frontend conventions put linkable state in the query string) plus a new
application component, with one new field on the existing user
configuration document.

- **The mechanism.** `?fullscreen` on `/focus`. Presence-based: any
  value turns it on (the `view` parameter's tolerance for hand-edited
  URLs). The focus page reads the parameter, renders
  `<FocusSessionOverlay .../>` last (passing the open helper the card
  uses), and the component returns `null` unless the parameter is
  present and `useRunningSession()` reports a session. It shows the
  same session the pill shows (the most recent, `sessions[0]`), so the
  overlay, the card and the pill never disagree about what is running.
- **The clock.** The component reuses the shared arithmetic from
  `webui/src/lib/focus.ts` (`sessionSeconds` picks the direction from
  `mode`: countdown shows the time left, countup the time elapsed;
  `formatClock`, `elapsedSeconds`, `remainingSeconds`,
  `sessionLabel`) and ticks with the same `useTicker(1_000)` the card
  and the pill use. No client-side timer of its own; the server's
  poll says what is running, the local clock counts the seconds.
- **Stop and dismiss.** The stop button calls the same mutation the
  card uses (`useStopFocusSession`, body `{ category: session.category }`,
  the toast on success/failure) and then clears the parameter. The
  task-completion prompt is unchanged: it is owned by the focus page,
  not by the card or the overlay, so a session that was aligned to a
  task still asks "mark the task completed?" when it is stopped from
  the overlay. The cross clears the parameter only; the session keeps
  running. Both exits drop the parameter from the current URL without
  adding a history entry (the page behind is still the focus page);
  opening pushes a history entry, so back closes the overlay.
- **The surface.** A `fixed inset-0` element sized to the dynamic
  viewport (the shell is `h-dvh`, so `100dvh` is the full effective
  height on phones) at `z-[60]`, above the vendored dialog's `z-50` and
  above the mobile bars and pill (both `z-40`). The frame never moves
  behind it (ADR-039); the overlay itself never scrolls; the stop
  button sits above `env(safe-area-inset-bottom)` and the cross above
  `env(safe-area-inset-top)`, the pattern the mobile bars already use.
  Desktop: the same fixed surface is a clean full-window takeover.
- **Theming.** The overlay is built from the token palette
  (`text-ink`, `text-ink-muted`, `bg-canvas`/`bg-panel`, `border-line`,
  `bg-danger` for the stop button): the `dark` class on `<html>`
  already flips every token, so both themes work with no second
  mechanism. The scrim over the background (a `color-mix` of the theme
  ink at a fraction of the surface) is what keeps the text readable on
  any image in either theme; it is part of the "follow the theme"
  requirement, not a decoration.
- **The background.** The image URL comes from the user configuration
  field `focus.background_url` (below). The overlay renders the image
  with `object-cover` over the whole surface, with the scrim over it.
  The gradient fallback is always the painted base layer: the image
  loads on top of it, so a failed load has no visual seam.
- **The component.** `webui/src/components/FocusSessionOverlay.tsx`,
  the application layer (it uses the api layer, a hook, lib helpers
  and a vendored button; the import direction stays one-way
  downwards). It is not a dialog: it is not centred, it is not bounded
  by `DIALOG_BOUND`, it is not a `Dialog` at all. The `ui/` layer is
  untouched.

## Files / areas touched

Frontend (`webui/src`):

1. `components/FocusSessionOverlay.tsx` (new) - the overlay: the
   background layers, the clock, the label, the stop button, the
   cross; the stop and dismiss handlers; the image-error fallback
   state.
2. `components/FocusOverlayBackground.tsx` (new, small) - the
   background: the gradient base, the image with `onError`, the
   scrim. Kept separate so the one fallback decision
   (`loaded ? image : gradient`) is the overlay's only concern and the
   image failure state stays local.
3. `routes/focus.tsx` - read the `fullscreen` parameter, render the
   overlay, and own the open/close helpers (clear the parameter on
   stop and on dismiss, push it on open).
4. `components/FocusSessionCard.tsx` - a new `onOpenFullscreen` prop
   and a ghost icon button at the upper right of the card header,
   beside the clock (lucide `Maximize2` if it is in the pinned
   lucide-react, else the nearest expand icon; aria-label "Open the
   fullscreen session") that calls the page's open helper.
5. `components/FocusClock.tsx` - the pill's `Link` gets the
   `?fullscreen` parameter on its `to` (wide and compact forms; the
   nested stop button is unchanged: it stops propagation).
6. `components/MobileFocusPill.tsx` - the pill's `Link` gets
   `?fullscreen` on its `to`.
7. `routes/focus.test.tsx` - new unit tests (below).
8. `components/FocusClock.test.tsx` - a test that the pill links to
   the focus page with the parameter.

Backend:

9. `src/genesis/settings/facade.py` - the field: add
   `focus.background_url` to `_FIELD_SPECS` and to
   `user_config()`; the env var constant
   `GENESIS__FOCUS__BACKGROUND_URL`; a `focus` entry in `SECTIONS`;
   the layer resolution (env -> YAML -> empty default); the validator
   call in `_validate_value`.
10. `src/genesis/settings/validation.py` - `validate_focus_background_url`:
    empty is allowed (the gradient); a non-empty value must be an
    http(s) URL with a host and no whitespace (the
    `validate_ntfy_url` rule, minus the non-empty requirement).
11. `src/genesis/settings/__init__.py` - re-export the new validator.
12. `src/genesis/api/schemas.py` - `focus: dict[str, Any] | None =
    None` on `UserConfigPatch`.
13. `src/genesis/api/static.py` - `img-src 'self' data: *` in
    `CONTENT_SECURITY_POLICY` (the only policy change).

Tests:

14. `tests/test_user_config_unit.py` - extend
    `test_the_document_carries_every_field` with the new path; a patch
    set/clear case; the env-override case; the invalid-URL case
    (rejected, file unchanged).
15. `tests/test_api_session.py` - `test_the_document_reports_the_fields`
    asserts the new path is present (a membership assertion, no
    reordering).
16. `tests/test_api_static.py` - an assertion that `img-src` allows
    arbitrary origins (the one-line security relaxation, pinned).

Docs (proposed in the code review, per the repo's docs rule):

17. `docs/plans/t8-focus-fullscreen-overlay.md` - this plan, copied in.
18. `docs/adr/adr-044-fullscreen-focus-overlay.md` - already written
    in the worktree (Proposed).

Not touched: `webui/src/components/ui/*` (vendored), `App.tsx` (the
shell keeps drawing; the overlay covers it), `providers/*` (no new
provider: the overlay state is URL state, and the image URL is server
state), the Streamlit surface (frozen).

## Settings + background image

Where the URL lives and how it is read:

- Stored as `focus.background_url` in the account's `configs.yaml`,
  the YAML layer of the existing layer resolution
  (env `GENESIS__FOCUS__BACKGROUND_URL` -> YAML -> built-in default).
  The default is empty: the gradient.
- It is one descriptor on the user configuration document
  (section `focus`, key `background_url`, type `string`, clearable,
  label "Focus overlay background image URL"). The settings page
  renders it with the existing generic `ConfigField` - effective
  value, stored value, layer badge, save and clear - with no new page
  code. A new `focus` section appears on the page, so
  `sectionTitle` in `routes/settings.tsx` gains a `"focus"` case that
  returns "Focus".
- Read on the focus page through the `useUserConfig()` query: the
  route guard already fetches the document for every page, the patch
  mutation writes the document back into the cache, so the overlay
  sees a URL saved from the settings page on the next render with no
  extra request.

Exact fallback behaviour:

- **URL empty or not set** (default, or cleared): no image is
  requested at all. The surface is the gradient.
- **Image fails** (404, DNS failure, refused connection, any
  `onError` on the image): the overlay sets a local failed state and
  the image is dropped; the surface is the gradient. The error is
  silent: a broken wallpaper is not a page error, and the dev
  harness's "failed request" report is the one that catches it during
  verification. No retry, no console noise beyond the browser's own.
- **Gradient**: a muted two-stop vertical gradient built from the
  theme tokens (a `color-mix` of the theme ink with the canvas, dark
  stop lighter than the light stop), plus the same scrim used over a
  successful image. It is painted as the base layer always, so the
  image loading on top never flashes.
- **Validation**: the API rejects a non-empty value that is not an
  http(s) URL with a host, or that contains whitespace, with a 422
  the settings page already shows verbatim. An empty value is the
  explicit clear (the patch convention's `null`), not a validation
  target.

## CSP / image loading

- **Prod**: every response the app serves carries
  `CONTENT_SECURITY_POLICY` from `src/genesis/api/static.py`. Its
  `img-src 'self' data:` forbids an arbitrary-origin image, so the
  feature cannot work in the deployed build as is. The change is one
  line: `img-src 'self' data: *`. The image origin is user-chosen and
  unknowable, so an allowlist is not possible and a blanket origin is
  the smallest rule that does the job. An `<img>`/background pixel
  cannot read the page it is drawn on, so the relaxation costs one
  directive; it stays in the single audited constant, and
  `tests/test_api_static.py` pins it (every-response check,
  no-inline-script check, plus a new `img-src` assertion).
- **Dev**: the Vite dev server answers the browser's page requests
  itself and emits no CSP header; only the proxied `/api` responses
  carry the policy (from the FastAPI behind the proxy). The dev
  instance therefore never blocks the image, and it can never break
  the production policy - but it also can never prove the prod
  change. The gap is closed two ways: the unit test above, and a
  one-off prod-build check during verification (below): build the SPA,
  serve it with `make prod` (or uvicorn on the built `webui/dist`),
  confirm the header on `/` carries the new `img-src`, and that the
  overlay loads a remote image through it. The dev loop itself needs
  nothing.

## QA plan

In-repo gates (all must pass, in the worktree):

- `make webui-typecheck`
- `make webui-lint`
- `make webui-test`
- `make test`
- `make check` (the Python gate plus the SPA gate, which re-runs
  install, typecheck, build, lint, test)

Unit tests added or extended (named above): the focus page overlay
tests, the pill link test, the settings field tests
(`tests/test_user_config_unit.py`), the user-config document test
(`tests/test_api_session.py`), the CSP test (`tests/test_api_static.py`).
The existing `boundaries` and `api-paths` SPA tests keep passing
without changes; they are part of `make webui-test`.

Browser verification, per `docs/webui-dev-workflow.md`, on the dev
instance (fixture data carries a running countup session, "The spec",
started `now`):

1. `make dev-up`, and first a baseline picture of the unchanged thing:
   `make webui-shot ROUTE=/focus WIDTHS=390,1440`.
2. Drive the interactions with `playwright-cli` (log in from the form
   with `dev_user` / `dev_password`; snapshot, act, snapshot,
   screenshot):
   - maximize: on `/focus`, tap the maximize button on the running
     session's card. The URL gains `fullscreen`; the overlay is up
     (clock, label, stop). The snapshot says what it says; the
     picture says it covers the frame.
   - stop: tap the stop button in the overlay. The session is gone
     (card list says "No active sessions"), the URL has no
     `fullscreen`, and the toast says it is stopped. With the
     fixture's task-aligned session, the completion prompt appears -
     assert it.
   - dismiss: start a session again, open the overlay, tap the cross.
     The URL has no `fullscreen`; the card is still there and still
     ticking (dismiss did not stop the session).
   - desktop widget: at 1440, from any other page (e.g. `/tasks`),
     tap the top bar pill. The navigation lands on `/focus?fullscreen=1`
     with the overlay open.
   - phone widget: at 390, tap the floating pill at the top of the
     screen. The navigation lands on `/focus?fullscreen=1` with the
     overlay open.
   - back button: with the overlay open, the browser back closes it
     (the parameter is gone, the page and the session are still there).
   - settings: on `/settings`, save a URL in the new field; reopen the
     overlay and the image is there. Then the fallback: set the field
     to a URL that 404s (or clear it) and the gradient shows instead;
     in both cases the text stays readable.
3. Pictures of the changed thing, at the widths it changes at, in both
   themes: `make webui-shot ROUTE="/focus?fullscreen=1" WIDTHS=390,1440`
   and the same with `GENESIS_DEV_THEME=dark`. The screenshot harness
   reports console errors and failed requests; a page that reported
   problems is not a clean page. (For the fallback pictures, the
   failing image request is the one the report is expected to name.)
4. The frame: the overlay up, the frame behind must not scroll or
   shift - `make webui-probe` runs the committed probes; look at the
   overlay's own picture for the frame rule.
5. The one-off prod check for the CSP (above): `make webui-build`,
   serve the built SPA from FastAPI, verify the header and the image
   through it at least once.
6. Hand Gen the dev URL (`make dev-info`) so the user can see it, and
   when done: `make dev-reset` (the stop and the settings patch wrote
   to the instance) and `make dev-down`. Leave no dev instance
   running.

## Risks / open decisions

- **The one-line CSP relaxation** (the ADR's "The policy" decision):
  `img-src ... *` lets any origin draw pixels on the app's surface. It is the
  smallest rule the feature allows, it is pinned by a test, and it is
  the point of the ADR's gate. Confirming it here is the main thing
  this plan asks Gen to approve.
- **The parameter is `?fullscreen`, presence-based** (any value
  turns it on). Alternatives considered: a new route `/focus/fullscreen`
  (rejected: it would carry the shell along, and the brief calls for
  an overlay on the focus page), `?focus=1` (rejected: `focus` would
  collide with the page's own vocabulary and reads as "the focus
  page").
- **`focus.background_url` as a first user-config field that no
  Python code consumes.** The document design anticipated new
  sections; this is the first section whose only consumer is the SPA.
  The ADR records it; if Gen would rather it be a device-local
  `localStorage` preference (like the theme) instead of a per-account
  setting, the settings surface and the API change drop out and only
  the overlay and the links change. The brief said "in settings",
  which is why the document field is the default proposal.
- **One session shown.** With several sessions running, the overlay
  shows the most recent, the pill's rule. No way to point it at
  another; the card's maximize button opens the same one. If that is
  wrong, it is a small follow-up, not a plan change.
- **The overlay covers the shell.** The sidebar, the top bar and the
  mobile bars stay mounted and keep polling behind the overlay; the
  session's poll keeps the clock live, which is the point. No state
  is lost while it is up.
- **Theme switching while the overlay is up.** The tokens flip under
  it instantly (the `dark` class is on the root). No work needed; the
  scrim and the gradient follow.
- **Scope check.** The change is one page, one component, two link
  targets, one config field and one policy line. It is the task as
  briefed; nothing here forces a bigger shape. No new dependency, no
  new npm package, no API route, no new provider.

## Addendum (approved in session, 2026-12-14)

- Settings field helper text: one line under the `focus.background_url`
  field recommending around 2560px wide (roughly 2x the screen), and
  noting that much larger images (e.g. 16MP) download and decode
  slower and use more memory. No client-side downsampling in this
  task; if the cost ever actually hurts it is a small follow-up.

## Addendum 2 (approved in session, 2026-12-14, 21:24)

- The built-in default of `focus.background_url` is the user's
  wallpaper, `https://i.pinimg.com/originals/6f/b9/68/6fb968d062567bde0917bec7d12fe8b4.gif`
  (constant `DEFAULT_FOCUS_BACKGROUND_URL` in `src/genesis/settings/facade.py`),
  not the empty string. The layer resolution becomes
  env -> YAML -> built-in wallpaper. A failed load of the default
  still falls back to the gradient, the way any failed load does.
- Consequence, accepted by Gen: clearing the field in Settings now
  resets to the built-in wallpaper, not to the plain gradient. The
  gradient remains reachable as the load-failure fallback.
- The unit test that pinned the default was updated to pin the
  wallpaper; the ADR's "The background" section was corrected to match
  (the ADR is this task's own, still Proposed).
