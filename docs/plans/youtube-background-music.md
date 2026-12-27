# Plan: YouTube background music for the focus overlay

Status: proposed. No worktree, no commits; this is the plan only.

Feature request: the focus overlay's music today is an audio file
reference (the `focus.music_track` config field and its per-category
siblings, ADR-049). The request is to also accept YouTube video links
and YouTube Music links pasted into the existing custom-URL input,
detect them, and play them as background music. The UI rides the
existing custom-URL path; the new work is detection and a playback
strategy.

## 1. Current state

How a music link is stored, validated and played today, end to end.

**Storage.** The `focus` section of the account's configuration
document carries `focus.music_track` (the default track),
`focus.music_<category>` (one per category) and `focus.music_autoplay`
(ADR-049). The value is a *reference*: an app-relative path like
`/music/night-hum.mp3`, or an absolute http(s) URL. The reference
shape is validated server-side by `validate_focus_music_track` in
`src/genesis/settings/validation.py`, which delegates to the shared
`_validate_reference` (http(s) with a host, no whitespace, no
scheme-relative, no path walk above the root). Any http(s) URL is
accepted today, including a YouTube one. No server change is needed to
*store* a YouTube URL.

**The settings UI.** `webui/src/components/MusicPicker.tsx` is the
control the document renders for a `music` field (via
`webui/src/components/ConfigField.tsx`): a Select with the app's own
tracks, a "Custom URL" choice and the unset choice. Picking "Custom
URL" reveals a plain text Input (`type="text"`, placeholder
`https://example.com/night-hum.mp3`) that stores whatever is typed.
The custom mode is local component state; the stored value is the raw
URL string. Nothing about the URL is interpreted beyond the server's
reference validation.

**The resolution.** `webui/src/lib/focus.ts` resolves the chain on the
client: `focusMusicUrl()` takes the category's own field, else the
default field, else silence; `focusMusicTrack()` pairs the resolved URL
with its label from the field's `options` (a non-catalogue URL keeps
the URL itself as its label). `focusMusicAutoplay()` reads the
autoplay switch. `webui/src/routes/focus.tsx` builds a flat
`backgroundValues` map from the config document, calls those helpers,
and passes `musicUrl`, `musicLabel`, `musicAutoplay` down to
`FocusSessionOverlay`.

**Playback.** `webui/src/components/FocusSessionOverlay.tsx` renders
`<FocusMusic url={musicUrl} label={musicLabel} autoplay={musicAutoplay} />`
bottom-left. `webui/src/components/FocusMusic.tsx` owns the whole
lifecycle:

- a hidden `<audio src={url} loop preload="auto">` element, mounted
  with the overlay and dropped with it (unmount pauses);
- volume fixed at 0.5 before the first note;
- an autoplay effect that calls `audio.play()` on mount unless the
  autoplay switch is off;
- the state machine `off | playing | blocked | failed`: a
  `NotAllowedError` from `play()` is the autoplay policy's refusal and
  becomes `blocked` ("Tap for music"); an `AbortError` from a
  deliberate pause is `off`; anything else is `failed`;
- one button, bottom-left, that toggles play/pause and says the state;
- the Media Session API: metadata (the track label), play/pause
  handlers, playback state kept in step, all cleaned up on unmount.

The CSP matters here: `src/genesis/api/static.py` serves
`default-src 'self'; script-src 'self'; ... object-src 'none';
frame-ancestors 'none'` on every response. There is no `media-src`, so
it falls back to `default-src 'self'`: **a remote audio URL is already
blocked by the CSP today** (ADR-049 records this as a known negative:
"the policy still forbids a remote audio source"). A custom URL only
actually plays today if it is the app's own `/music/...` path. The same
policy means the YouTube embed is blocked too: no `frame-src`, no
`connect-src` for `https://www.youtube.com/...`, and `script-src
'self'` forbids loading `https://www.youtube.com/s/player_api` (or
`.../iframe_api`). Any YouTube support therefore requires a deliberate
CSP relaxation. That is the one backend change, and it is a decision.

## 2. The YouTube question

Research summary (Google's IFrame Player API and player-parameter
docs, MDN's autoplay guide, YouTube's required minimum functionality,
and field reports).

**Embedding is a video embed, there is no audio-only API.** The
sanctioned way to play YouTube content on a third-party page is an
iframe embed of `https://www.youtube.com/embed/<VIDEO_ID>` (or
`?listType=playlist&list=<ID>`), optionally driven by the IFrame
Player API (`https://www.youtube.com/iframe_api`), which replaces a
div with the player iframe and exposes `playVideo()`, `pauseVideo()`,
`setVolume(0-100)`, `mute()`, state-change events, and an
`onAutoplayBlocked` event. To get *audio only* as background music,
the established pattern is a hidden player: not `display:none` (some
browsers suspend fully hidden media) but 1x1, pushed off-screen,
opacity 0, `pointer-events: none`.

**URL shapes.**

- Videos: `youtube.com/watch?v=<11-char id>`, `youtu.be/<id>`,
  `youtube.com/embed/<id>`, `youtube.com/shorts/<id>`,
  `youtube.com/live/<id>` (the last two optional).
- Playlists: `youtube.com/playlist?list=<PL...>` and the embed form
  `youtube.com/embed/videoseries?list=<PL...>`.
- YouTube Music: `music.youtube.com` sends `X-Frame-Options:
  SAMEORIGIN` and has **no player of its own and no embed API**. It is
  another view of normal YouTube: the links are rewritten to plain
  YouTube embeds. `music.youtube.com/watch?v=<id>` works as the video
  `<id>`. `music.youtube.com/playlist?list=<OLAK5uy_...|PL...>` works
  as a playlist. Browse, channel, search and library links do not.
  So "YouTube Music links" are supported by *normalising* them to
  youtube.com embeds, not by a second embed path.

**Autoplay and what is blocked.**

- Browsers block unmuted programmatic playback without user
  interaction or engagement history. An embedded YouTube player
  inherits the same rules, plus YouTube's own: autoplay of an unmuted
  embed can be refused, and the IFrame API exposes `onAutoplayBlocked`
  for exactly this. This maps cleanly onto the existing `blocked`
  state and the "Tap for music" button.
- iOS Safari: embedded media cannot autoplay; playback needs a
  gesture. `playsinline=1` is required so iOS plays inside the page
  instead of going full-screen.
- The player iframe needs a viewport of at least 200x200 to show
  controls; a hidden player is conventionally 1x1 off-screen. YouTube's
  required-minimum-functionality terms say an auto-playing player must
  be at least half visible on screen, and background play (audio when
  the tab/window is hidden) is what YouTube itself controls. The
  honest reading, which the ecosystem converges on: a hidden player is
  acceptable when the user explicitly asked for the music and can
  stop it (our button), but the app must not promise playback in a
  hidden tab or while the phone is locked. That matches ADR-049's
  existing stance ("the lock screen's playback is the browser's
  behaviour").
- Ads: embedded videos can carry ads. Acceptable for a focus app
  (most lofi music videos have none), worth naming.

**Reliability and ToS.** Embedding via the official iframe/IFrame API
is the sanctioned path, so no ToS problem for playing public videos
and playlists. Reliability concerns are real but not the app's to fix:
videos can be embed-blocked by their owners (the player errors, the
overlay should show "Music failed"), and YouTube can change the player.
No npm dependency is needed: a hand-rolled ~60-line hook that injects
`https://www.youtube.com/iframe_api` and wraps `new YT.Player` keeps
the dependency-approval rule out of this. (There are wrappers like
`react-youtube`, but a new npm dependency needs developer approval and
buys little here.)

**CSP.** To make any of this work, the served policy needs:

- `frame-src https://www.youtube.com https://www.youtube-nocookie.com`
  (or `https://*.youtube.com` if the nocookie host is chosen);
- `script-src 'self' https://www.youtube.com https://s.ytimg.com`
  for the lazy-loaded IFrame API script (a plain embed iframe with
  query params does not need this);
- `connect-src` is not involved: the API talks to the iframe via
  postMessage, not fetch.

This is a change to `CONTENT_SECURITY_POLICY` in
`src/genesis/api/static.py` and a documented deviation from ADR-037
section 3's strict policy.

## 3. Design options

### Option A: lazy-load the IFrame Player API, drive a hidden player

A new component (`FocusMusicYouTube`, or a strategy branch inside
`FocusMusic`) detects the YouTube reference, injects
`https://www.youtube.com/iframe_api` once, creates a `YT.Player` in a
1x1 off-screen mount when the overlay mounts, and wires:

- `playVideo()` / `pauseVideo()` to the existing button and the
  autoplay switch;
- `setVolume(50)` to match the audio path's half volume;
- `onStateChange` / `onError` / `onAutoplayBlocked` to the existing
  `off | playing | blocked | failed` state machine, including looping
  (a single video: re-issue `playVideo()` on `ENDED`, or use a
  playlist link which loops natively);
- `destroy()` on unmount, so the music stops with the overlay exactly
  like the audio element does.

Files: `webui/src/lib/focus.ts` (detection/parse helper), a new
`webui/src/components/` component plus its test, a small hook for the
API script load, `FocusMusic.tsx` gains a branch, CSP in
`src/genesis/api/static.py`. UX: identical to today's music button
("Music on / off / Tap for music / Music failed"), volume fixed at
half, no visible player. Risks: the script load can fail (state
`failed`); `YT` typing is ambient-free (a minimal local `declare`
type); the API is Google's and can change; more moving parts than B.

### Option B: plain `youtube-nocookie` embed iframe with autoplay params

No IFrame API. The component renders a 1x1 off-screen
`<iframe src="https://www.youtube-nocookie.com/embed/<id>?autoplay=1&loop=1&playlist=<id>&playsinline=1&controls=0&mute=0">`
when the overlay mounts, and removes it on unmount. Start/stop is done
by remounting the iframe (React key change) rather than by controlling
it. CSP needs `frame-src` but **no `script-src` change**, because no
third-party script is loaded. Files: the detection helper, the
component, `FocusMusic.tsx` branch, CSP. UX: same button, but the
state machine is coarser: there is no refusal signal (an unmuted
autoplay the browser blocks just stays silent, no event to react to),
no `onError` for an embed-blocked video, and pause/resume restarts the
video from the beginning unless `start` is tracked manually (which
the iframe cannot report). Risks: silent failures are invisible to the
app and to the user; no lock-screen metadata (the Media Session wiring
cannot see the iframe's state); resume position is lost.

### Shared by both: the audio element path stays as it is

Non-YouTube URLs keep the existing `<audio>` path untouched. The
detection happens once, in `lib/focus.ts`, where the URL is resolved.
Pause/resume with the session timer is not a new concern: the music's
lifetime is already the overlay's lifetime (ADR-049), and both options
inherit it. Volume control: neither option adds a slider (ADR-049
already records fixed half-volume as a known negative); the YouTube
path just matches it at 50. The phone view: both work in the overlay
on mobile; the gesture requirement means "Tap for music" is more often
the real path on iOS, which the existing `blocked` state already
covers (option B cannot even detect the block, which is option B's
weakness).

## 4. Recommendation

**Option A: lazy-load the IFrame Player API and drive a hidden
player.**

Justification against the repo's conventions:

- ADR-049's core design is "the music button says what the music is
  doing: on, off, or a tap to start it", and "a refusal is a state,
  not an error". Option A is the only option that can keep that
  contract for YouTube: `onAutoplayBlocked`, `onStateChange` and
  `onError` feed the existing state machine. Option B degrades the
  contract to a button that lies.
- `lib/focus.ts` is the home for pure helpers ("A derived value with
  no React in it goes in `webui/src/lib/`"), so the URL parsing and
  detection belong there, unit-tested, exactly like `focusMusicUrl`
  and friends. The player wrapper is a component concern
  (`webui/src/components/`), the script-load hook a `webui/src/hooks/`
  concern (the conventions name hooks as reusable, provider-free
  pieces; the bucket exists for this).
- The dependency rule pushes against `react-youtube` or any new npm
  package: a hand-rolled loader needs none, and the API surface used
  (create, play, pause, setVolume, destroy, three events) is small.
- The import-direction test (`webui/src/boundaries.test.ts`) is
  satisfied: components may import hooks and lib; lib stays a leaf
  (no React, no YT types beyond a local declaration).

**Is an ADR warranted?** Yes, a short one. The change touches two
documented patterns:

1. ADR-037 section 3 / ADR-049: the strict CSP (`default-src 'self'`,
   no `frame-src`, `script-src 'self'`). Relaxing it to allow a
   third-party frame and script is a security-relevant, hard-to-reverse
   commitment about what origins the app trusts. That is exactly the
   "commitment that is hard to reverse" test in AGENTS.md, and ADR-049
   itself flagged the remote-source CSP question as deferred.
2. ADR-049's playback contract ("the element", "the mount starts it
   and the unmount stops it"): a second playback backend under the
   same button changes what the ADR's lifecycle section means.

The config field shape does not change (the value is still a
reference; validation already accepts any http(s) URL), so no new
field, no wire-contract change, and no ADR needed for storage. One
ADR, covering the CSP relaxation and the YouTube playback strategy,
is the right size. Recommend `adr-053-youtube-focus-music.md` (the
next free number at time of writing; re-check when writing it).

## 5. Plan

Sequencing: ADR first, then the plan is executed in the steps below.
All steps are in this checkout, branch `feature/youtube-focus-music`
when a branch is made; no commits without sign-off.

### Step 0: ADR

`docs/adr/adr-053-youtube-focus-music.md`. Context: the request, the
CSP wall, the no-audio-API fact, the music.youtube.com normalisation.
Decision: Option A, the CSP additions (`frame-src
https://www.youtube.com https://www.youtube-nocookie.com`;
`script-src 'self' https://www.youtube.com https://s.ytimg.com`), the
hidden-player pattern, the state mapping, the named limits (no lock
screen for YouTube, no hidden-tab promise, ads possible). Status
Proposed until Gen approves.

### Step 1: Detection helper (pure, tested)

`webui/src/lib/focus.ts` gains:

```ts
export interface YouTubeEmbed {
  /** The embed source: https://www.youtube.com/embed/<id> or .../videoseries?list=<id> */
  src: string;
  /** The playlist id when the reference is a playlist, else "". */
  listId: string;
  /** True when the URL came from music.youtube.com (label suffix only). */
  fromMusic: boolean;
}

export function parseYouTubeUrl(url: string): YouTubeEmbed | null
```

Rules, in order:

- Parse with `new URL(url)`; reject non-http(s) and unknown hosts.
  Hosts: `youtube.com`, `www.youtube.com`, `m.youtube.com`,
  `music.youtube.com`, `youtube-nocookie.com`, `www.youtube-nocookie.com`,
  `youtu.be`, `www.youtu.be`. Never a substring match (`evilyoutube.com`
  must not match).
- Video id pattern `[A-Za-z0-9_-]{11}`; playlist id pattern
  `[A-Za-z0-9_-]{13,64}` (covers `PL...` and `OLAK5uy_...`).
- Shapes accepted:
  - `youtu.be/<id>` (+ optional query ignored);
  - `/watch?v=<id>` on any YouTube host, `t`/`si`/`feature` params
    ignored;
  - `/embed/<id>`, `/shorts/<id>`, `/live/<id>`, `/v/<id>`;
  - `/playlist?list=<listId>` and `/embed/videoseries?list=<listId>`;
  - `music.youtube.com/watch?v=<id>` and
    `music.youtube.com/playlist?list=<id>` (normalised to the youtube
    embed; `fromMusic: true`);
  - `music.youtube.com` browse/channel/search/library links: rejected
    (null), the input then behaves as a non-YouTube URL (audio path,
    CSP-blocked, "Music failed"), which is honest.
- Everything else returns null.

`focusMusicTrack()` (or the focus page) marks the resolved reference
with the parsed embed so `FocusMusic` can choose its backend. Simplest
shape: `FocusMusic` receives the same `url` and calls
`parseYouTubeUrl(url)` itself; the helper is pure and cheap.

Tests in `webui/src/lib/focus.test.ts`: the table above, plus the
adversarial hosts, query-order independence (`watch?list=...&v=...`),
invalid ids, empty string.

### Step 2: The IFrame API loader hook

`webui/src/hooks/use-youtube-player-api.ts`: a hook that injects
`<script src="https://www.youtube.com/iframe_api">` once (module-level
promise, so two overlays never load it twice), resolves when
`window.onYouTubeIframeAPIReady` has fired, and rejects on script
error. A minimal ambient type declaration for `YT.Player` lives in
`webui/src/lib/youtube.ts` (or inline in the component): `create`,
`playVideo`, `pauseVideo`, `setVolume`, `destroy`, `on` for
`READY`/`PLAYING`/`PAUSED`/`ENDED`/`ERROR`. No npm package.

### Step 3: The playback component

`webui/src/components/FocusMusic.tsx` branches on
`parseYouTubeUrl(url)`:

- null: the existing `<audio>` path, byte-identical behaviour.
- non-null: render the off-screen mount
  (`position:absolute; width:1px; height:1px; left:-9999px; opacity:0;
  pointer-events:none`), drive the `YT.Player` with
  `playerVars: { autoplay: 0|1 (from the autoplay prop), controls: 0,
  playsinline: 1, loop: 1, playlist: <id or listId>, origin:
  window.location.origin }`, `setVolume(50)`.
- State mapping: `onAutoplayBlocked` -> `blocked`; `PLAYING` ->
  `playing`; `PAUSED` -> `off`; `ENDED` -> re-play (single video) or
  trust `loop`; `ERROR`/API-script failure -> `failed`.
- The button keeps its labels and the 44px target; the media-session
  effect stays wired to the same `play`/`pause` closures, so the lock
  screen shows the track name and the media keys work where the browser
  allows (the handlers call the player, not an audio element).
- Unmount: `player.destroy()`. The music stops with the overlay, the
  ADR-049 lifecycle rule holds.

Extract the shared button/state shell if it stays clean; otherwise two
small components behind one `FocusMusic` facade (the facade is what
the overlay imports, so the branch is invisible to
`FocusSessionOverlay`).

### Step 4: The CSP change

`src/genesis/api/static.py`: add to `CONTENT_SECURITY_POLICY`:

```
frame-src https://www.youtube.com https://www.youtube-nocookie.com;
script-src 'self' https://www.youtube.com https://s.ytimg.com;
```

(script-src replaces the existing `script-src 'self'` line; frame-src
is new). Comment the block with the ADR reference, the way the existing
`img-src` comment cites ADR-044. Update `tests/test_api_static.py`, which asserts the
policy string. This is the step that needs the ADR approved first.

### Step 5: Settings copy

`webui/src/components/MusicPicker.tsx`: the placeholder and help text
mention that a YouTube video, playlist or YouTube Music link works.
No logic change: the custom-URL input already stores any URL, and
`MusicPicker` needs no knowledge of YouTube. (Detection is playback's
concern, not the picker's.)

### Step 6: Tests

- Unit: `focus.test.ts` for `parseYouTubeUrl` (the table from step 1).
  Hook test for the loader (stub the script element, assert the
  promise resolves once for two mounts). `FocusMusic.test.tsx` gains a
  YouTube block with `window.YT` stubbed: assert the player is created
  with the right videoId/playerVars, that `blocked` appears on
  `onAutoplayBlocked`, that `failed` appears on `ERROR`, that
  `destroy()` runs on unmount. The existing audio-path tests stay
  green untouched.
- Boundaries test: no change expected (the hook imports lib only; the
  component imports hooks and lib), but run `make test-webui` to be
  sure.
- No new Python test beyond the CSP assertion update.

### Step 7: Dev-instance verification (the AGENTS.md procedure)

`make dev-up`, then:

1. Settings, Focus tab: pick Custom URL on the default music field,
   paste `https://www.youtube.com/watch?v=<a real id>` (e.g. a lofi
   stream), save. Screenshot the field.
2. Focus page, start a session, overlay opens: with autoplay on and no
   prior interaction, expect "Tap for music" (the blocked state, both
   desktop Safari-like policies and iOS); tap it; screenshot: music
   plays, button says "Music on".
3. Paste a `music.youtube.com/playlist?list=...` link; verify it
   plays and loops.
4. Paste a non-embeddable video id; verify "Music failed".
5. Stop the session / close the overlay; verify audio stops (no
   lingering iframe: check the DOM has no youtube iframe after
   unmount).
6. Phone width (390px): the button and the tap-to-start flow.
7. `make dev-reset`, `make dev-down`.
8. `make webui-shot ROUTE=/focus?fullscreen=1` with a fixture track
   for the record; look at the pictures, not just the probe output.

The fixture (`docs/dev-fixture.json`) does not need a YouTube value
unless a test wants one; manual paste is enough for verification.

### Sizing

| Step | Size |
|---|---|
| ADR | small, one document |
| Detection helper + tests | small |
| Loader hook + types + test | small |
| FocusMusic branch + tests | medium |
| CSP + policy tests | small (but gated on ADR) |
| Copy + dev verification | small |

Roughly a day of work with the ADR round-trip being the long pole.

## Contradictions and corrections to the request's assumptions

1. **"The user pastes a YouTube URL into the existing custom-URL
   input" works only if the CSP changes.** Today the served policy
   (`default-src 'self'`, `script-src 'self'`, no `frame-src`) blocks
   the remote audio element *and* any YouTube embed. ADR-049 already
   recorded remote sources as blocked; the feature cannot ship without
   the ADR-037 CSP relaxation in step 4.
2. **YouTube Music links are not a separate embed path.**
   `music.youtube.com` cannot be framed (`X-Frame-Options:
   SAMEORIGIN`) and has no embed API; its links are supported by
   normalising them to plain youtube.com embeds.
3. **There is no audio-only YouTube playback.** Background music via
   YouTube is a hidden *video* player by convention. That is what the
   plan builds; the word "audio" in the request maps to "hidden video
   player" in reality.
4. **Autoplay-with-sound will often be refused**, especially on iOS
   and before any interaction with the domain. The existing
   "Tap for music" state is the answer and carries over, but the
   request's framing ("plays it as background music" on paste) should
   be read as "the user taps once".