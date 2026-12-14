# 044. The fullscreen focus session overlay

## Context

The running focus session is visible today in three places: the card on
the focus page, the pill in the desktop top bar, and the floating pill at
the top of the phone screen. The user wants a more striking view of the
session they are in: a fullscreen overlay that shows only the clock, the
task label and a stop button, openable from a URL parameter, from a
maximize button on the running-session card, and from the clock widgets.
The overlay takes a user-configurable background image and falls back to
a muted gradient when the image cannot be loaded.

Forces at play:

- The overlay state must be linkable. The request names it explicitly
  ("pickable by an URL param"), and ADR-037 section 4 records the
  convention that linkable state (filters, the active tab, the page)
  lives in the URL query string. It cannot be a provider (a provider
  never reads the URL) and it cannot be a new route: a route would
  carry the shell, the sidebar, the top bar and the mobile bars along
  with it, and the brief calls for an overlay on the focus page.
- The app frame is `h-dvh` and never scrolls (ADR-039). The overlay
  must take the full effective width and height of the screen on a
  phone, so it is a fixed element sized to the dynamic viewport,
  layered over the frame.
- The background image is a user-supplied URL from an arbitrary origin.
  Every response the app serves carries a strict
  Content-Security-Policy (`src/genesis/api/static.py`, ADR-037
  section 3) whose `img-src 'self' data:` forbids such a load, and the
  SPA renders no external images anywhere today. Loading one is a
  relaxation of a security control.
- The Vite dev server answers the browser's page requests itself and
  emits no CSP header; only the proxied API responses carry the
  policy. Dev and prod therefore enforce different image rules, and
  the dev instance can never break the production policy. The
  relaxation has to be verified against the prod build, not just the
  dev instance.
- The image URL is a user preference that must survive a restart and be
  visible and editable where the user's other preferences live. The
  user configuration document (ADR-035, ADR-037 section 3a) is the
  existing mechanism: one field descriptor, the generic settings page
  renders it without new page code, and the patch convention
  (ADR-038 P) applies unchanged.
- The colours of the overlay must follow the theme. The theming is the
  `dark` class on `<html>` (ADR-037 section 6) over the token palette
  in `webui/src/styles/index.css`, so an overlay built from the tokens
  follows the theme without a second mechanism.

## Decision

We will build the overlay as a URL-driven component on the focus page,
add one user configuration field for the background image, and relax
`img-src` of the Content-Security-Policy to arbitrary origins.

### The overlay

- New application component `FocusSessionOverlay` in
  `webui/src/components/`. It renders only when the focus page's
  `?fullscreen` parameter is present **and** a session is running;
  otherwise it renders nothing. Which session it shows is the same
  rule the pill uses: the most recent one.
- The parameter is `fullscreen` and is presence-based: any value
  turns the overlay on. A hand-edited URL with a strange value must
  not break the page, the way the `view` parameter treats unknown
  values today.
- The overlay is a fixed element, `inset-0` at the dynamic viewport
  height, above everything the app draws (above the vendored dialog's
  `z-50`). It does not scroll, the frame behind it does not move, and
  the document stays locked as ADR-039 requires.
- It shows exactly three things: the clock, the task label and the stop
  button. The clock uses the same arithmetic as the card and the pill
  (`sessionSeconds`, `formatClock`, `useTicker(1000)` in
  `webui/src/lib/focus.ts`): a countdown session shows the time
  remaining, a countup session the time elapsed. There is no pause and
  no music; the brief rules both out.
- The stop button stops the session through the same mutation the card
  uses (`useStopFocusSession`, the session keeps its own category) and
  closes the overlay. The task-completion prompt stays owned by the
  focus page, exactly as it is for the card: the session disappearing
  unmounts the overlay, and the page still asks the question.
- The cross at the top right dismisses the overlay without stopping the
  session: it removes the parameter from the URL and the page behind
  is still there, the session still running.
- Dismissal and the stop remove the parameter without a new history
  entry; opening it pushes one, so the browser back button closes the
  overlay the way a link should.

### The background

- The image URL is a new field of the user configuration document:
  section `focus`, key `background_url`, a clearable string, default
  the built-in wallpaper, environment override
  `GENESIS__FOCUS__BACKGROUND_URL` (ADR-003 naming, the
  `GENESIS__NTFY__URL` precedent).
- The overlay draws the image over the whole surface, covered, with a
  theme-tinted scrim over it so the text stays readable on any image.
- When the image fails to load (404, network error, refused
  connection), the overlay falls back to a muted gradient built from
  the theme tokens. The gradient and the scrim use the same tokens
  the rest of the app uses, so both the light and
  the dark theme read the overlay as the app's own surface. The
  gradient is painted as the base layer always, so a slow or failed
  load never leaves a seam.

### The settings surface

The settings page exists and renders itself from the configuration
document. The new field lands in the document; the page grows the
field with no new page code (the ADR-035 design). The layer
semantics, the validator (http(s) URL with a host, no whitespace;
empty allowed) and the patch rules are the existing ones. The SPA
reads the URL through the cached `user-config` query that the route
guard already loads on every page.

### The policy

`img-src` in `CONTENT_SECURITY_POLICY` becomes `'self' data: *`. The
image is user-chosen and its origin is unknowable, so an allowlist is
not possible and a blanket origin is the smallest rule that does the
job. An image cannot read the page it is drawn on; the relaxation
costs one directive, stays in the single audited constant, and is
covered by the existing static tests.

## Status

Accepted (Gen approved the PR carrying this ADR, 2026-12-14). Task
t-uir0x8; the plan is `docs/plans/t8-focus-fullscreen-overlay.md`.

## Consequences

Positive:

- The running session gets a view that is linkable, bookmarkable and
  shareable, and the browser back button behaves.
- The image URL survives a restart, is visible on the settings page
  with the effective/stored/layer semantics of every other field, and
  keeps an operator escape hatch in the environment.
- The settings page needs no new code for the field: the document
  design pays.

Neutral:

- A first `focus` section joins the configuration document. The
  document anticipated new sections; this is the first one.
- The parameter is inert on every route but the focus page, where it
  has no effect. A shared link with the parameter on another page
  simply does nothing.

Negative:

- The policy now allows any origin to draw an image on the app's
  origin. A user who pastes an untrusted URL sees that site's pixels
  on their own app's surface. The image cannot read the page, and the
  alternative (no external image) is the feature the user asked for,
  but the relaxation is real and named here.
- The dev instance never enforces the CSP, so the policy change is
  verified by the unit test and a one-off prod build check, not by the
  dev loop. A regression in the header is caught by
  `tests/test_api_static.py`, not by the screenshots.
- The overlay shows one session (the most recent). With several
  running, there is no way to point it at another one.

## References

- ADR-037: the SPA, the CSP, the linkable-state convention, the user
  configuration document.
- ADR-035: the settings facade, the layers, the validation.
- ADR-038: the patch convention the new field follows.
- ADR-039: the frame never scrolls; the `dvh` sizing.
- ADR-003: the environment variable naming.
- `docs/webui-frontend-conventions.md`, `docs/webui-mobile-first.md`,
  `docs/webui-dev-workflow.md`.
