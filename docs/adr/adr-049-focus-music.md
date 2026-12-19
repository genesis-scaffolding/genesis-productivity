# 049. Background music on the fullscreen focus page

## Context

The fullscreen focus overlay (ADR-044) shows three things: the clock,
the task label and the stop button, over a background the account
paints. The user wants sound: background music that loops while the
overlay is up, picked from a small set of tracks the app ships, chosen
on the settings page.

Forces at play:

- **The music follows the overlay.** "Only play when the fullscreen
  focus pomodoro screen is displayed" is a lifecycle rule, and the
  overlay's lifecycle is a mount and an unmount. The music therefore
  belongs to the overlay: not to the page, not to the shell, and not
  to a provider that outlives it.
- **The browser's autoplay policy is the wall.** Chrome allows muted
  autoplay always, and autoplay with sound only when the user has
  interacted with the domain, when the media engagement index says
  so, or when the page is installed. Safari wants a user gesture for
  unmuted playback. `play()` rejects with `NotAllowedError` when the
  policy says no. The overlay is usually opened by a click, but it can
  also be opened by the `?fullscreen` URL parameter, by a reload, or
  by the poll that reports a running session, and none of those is a
  gesture. The feature has to work in all of those cases.
- **The settings are the user's configuration document** (ADR-035,
  ADR-037 section 3a), the same mechanism the focus backgrounds use
  (ADR-045). A field whose value is a choice among named options is
  a kind of field, and the descriptor already carries an `options`
  list, so the choices travel with the field and the settings page
  grows no page code.
- **The app already serves static files of its own** (ADR-045): a
  declared catalogue in `src/genesis/assets/`, a mount in
  `src/genesis/api/static.py`, a dev proxy in `vite.config.ts`,
  package data in `pyproject.toml`. The music is the same shape, not a
  new idea.
- **The policy already governs media.** `default-src 'self'` is the
  fallback for `media-src`, so an audio file of the app's own origin
  loads and a remote one does not. The bundled tracks need no
  relaxation of the Content-Security-Policy.
- **The tracks are content.** The developer supplies the files. The
  app owns the catalogue, the labels and the serving.
- **The lock screen is not the app's to promise.** The Media Session
  API is what puts a page's media on the lock screen and on the OS
  media keys. Whether the audio keeps playing while the phone is
  locked is the browser's behaviour, and a service worker has no
  audio output at all, so there is no app-side trick to reach for.
- **ADR-044 listed three things on the overlay.** A music control is
  a fourth, and this decision replaces that count.
- **One track for every session is not enough.** The backgrounds are
  per category (ADR-045): a work session and a sleep session want
  different pictures. The music is the same: a work session wants a
  calm pad and a night session wants a low drone, and an account that
  has to pick one track for the whole day has to pick a compromise.
- **The autoplay policy is only half the answer.** The refusal is a
  state the overlay shows, but a refusal is not the only reason to
  want the music to wait: an account may not want sound at all until
  it says so, and the browser's policy is not the account's voice.
- **The picker has to carry the reference, not only the catalogue.**
  The background picker offers a custom URL (ADR-045), and the music
  is the same kind of value: the shape accepts a URL, so the picker
  that only offers the bundled tracks would be a picker that cannot
  reach the shape.

## Decision

We will ship three tracks with the app, serve them as static
resources of the app's own, let the settings pick one, and play it in
the overlay for exactly as long as the overlay is up.

### The tracks and the static resource

- Three mp3 files live in `src/genesis/assets/music/`:
  `focus-flow.mp3` (Focus Flow), `deep-rain.mp3` (Deep Rain) and
  `night-hum.mp3` (Night Hum). They are the developer's files: free
  to use, and authored so the loop has no seam.
- The catalogue is declared in `src/genesis/assets/__init__.py`, like
  the backgrounds: one `MusicOption` per track, carrying the value
  the settings store (`/music/<file>`), the label the picker shows
  and the file name. The label of a track is a decision, not a
  derivation of its file name.
- `music_dir()` resolves the directory: the package's own, or the one
  `GENESIS_MUSIC_DIR` names, so an operator can supply their own
  tracks.
- FastAPI mounts the directory at `/music`, registered before the
  SPA's catch-all, the same shape as the `/backgrounds` mount. A
  missing directory answers 404, not 500: a missing track is a
  silent overlay, not a page error.
- The Vite dev server proxies `/music` to the API, next to `/api`,
  `/health` and `/backgrounds`. Without that entry the tracks 404 in
  development and the music is silent there only.
- The files are package data: `pyproject.toml` carries
  `assets/music/*.mp3`, or a deployed instance has no tracks.

### The setting

Three fields in the existing `focus` section:

| path | type | what it is |
|---|---|---|
| `focus.music_track` | `music` | the default track |
| `focus.music_<category>` | `music` | the track of one session category |
| `focus.music_autoplay` | `boolean` | whether the music starts by itself |

- The default track's layers are the environment variable
  `GENESIS__FOCUS__MUSIC_TRACK`, then the YAML value, then nothing.
  A category's own track has no environment override: it is the
  account's own choice, like a category's background.
- **There is no built-in default track: an unset track is silence.**
  The account opts in. An empty value in a layer counts as unset, the
  rule every other field of the document follows.
- The value is a *reference*, like the background's: an app-relative
  path (`/music/night-hum.mp3`) or an absolute http(s) URL. The
  remote form is what lets a later source (a radio stream, a
  playlist) be stored without a new shape; the picker offers it as a
  custom URL, the way the background picker does (ADR-045).
- The descriptor's `options` list carries the catalogue, so the
  settings page renders a picker of the three tracks and of the unset
  choice, and the page itself grows no code. The unset choice is one
  of the options and it carries an empty value: the default track's
  unset choice is the silence, and a category's unset choice is the
  default track. The field's own options name the choice, so the
  picker says what the empty value means in that field.

### The chain

- A session plays the **category's own track** when the account has
  one, else the **default track** when the account has one, else
  **silence**. The chain is the background's chain (ADR-045), with
  one step fewer: the music catalogue names the tracks, not the
  category they suit, so there is no built-in association to sit
  between the category and the default.
- The chain is resolved twice, in the same place the background's is:
  the API reports the effective value of every field, and the SPA
  walks the chain again as the safety net for a category the document
  does not know.
- The settings page shows the music where the other focus settings
  live: the Focus tab (ADR-047), in a group of its own beside the
  backgrounds.

### The autoplay

- The music starts by itself when the overlay opens. The switch
  `focus.music_autoplay` is on by default and an account that wants
  the music to wait for a tap turns it off.
- With the switch off, the overlay asks for nothing: the element is
  mounted and the button is there, and the music starts when the
  account taps the button. The refusal state and the failure state
  are unchanged: a tap that the browser refuses is still a tap that
  the button offers.

### The play and stop lifecycle

- The audio element lives in the overlay, in a component of its own
  (`FocusMusic`). The mount starts it and the unmount stops it, so
  the rule "only while the overlay is displayed" is the overlay's own
  lifecycle and needs no watching of the URL, the session or the
  page.
- Every exit stops the music: the cross, the stop button, the
  session ending, the account leaving the focus page.
- The track loops, and the element plays at half volume: background
  music at full volume is a bad neighbour.
- The overlay shows one more control than ADR-044 listed: the music
  button, in the bottom left, a 44 by 44 target like the rest of the
  overlay's controls. It says what the music is doing: on, off, or a
  tap to start it.

### The autoplay policy

- The overlay asks for playback as soon as it is up, unless the
  account has turned the autoplay off. A refusal is not an error but
  a state: the button offers to start the music, and that click is
  the gesture the policy wants.
- We do not start muted and unmute on the next gesture: sound the
  account did not ask for is worse than a tap, and the muted start
  would hide the refusal instead of answering it.

### The lock screen

- The Media Session API is used where the browser has it: the track's
  name as the metadata, the play and pause handlers wired to the
  element, and the playback state kept in step. That is what puts
  the track on the lock screen and on the OS media keys.
- Whether the audio keeps playing while the phone is locked is the
  browser's behaviour, not a promise the app can make. The plan does
  not chase it, and no service worker is involved: a service worker
  has no audio output.

## Status

Accepted (Gen approved the PR carrying this ADR, 2026-12-19). Task
t-o3cl2g; the plan is `docs/plans/adr-049-focus-music.md`. The
rework round of 2026-12-19 added the category tracks, the autoplay
switch and the custom URL.

## Consequences

Positive:

- The fullscreen view gets sound, and the sound is the account's
  choice: three tracks, picked on the settings page, stored in the
  account's own configuration.
- A session can have a track of its own: a work session and a sleep
  session do not have to share one track, and an account that wants
  one track for the whole day sets the default and leaves the
  categories alone.
- The music can wait for a tap: an account that does not want sound
  the moment the overlay opens says so, and the button starts it.
- A track of the account's own can be stored: the picker offers the
  URL, the way the background picker does.
- The lifecycle is one mount and one unmount. There is no timer, no
  watcher and no second place that can start the music by accident.
- The autoplay refusal is a visible state, not a silence the user
  cannot explain.
- The lock screen gets the track's name and the platform's own
  controls, on the browsers that support the Media Session API.

Neutral:

- The document grows a field type (`music`) and twelve fields in the
  `focus` section: the default track, the autoplay switch and a
  track for each of the ten categories. The wire contract grows the
  type value only: the descriptor already carries `options`.
- The focus tab of the settings page grows two groups (ADR-047): the
  music and the music by category, beside the two background groups.
- The overlay shows four things now, not three.
- The three tracks are files in the repository. A track missing from
  a deployment is a 404, and the overlay is silent.

Negative:

- The policy still forbids a remote audio source. The value shape
  accepts one, but a remote track needs `media-src` to be relaxed
  first, and that is a later decision.
- The volume is fixed at half. An account that wants it louder or
  quieter has no setting for it.
- On iOS, the hardware silent switch can mute web audio in the
  browser. The Web Audio API is the way around it, and it is not
  this plan.
- The lock screen's playback is the browser's behaviour. The app
  cannot promise that the music survives a locked phone, and it does
  not try to.

## References

- ADR-044: the fullscreen focus overlay, the background field, the
  three things it showed.
- ADR-045: the app's own static assets, the catalogue, the mount, the
  dev proxy, the field type with options, the chain of the
  background.
- ADR-047: the settings page is a set of category tabs, and a group
  of settings is a card.
- ADR-035: the settings facade, the layers, the validation.
- ADR-037: the SPA, the Content-Security-Policy, the user
  configuration document.
- ADR-038: the patch convention the new field follows.
- MDN: `HTMLMediaElement.play()`, the Media Session API.
- Chrome for Developers: the autoplay policy in Chrome.
- `docs/webui-frontend-conventions.md`, `docs/webui-dev-workflow.md`,
  `docs/webui-mobile-first.md`.
