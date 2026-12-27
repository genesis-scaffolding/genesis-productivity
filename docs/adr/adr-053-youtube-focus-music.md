# 053. YouTube background music on the focus overlay

## Context

ADR-049 shipped the fullscreen focus overlay's music: a track picked
on the settings page, an `<audio>` element mounted with the overlay,
one button that says what the music is doing. The stored value is a
*reference*: an app-relative path (`/music/night-hum.mp3`) or an
absolute http(s) URL. The picker offers the reference as a custom URL.

The request is to widen the music: a YouTube video link or a YouTube
Music link pasted into the existing custom-URL input should play as
background music, detected on playback, with no new field and no new
wire shape.

Forces at play:

- **The CSP is the wall.** The served policy (ADR-037 section 3) is
  `default-src 'self'; script-src 'self'; ...; object-src 'none'`,
  with no `frame-src`. ADR-049 recorded the consequence: there is no
  `media-src`, so a remote audio source is already blocked, and the
  same policy blocks a YouTube embed and forbids loading
  `https://www.youtube.com/iframe_api`. No YouTube support can ship
  without a deliberate, documented relaxation of the policy. That is
  a security-relevant, hard-to-reverse commitment about which origins
  the app trusts, which is the ADR test in AGENTS.md.
- **There is no audio-only YouTube API.** The sanctioned way to play
  YouTube content on a third-party page is an iframe embed of
  `https://www.youtube.com/embed/<id>` (or the playlist form), driven
  by the IFrame Player API (`https://www.youtube.com/iframe_api`).
  Background music via YouTube is therefore a hidden *video* player,
  by the established pattern: 1x1, pushed off-screen, opacity 0,
  `pointer-events: none`. Not `display:none`, because some browsers
  suspend fully hidden media.
- **YouTube Music links are not a second embed path.**
  `music.youtube.com` sends `X-Frame-Options: SAMEORIGIN` and has no
  player of its own and no embed API. It is another view of normal
  YouTube: its links are supported by normalising them to plain
  youtube.com embeds. `music.youtube.com/watch?v=<id>` works as the
  video `<id>`, `music.youtube.com/playlist?list=<id>` works as a
  playlist. Browse, channel, search and library links are not links
  to playable content and are rejected.
- **Autoplay with sound will often be refused.** Browsers block
  unmuted programmatic playback without user interaction or
  engagement history; an embedded player inherits the same rules,
  plus YouTube's own, and the IFrame API exposes `onAutoplayBlocked`
  for exactly this. The refusal maps cleanly onto ADR-049's `blocked`
  state and its "Tap for music" button. iOS Safari additionally needs
  a gesture for embedded media and `playsinline=1` so the player does
  not go full-screen.
- **The playback contract of ADR-049 is "the element".** The mount
  starts the music and the unmount stops it, the state machine is
  `off | playing | blocked | failed`, the volume is fixed at half, and
  the media session carries the track. A second playback backend under
  the same button changes what those sentences mean, and the mapping
  onto the state machine is a decision worth recording.

## Decision

We will play a YouTube reference in the overlay with the IFrame
Player API driving a hidden player, and relax the CSP for exactly
two directives. No new npm dependency: a hand-rolled loader hook
injects the API script once, and the surface used (create, play,
pause, setVolume, destroy, three events) is small.

### The CSP additions

`CONTENT_SECURITY_POLICY` in `src/genesis/api/static.py` gains:

```
frame-src https://www.youtube.com https://www.youtube-nocookie.com;
script-src 'self' https://www.youtube.com https://s.ytimg.com;
```

`script-src` replaces the existing `script-src 'self'` line (inline
scripts stay forbidden), `frame-src` is new. `connect-src` is not
involved: the API talks to the iframe via postMessage, not fetch.
This is a documented deviation from ADR-037 section 3's strict
policy, and the test in `tests/test_api_static.py` pins the exact
policy string.

The two hosts are the minimum that works: the player iframe lives on
`www.youtube.com` (the nocookie host is allowed so the embed source
can move there without another ADR), and the API script loads from
`www.youtube.com`, which in turn loads its own assets from
`s.ytimg.com`.

### Detection

`parseYouTubeUrl` in `webui/src/lib/focus.ts` decides the backend:
it parses the reference and recognises the YouTube shapes (exact host
matches, never a substring match), normalising `music.youtube.com`
links to the youtube.com embed. Everything else returns null, and
null means the reference takes the existing `<audio>` path untouched,
including an unsupported `music.youtube.com` browse link, which then
fails the CSP and says "Music failed". The audio path stays
byte-identical.

### The hidden player

`FocusMusic` keeps its props, its button and its wording; the branch
is invisible to `FocusSessionOverlay`. On a YouTube reference the
component lazy-loads `https://www.youtube.com/iframe_api` once
(module-level promise, so two overlays never load it twice), mounts a
1x1 off-screen container (`position:absolute; width:1px;
height:1px; left:-9999px; opacity:0; pointer-events:none`), creates
the `YT.Player` in it, and drives it:

- volume fixed at 50, matching the audio path's half volume;
- `playerVars`: `autoplay` from the autoplay prop, `controls: 0`,
  `playsinline: 1`, `loop` with the playlist id so a playlist loops
  natively;
- a single video loops by re-issuing `playVideo()` on `ENDED`;
- `destroy()` on unmount, so the music stops with the overlay exactly
  like the audio element does, and the ADR-049 lifecycle rule holds.

### The state mapping

The state machine of ADR-049 survives the second backend unchanged:
`off | playing | blocked | failed`.

| signal | state |
|---|---|
| `onAutoplayBlocked` (the API's autoplay refusal) | `blocked` |
| `PLAYING` | `playing` |
| `PAUSED` | `off` |
| `ENDED` on a single video | re-play (`playing` follows) |
| `ENDED` on a playlist | the playlist loops natively |
| `ERROR` (an embed-blocked video, a dead embed) | `failed` |
| the API script fails to load | `failed` |

The button keeps its labels ("Music off / Music on / Tap for music /
Music failed") and its 44px target. The media session wiring stays
wired to the same play/pause closures, so the lock screen shows the
track name and the media keys work where the browser allows; the
handlers call the player, not an audio element.

### The named limits

- **No lock-screen promise for YouTube.** The media session carries
  the track name, but whether an embedded player keeps playing while
  the phone is locked or the tab is hidden is YouTube's and the
  browser's behaviour, not a promise the app makes. The app does not
  promise playback in a hidden tab.
- **Ads are possible.** Embedded videos can carry ads. Most lofi
  music videos have none; the app does not filter.
- **YouTube owns the player.** The embed is the sanctioned path, so
  there is no ToS problem, but the player is Google's and can change.
  A video whose owner blocked embedding errors, and the overlay shows
  "Music failed".
- **The volume stays fixed at half.** No slider, as in ADR-049.

## Status

Accepted (Gen approved 2026-12-27). The plan is
`docs/plans/youtube-background-music.md`.

## Consequences

Positive:

- The custom-URL input reaches YouTube: a video, a playlist or a
  YouTube Music link pasted into the settings plays as background
  music, with no new field and no new wire shape.
- ADR-049's contract survives the second backend: one button, the
  same four states, the same lifecycle, the same half volume.
- The audio path is untouched: non-YouTube references behave exactly
  as before.
- No npm dependency is added.

Neutral:

- The CSP now allows a third-party frame and two third-party script
  origins. The relaxation is pinned by a test, so a future change
  cannot widen it silently.
- The overlay can mount a hidden iframe and load a third-party
  script; the script loads once per page load, not once per overlay.

Negative:

- The lock screen and the hidden tab are not promised for YouTube
  (named above).
- Ads may appear in the music.
- The YouTube player is a moving target owned by Google; failures it
  produces surface as "Music failed".

## References

- ADR-049: the focus music, the state machine, the lifecycle, the
  custom URL, the fixed half volume.
- ADR-037: the SPA, the strict Content-Security-Policy this deviates
  from.
- ADR-044, ADR-045: the fullscreen overlay, the app's own static
  assets.
- `docs/plans/youtube-background-music.md`: the plan this ADR gates.
- Google: the IFrame Player API, the player parameters, the required
  minimum functionality.
- MDN: the autoplay guide, the Media Session API.
