# Plan: adr-049 - Background music on the fullscreen focus page

Task: t-o3cl2g ("Add the ability to play background music to the
fullscreen focused page"). Branch: `se/t-o3cl2g-focus-music`. Nothing
is implemented yet; this is the plan and the ADR that goes with it.

ADR: `docs/adr/adr-049-focus-music.md` (Proposed, written with this
plan).

## Goal

The fullscreen focus overlay gets sound.

- The app ships three free music tracks and serves them as static
  resources of its own.
- The settings page picks one of them (or none).
- The music loops and plays only while the fullscreen focus overlay
  is displayed. It stops when the overlay goes away: the cross, the
  stop button, the session ending, the page being left.
- The autoplay policy is answered, not fought: when the browser
  refuses to start the music, the overlay says so and offers a tap.
- The lock screen bonus: the Media Session API is used where the
  browser has it, and the limit of what the app can promise is named.

## What I investigated (the current state)

**The overlay, end to end.**

- `webui/src/routes/focus.tsx`: the page reads `?fullscreen` from the
  URL (presence based), takes the most recent running session
  (`sessions[0]`), and renders
  `<FocusSessionOverlay session={overlaySession} imageUrl={...} onClose={...} onStopped={...} />`
  when the parameter is present and a session is running. The
  overlay is therefore mounted and unmounted by the page, and its
  lifetime is the lifetime of that condition.
- `webui/src/components/FocusSessionOverlay.tsx`: a fixed element
  (`inset-0`, `h-dvh`, `z-[60]`) with three things on it: the clock,
  the task label and the stop button, plus the cross in the top
  right. ADR-044 says "exactly three things" and "no music; the
  brief rules both out"; this task replaces that count.
- `webui/src/components/FocusOverlayBackground.tsx`: the gradient base
  and the image over it, with the `onError` fallback to the gradient.
  The pattern this task follows for a broken asset: drop it, keep
  the surface.

**How settings are stored and edited today.**

- Storage: the account's `configs.yaml`. The `SettingsFacade`
  (`src/genesis/settings/facade.py`) is the only writer; it resolves
  the layers (environment -> YAML -> built-in default), validates an
  edit, writes the file atomically and reports the new state.
- The document: `GET /api/v1/user-config` returns a flat list of
  field descriptors (`path`, `section`, `key`, `label`, `type`,
  `value`, `stored`, `source`, `env_var`, `clearable`, `readonly`,
  `help`, `options`); `PATCH /api/v1/user-config` patches it
  (ADR-038 convention P: absent = untouched, `null` = clear, value =
  set, unknown = 422). The settings page renders itself from the
  document: `webui/src/routes/settings.tsx` maps the fields onto
  `webui/src/components/ConfigField.tsx`, which owns the effective
  value, the stored value, the layer badge, the save, the clear and
  the 422 message.
- The field types today: `string`, `integer`, `boolean` and
  `background` (`webui/src/api/types.ts`, the `type` of
  `ConfigFieldOut` in `src/genesis/api/schemas.py`). The `background`
  type is the one ADR-045 added: it carries an `options` list, and
  `ConfigField.tsx` renders it with a picker
  (`webui/src/components/BackgroundPicker.tsx`).
- The `focus` section already exists (`SECTIONS` in the facade, the
  `focus` key of `UserConfigPatch` in the schemas), and the settings
  page already titles it "Focus". A new field needs no new section.

**How static assets are served today.**

- `src/genesis/assets/__init__.py` owns the backgrounds: the declared
  catalogue (`BUILTIN_BACKGROUNDS`, one `BackgroundOption` per
  image), the declared category associations, and `backgrounds_dir()`
  with the `GENESIS_BACKGROUNDS_DIR` override.
- `src/genesis/api/static.py` mounts that directory at `/backgrounds`
  (`register_backgrounds`), with `OptionalStaticFiles` so a missing
  directory answers 404 and not 500. `src/genesis/api/app.py` calls
  it before `register_spa(app)`, so the SPA's catch-all never shadows
  it.
- `vite.config.ts` proxies `/backgrounds` to the API, next to `/api`
  and `/health`.
- `pyproject.toml` carries the images as package data:
  `genesis = ["assets/backgrounds/*.gif"]`.
- The Content-Security-Policy (`CONTENT_SECURITY_POLICY` in
  `src/genesis/api/static.py`, ADR-037 section 3, pinned by
  `tests/test_api_static.py`) is `default-src 'self'; script-src
  'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: *;
  font-src 'self' data:; connect-src 'self'; object-src 'none';
  base-uri 'none'; frame-ancestors 'none'`. There is no `media-src`,
  so `default-src 'self'` governs media: an audio file of the app's
  own origin loads, a remote one does not. **The bundled tracks need
  no relaxation of the policy.**

**The browser's rules (researched, because the repo cannot answer
them).**

- `HTMLMediaElement.play()` returns a promise that is rejected with
  `NotAllowedError` when the browser refuses script-initiated
  playback; a site "should not present a user interface that assumes
  playback has begun automatically" (MDN, `HTMLMediaElement.play()`).
- Chrome's autoplay policy: "Muted autoplay is always allowed.
  Autoplay with sound is allowed if the user has interacted with the
  domain, the media engagement index threshold is crossed (desktop),
  or the site has been added to the home screen or installed as a PWA"
  (Chrome for Developers, "Autoplay policy in Chrome").
- The Media Session API "provides a way to customize media
  notifications": it carries the metadata and the action handlers for
  the platform's media keys and the lock screen. MDN marks it "Limited
  availability", so it is used where it exists and skipped where it
  does not (MDN, "Media Session API").

**The state of the gates on this branch (measured, 2026-12-15, HEAD
`fc76899`, the branch is `origin/master` and nothing else).**

    uv run pytest -q -m "not integration"   -> 1338 passed, 115 deselected (47.5s)
    uv run ruff check src/ tests/           -> 7 errors, all pre-existing
    uv run ruff format --check src/ tests/  -> 5 files would be reformatted, all pre-existing
    uv run pyright src/ tests/              -> 4 errors, all pre-existing
    npm run typecheck                       -> clean
    npm run lint                            -> clean
    npm run test                            -> 68 files, 592 tests passed
    npm run build                           -> built

The pre-existing failures, in full:

- `uv run ruff check src/ tests/`: `src/genesis/api/routers/productivity.py`
  (I001 at line 21, F841 at 1792), `src/genesis/stats/scorecard.py`
  (B007 at 610), `tests/test_stats_scorecard.py` (E501 at 169, 171,
  207, 212).
- `uv run ruff format --check src/ tests/`: `src/genesis/api/routers/productivity.py`,
  `src/genesis/core/facade.py`, `src/genesis/stats/scorecard.py`,
  `src/genesis/stats/store.py`, `tests/test_stats_scorecard.py`.
- `uv run pyright src/ tests/`: three in
  `src/genesis/api/routers/productivity.py` (1857, 1870 and one more)
  and one in `src/genesis/stats/scorecard.py` (239).

None of the files this task touches is in those lists, so the
implementer's own edits can be clean.

## Approach

1. The app ships three tracks and serves them the way it serves the
   backgrounds (ADR-045): a declared catalogue, a static mount, a dev
   proxy, package data.
2. The settings document grows one field of a new type (`music`) in
   the existing `focus` section. The descriptor already carries
   `options`, so the settings page grows a picker and no page code.
3. The audio element lives in the overlay, so the play and stop
   lifecycle is the overlay's own mount and unmount.
4. The autoplay refusal is a state the overlay shows, with a tap to
   start the music.
5. The Media Session API is used where the browser has it. The
   "keeps playing when the phone is locked" part is the browser's
   behaviour and the plan says so instead of pretending.

### The three tracks and where the files live

| file | label | the mood it is for |
|---|---|---|
| `src/genesis/assets/music/focus-flow.mp3` | Focus Flow | a calm, even pad for a working session |
| `src/genesis/assets/music/deep-rain.mp3` | Deep Rain | rain and distant thunder, a session with no shape |
| `src/genesis/assets/music/night-hum.mp3` | Night Hum | a low, warm drone for a long or night session |

The catalogue is declared in `src/genesis/assets/__init__.py` beside
the backgrounds: one `MusicOption` per track, with the value the
settings store (`/music/<file>`), the label the picker shows and the
file name. `music_dir()` resolves the directory: the package's own,
or the one `GENESIS_MUSIC_DIR` names, the same escape hatch the
backgrounds have.

The files are the developer's, the way the background images were
(ADR-045: "the images are named and described, not produced. They are
content and Gen supplies them"). What the app needs of them:

- an mp3 (the format the brief names), 44.1 kHz, stereo or mono;
- authored to loop without a seam, so the `loop` attribute is not
  heard as a restart;
- small: about 2 to 4 MB each, so the app stays light;
- free to use and to redistribute (CC0 or a licence the developer
  accepts), and the licence recorded next to the file or in the
  ADR.

If a track is missing from a deployment, the mount answers 404 and
the overlay is silent. The picker still lists it (the catalogue is
declared, not discovered), and the music button shows that the track
failed to play. A missing track is a packaging mistake, not a silent
difference.

### How the tracks are served

- `src/genesis/api/static.py`: `register_music(app)` mounts
  `music_dir()` at `/music` with `OptionalStaticFiles`, the same
  shape as the `/backgrounds` mount, so a missing directory answers
  404 and not 500. `src/genesis/api/app.py` calls it before
  `register_spa(app)`, so the SPA's catch-all never shadows it.
- `vite.config.ts`: the dev proxy gains `/music`, next to `/api`,
  `/health` and `/backgrounds`. Without that entry the tracks 404 in
  development and the music is silent there only, which is the
  single most likely thing to be forgotten.
- `pyproject.toml`: `[tool.setuptools.package-data]` gains
  `assets/music/*.mp3`, so the wheel carries the tracks.
- The Content-Security-Policy is **unchanged**. `default-src 'self'`
  governs `media-src`, so a track of the app's own origin loads. A
  test pins that, so a later relaxation is a deliberate act.

### The settings mechanism

The existing mechanism, used as it is: the user's configuration
document (`configs.yaml`), read through `GET /api/v1/user-config` and
patched through `PATCH /api/v1/user-config`.

One new field:

| | |
|---|---|
| path | `focus.music_track` |
| section | `focus` (existing) |
| key | `music_track` |
| type | `music` (new) |
| label | `Focus music` |
| layers | `GENESIS__FOCUS__MUSIC_TRACK`, then the YAML value, then nothing |
| clearable | yes (`null` removes the key) |
| default | **nothing: an unset track is silence** |
| options | the three tracks |

- The value is a *reference*, like the background's: an app-relative
  path (`/music/night-hum.mp3`) or an absolute http(s) URL. The
  remote form is what lets a later source (a radio stream, a
  playlist) be stored without a new shape; the picker does not offer
  it yet, which is what the brief says.
- An empty value in a layer counts as unset, the house rule every
  other field follows. So "no music" is the state an account is in
  until it picks a track, and the Clear button is how it gets back
  there.
- The validator: `validate_focus_music_track` in
  `src/genesis/settings/validation.py`, the same rules as
  `validate_focus_background_url` (no whitespace, an http(s) URL with
  a host, no scheme-relative URL, a path that stays inside the app's
  root, the empty value is valid and means unset) with the music's
  own wording. The shared part of the two validators is extracted
  into one private helper, so the messages do not drift.
- The wire contract grows the type value `music` and nothing else:
  the descriptor already carries `options` (ADR-045), and the `type`
  is a free-form string on the wire. `ConfigFieldOut` and
  `ConfigOptionOut` need a docstring, not a field.
- The settings page grows no page code. `ConfigField.tsx` gains one
  branch (`field.type === "music"` renders the picker) and
  `webui/src/components/MusicPicker.tsx` is the picker: a select of
  the three tracks by name, plus "None (silent)". The field card
  keeps owning the draft, the save, the clear and the 422 message,
  so there is one place that patches the document.

### The play and stop lifecycle

- The audio element lives in `webui/src/components/FocusMusic.tsx`, a
  component of the overlay. The overlay renders it, so:
  - the overlay mounts -> the music starts (or asks to start);
  - the overlay unmounts -> the music stops, immediately.
- Every exit of the overlay is an unmount, so every exit stops the
  music: the cross (the page drops the parameter), the stop button
  (the session ends and the overlay goes with it), the session
  ending on its own, and the account leaving the focus page.
- Nothing else in the app plays sound: there is no provider, no
  global player, no music on the focus page without the overlay.
- The track loops (`loop` on the element) and plays at half volume.
- The track URL is read from the document the way the background is:
  `webui/src/lib/focus.ts` grows `focusMusicTrack(values, options)`,
  which returns the effective value and the label of the chosen
  track. `lib/` may not import the API layer, so the options come in
  as a plain `{ value, label }` array.
- The overlay shows one more control than ADR-044 listed: the music
  button, in the bottom left, a 44 by 44 target like the cross and
  the stop button (`docs/webui-mobile-first.md`). It says what the
  music is doing: "Music on", "Music off", or "Tap for music".

### The autoplay policy

The chosen approach, in one sentence: **ask for playback as soon as
the overlay is up, and treat a refusal as a state the overlay shows
with a tap to start it.**

- The overlay calls `play()` on mount. When the browser allows it
  (the usual case: the overlay was opened by a click, and Chrome's
  policy allows autoplay with sound after an interaction with the
  domain), the music plays.
- When the browser refuses (`NotAllowedError`), the overlay shows the
  music button as "Tap for music". The next tap on that button is a
  user gesture, so the `play()` it makes is allowed, and the music
  starts. This is the case of the overlay opened by the
  `?fullscreen=1` URL, by a reload, or by the poll that reports a
  session: none of those is a gesture, and the tap is the answer.
- The rejected promise is caught, and a synchronous throw from
  `play()` is caught too, so a browser that refuses in an unusual way
  does not break the overlay.
- Rejected: starting muted and unmuting on the next gesture. Muted
  autoplay is always allowed, so it would start every time, but the
  music would then appear out of nowhere at the next tap, and it
  would hide the refusal instead of answering it.
- Rejected: a service worker or a Web Audio graph. Neither is needed
  to play a file the app serves, and both cost more than the problem
  they solve.

### The lock-screen bonus: the decision

The brief's bonus is "this music can remain playing when they lock
their phone running the app", and it says it is not necessary if it
takes too much effort. Here is what that would take, and what the
plan does.

What it would take:

1. **The Media Session API.** `navigator.mediaSession.metadata` with
   the track's name, `navigator.mediaSession.playbackState`, and
   `setActionHandler("play" | "pause" | "stop")` wired to the audio
   element. That is what puts the track on the lock screen and on the
   OS media keys, on the browsers that have the API (MDN marks it
   "Limited availability": Chrome and Safari have it, Firefox is
   partial). It is about thirty lines and no new dependency.
2. **The browser keeping the audio alive.** That part is not the
   app's code. A playing media element is not frozen with the tab,
   and the browsers that keep media playing when the screen is off
   do so on their own. iOS is stricter: the audio keeps playing when
   the screen locks only if the playback was started from a user
   gesture, and the page itself is suspended. The app cannot force
   any of this.
3. **A service worker: not an option.** A service worker has no
   audio output. It can cache the tracks for offline use (a
   different feature), it cannot play them.

The decision: **the plan implements the Media Session part (it is
cheap and it is the part the app owns) and states plainly that
"the music keeps playing while the phone is locked" is the browser's
behaviour, not a promise.** The overlay's music button and the media
session's playback state are kept in step, and the handlers are
removed when the overlay unmounts, so the lock screen never shows a
track the app is not playing.

So: the bonus is taken as far as the app can take it, and the rest
is named as the browser's business.

## Files and areas touched

Backend:

1. `src/genesis/assets/__init__.py` - the music catalogue
   (`MusicOption`, `BUILTIN_MUSIC`), `MUSIC_URL_PREFIX`, `music_dir()`
   and the `GENESIS_MUSIC_DIR` override; the package docstring grows
   a paragraph about the music.
2. `src/genesis/assets/music/*.mp3` (new) - the three tracks (the
   developer's files).
3. `src/genesis/api/static.py` - `register_music(app)`, the `/music`
   mount, reusing `OptionalStaticFiles`.
4. `src/genesis/api/app.py` - call `register_music(app)` before
   `register_spa(app)`.
5. `src/genesis/settings/validation.py` -
   `validate_focus_music_track`, and the shared reference validation
   extracted out of `validate_focus_background_url`.
6. `src/genesis/settings/facade.py` - the field `focus.music_track`
   (section `focus`, key `music_track`, type `music`), the
   `MUSIC_OPTIONS` list, the layer resolution, and the `music` branch
   of `_validate_value`.
7. `src/genesis/api/schemas.py` - the docstrings of
   `ConfigOptionOut` and `ConfigFieldOut` (the type gains the value
   `music`; no field is added).
8. `pyproject.toml` - the package data for `assets/music/*.mp3`.

Frontend:

9. `webui/src/api/types.ts` - `ConfigFieldType` gains `music`; the
   docstring of `ConfigOption` and of `ConfigField.options`.
10. `webui/src/lib/config.ts` - `ConfigFieldKind` gains `music`, and
    `configEffectiveLabel` says "silent" for a music field with no
    value (the way it says "the gradient" for a background).
11. `webui/src/lib/focus.ts` - `focusMusicTrack(values, options)`:
    the effective track and its label.
12. `webui/src/components/MusicPicker.tsx` (new) - the picker of a
    music field.
13. `webui/src/components/ConfigField.tsx` - the `music` branch.
14. `webui/src/components/FocusMusic.tsx` (new) - the audio element,
    the play and stop lifecycle, the autoplay state, the media
    session, and the music button.
15. `webui/src/components/FocusSessionOverlay.tsx` - the `musicUrl`
    and `musicLabel` props, the music button's place, the new
    component.
16. `webui/src/routes/focus.tsx` - the document's music field feeds
    the overlay.
17. `vite.config.ts` - the `/music` dev proxy.

Tests:

18. `tests/test_user_config_unit.py` - the field, its layers, its
    options, the clear, the validation.
19. `tests/test_api_static.py` - the mount, the SPA fallback, the
    missing directory, and the policy on a music response.
20. `webui/src/lib/focus.test.ts` - `focusMusicTrack`.
21. `webui/src/components/ConfigField.test.tsx` - the music picker
    renders the options, saves the chosen value and clears the field.
22. `webui/src/components/FocusMusic.test.tsx` (new) - the element
    plays on mount, loops, stops on unmount, and the refused case
    shows the tap and plays on the click.
23. `webui/src/routes/focus.test.tsx` - the overlay mounts the music
    with the track the document reports, and the music stops when the
    overlay goes.

Docs:

24. `docs/adr/adr-049-focus-music.md` (new) - written with this plan.
25. `docs/plans/adr-049-focus-music.md` (new) - this plan.

Not touched: `webui/src/components/ui/*` (the vendored shadcn layer),
the Streamlit surface (`src/genesis/ui/`, frozen), the API's routes
(no new endpoint: the catalogue travels in the configuration
document), `webui/src/providers/*` (the music is not app-global state:
one component owns it), and the existing ADRs (ADR-044 is not edited;
ADR-049 names the change).

## Steps

1. Add the three tracks to `src/genesis/assets/music/` and the
   catalogue to `src/genesis/assets/__init__.py`; add
   `register_music()` in `src/genesis/api/static.py` and wire it in
   `src/genesis/api/app.py`; add the package data in `pyproject.toml`;
   add the `/music` proxy in `vite.config.ts`. Check the mount
   answers 200 for a file before going on.
2. Add `validate_focus_music_track` in
   `src/genesis/settings/validation.py` (with the shared reference
   validation extracted) and its unit tests.
3. Add the field `focus.music_track` to the `focus` section in
   `src/genesis/settings/facade.py`: the spec, the options, the
   layers, and the `music` branch of `_validate_value`.
4. Extend the Python tests (18, 19).
5. In the SPA: the types (9, 10), the helper (11), the picker and
   the field branch (12, 13), the music component (14), the overlay
   and the page (15, 16), the dev proxy (17).
6. Extend the SPA tests (20-23).
7. Run the QA plan below, in the dev instance and against the prod
   build.
8. Write the ADR's status line once the developer signs off.

## The rework round (2026-12-19)

The feature was reviewed on the LAN against the dev instance, and
four changes came out of the review. This is the plan for them.

1. **Merge master and reconcile the settings placement.** `git fetch
   origin && git merge origin/master`. The settings page is a set of
   category tabs now (ADR-047), and the music has to land in the
   focus tab beside the backgrounds. The music's ADR is renumbered
   from 048 to 049: master took 048 for the structured tags, and an
   ADR number is never reused.
2. **A track per session type, with the default as the fallback.**
   The music fields follow the background fields (ADR-045): a default
   track and one track per category, and the chain is the category's
   own track, else the default, else silence. The picker offers a
   custom URL, the way the background picker does.
3. **The autoplay switch.** A new field `focus.music_autoplay`, on
   by default. With it off, the overlay asks for nothing and the
   button starts the music.
4. **The scrim follows the theme.** The scrim over the background
   image lightened the image in the dark theme, where the text is
   white. The scrim is a token now (`--focus-scrim`), and the dark
   theme darkens the image (ADR-044 already decided the scrim is
   theme-tinted; the implementation did not honour it).

The files this round touches:

- `src/genesis/settings/facade.py` - the two new field specs, the
  chain of the category tracks, the autoplay switch, and the options
  that carry the unset choice.
- `webui/src/lib/focus.ts` - `focusMusicTrack` walks the chain with
  the category, and `focusMusicAutoplay` reads the switch.
- `webui/src/components/MusicPicker.tsx` - the custom URL and the
  unset choice.
- `webui/src/components/FocusMusic.tsx` - the autoplay.
- `webui/src/components/FocusSessionOverlay.tsx` - the scrim token
  and the autoplay prop.
- `webui/src/routes/focus.tsx` - the category and the autoplay.
- `webui/src/routes/settings.tsx` - the two music groups of the
  focus tab.
- `webui/src/styles/index.css` - the `--focus-scrim` token.
- `tests/test_user_config_unit.py`, `webui/src/lib/focus.test.ts`,
  `webui/src/components/FocusMusic.test.tsx`,
  `webui/src/components/ConfigField.test.tsx`,
  `webui/src/routes/focus.test.tsx`,
  `webui/src/routes/settings.test.tsx` - the tests of the above.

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
The failures listed under "What I investigated" are pre-existing (they
come from the scorecard work that landed on master) and this task
does not fix them and does not let them block.

The rule for this task: the gate must be **no worse than this
baseline**. Run the commands before the change and after it, and
compare the lists. Do not run `make lint` (it runs ruff with `--fix`
and would rewrite files that belong to other work); use the read-only
`uv run ruff check src/ tests/` and fix only the files this task
touches. None of the files this task touches is in the pre-existing
drift list, so the implementer's own edits can be clean.

What must pass after the change: `make test` (1338 + the new tests),
`npm run typecheck`, `npm run lint`, `npm run test` (592 + the new
tests), `npm run build`, and the ruff and pyright lists must be no
longer than the baseline above.

### The browser (per `docs/webui-dev-workflow.md`)

1. `make dev-up` and `make dev-info`. Take the baseline picture
   before touching anything: `make webui-shot ROUTE=/focus
   WIDTHS=390,1440`.
2. Drive it with `playwright-cli` (log in with `dev_user` /
   `dev_password`): on `/focus`, open the overlay from the running
   session's maximize button. The fixture stores no track, so the
   overlay is silent and the music button says "Tap for music" (the
   overlay was opened by a click, so the play may already be
   allowed; check which it is and report it).
3. In Settings, pick "Night Hum" in the Focus section, save, reopen
   the overlay: the music plays and loops. The audio cannot be
   heard in a headless browser, so assert on the element: the
   `<audio>` is there, its `src` is `/music/night-hum.mp3`, it is not
   paused, and the network log shows the request for the mp3 with a
   200.
4. Close the overlay (the cross): the `<audio>` is gone from the DOM
   and the mp3 request is not repeated. Open it again: the music
   starts again.
5. `make webui-shot ROUTE="/focus?fullscreen=1" WIDTHS=390,1440` and
   the same in the dark theme. The screenshot harness reports the
   console errors and the failed requests: a page that reported
   problems is not a clean page. The music button must fit its
   place at 390 and must not collide with the stop button.
6. `make webui-probe` (the committed probes: the frame never scrolls,
   the header fits, the columns stay put).
7. The production check (the dev server never enforces the CSP and
   never serves the mount the way FastAPI does): `make webui-build`,
   then `uv run uvicorn genesis.api.app:app --host 127.0.0.1 --port
   8795`, then `curl -sSI http://127.0.0.1:8795/music/night-hum.mp3`
   (200, `content-type: audio/mpeg`, the CSP header still
   `default-src 'self'` and no `media-src` relaxation) and open
   `/focus?fullscreen=1` through that server to see the track load;
   stop the server afterwards.
8. `make dev-reset` (the settings patch wrote to the instance) and
   `make dev-down` when done. Leave no dev instance running.

### The tests this task adds

- `tests/test_user_config_unit.py`: the document carries
  `focus.music_track`; with nothing stored and no environment value
  the track is unset and the layer is the default; the environment
  override wins and reports the environment layer; a stored value
  reports the YAML layer; an explicitly stored empty value counts as
  unset; the options are the three tracks; a patch sets the track
  and a `null` clears it; a remote URL is accepted and a bad value
  is refused with the file unchanged.
- `tests/test_api_static.py`: `/music/<file>` is served by the mount
  with `content-type: audio/mpeg`; the SPA fallback never answers
  for it; a missing music directory answers 404; the policy rides on
  a music response; and the policy still restricts media to the app's
  own origin (`media-src` is absent and `default-src` is `'self'`).
- `webui/src/lib/focus.test.ts`: `focusMusicTrack` returns the value
  and the label of the chosen track, and an empty value when the
  field is unset.
- `webui/src/components/ConfigField.test.tsx`: a `music` field
  renders the options, saving sends the chosen value, and clearing
  sends the explicit `null`.
- `webui/src/components/FocusMusic.test.tsx`: the element is rendered
  with the track's `src` and `loop`; `play()` is called on mount; the
  element is paused and dropped on unmount; a rejected `play()` shows
  the "Tap for music" state, and the next click plays; the media
  session's playback state follows the element.
  (jsdom does not implement `HTMLMediaElement.play()`, so the test
  stubs it: a resolved promise for the playing path, a rejected one
  for the refused path.)
- `webui/src/routes/focus.test.tsx`: the overlay mounts the music
  with the track the document reports, and the music is gone when the
  overlay is.

## Risks and open decisions

- **The three tracks are content the developer supplies.** The plan
  names them; it does not produce them. If a track is missing from
  the deployment, the mount answers 404 and the overlay is silent.
  The catalogue is declared, not discovered, so a missing file is a
  packaging mistake and not a silent difference.
- **The package data must reach the runtime.** The build backend is
  setuptools (there is no `[build-system]` section in
  `pyproject.toml`, so uv falls back to setuptools, and setuptools
  ships only the `.py` files of a package unless they are declared).
  The explicit include is `[tool.setuptools.package-data]`, so the
  plan adds `assets/music/*.mp3` there. The implementer must confirm
  with `uv build` that the tracks are in the wheel, or every track
  404s in a deployed instance and the music is silent everywhere.
- **`/music` is a static path outside `/api/v1`.** It is the same
  shape as the `/assets` and `/backgrounds` mounts that are already
  there, the SPA has no page at that path, and the SPA's route table
  is checked against the API's paths by `tests/test_api_static.py`.
  The deviation from the version prefix is named here, the way
  ADR-045 named it for `/backgrounds`.
- **The dev proxy.** Without the `/music` entry in `vite.config.ts`
  the tracks 404 in development and the music is silent there only.
  This is the single most likely thing to be forgotten.
- **The autoplay policy is the user's browser, not the app's.** The
  music starts when the browser allows it and offers a tap when it
  does not. A user who opens the overlay by the URL hears nothing
  until they tap. That is the price of not playing sound nobody
  asked for.
- **The lock screen is the browser's behaviour.** The Media Session
  API gives the track a name and the platform's controls on the
  browsers that have it. Whether the audio survives a locked phone is
  not the app's to promise, and the plan does not pretend otherwise.
  A service worker is not a way around it: it has no audio output.
- **iOS and the silent switch.** On iOS the hardware silent switch
  can mute web audio in the browser. The way around it is the Web
  Audio API, which is not this plan. Named here, not solved here.
- **The overlay shows four things now.** ADR-044 said three and
  ruled out music; ADR-049 replaces that count. The overlay stays
  minimal: a clock, a label, a stop button and a music button.
- **The volume is fixed at half.** An account that wants it louder
  or quieter has no setting for it. A volume setting is one more
  field and one more control; it is out of scope for this task.
- **A remote track needs a policy change.** The value shape accepts
  an http(s) URL, so a radio stream can be stored, but
  `default-src 'self'` forbids loading it: `media-src` would have to
  be relaxed, and that is a later decision with its own ADR.
- **The document grows a field type.** `music` joins `string`,
  `integer`, `boolean` and `background`. The wire contract grows the
  type value only, and both an old SPA and a new SPA degrade to
  today's behaviour (an old SPA falls through to the text input, a
  new SPA sees no options). The API is versioned (`/api/v1`), so
  this is a compatible change inside the version.
- **The pre-existing gate failures** (above) make `make check` red.
  They are not this task's to fix, and fixing them would touch files
  other work owns.
- **StrictMode double-mounts in development.** The overlay's effect
  runs twice in a dev build, so the music is asked to play twice and
  stopped once in between. That is the development build only, and
  the second mount plays again. The test suite renders without
  StrictMode's double invocation, so the tests do not see it.

## What I did not do

- Nothing is implemented: no code, no track files, no commit. The
  branch is `origin/master` plus the ADR and this plan.
- The tracks are named and described, not produced. They are content
  and the developer supplies them, the way the background images were
  (ADR-045).
- The future sources (a YouTube playlist, an internet radio) are not
  implemented. The value shape accepts a URL and the picker does not
  offer one, so the door is open and the door is shut.
- The lock screen is not guaranteed. The Media Session part is in the
  plan because the app owns it; the "keeps playing while the phone is
  locked" part is the browser's behaviour and the plan says so.
