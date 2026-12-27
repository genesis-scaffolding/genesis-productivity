# 054. In-page notifications for focus sessions and the PWA install

## Context

The app notifies about focus sessions through ntfy (ADR-027): the
backend posts one message per event ("Focus session started",
"Focus milestone", "Focus session finished", ADR-040 owns the fire
points). The motivating case for change is Alisa's iPhone, where
Apple's blocking of self-hosted ntfy push makes that channel
unreliable.

Forces at play:

- **The in-page Notification API needs no backend.** `Notification`
  works over HTTPS (or on `localhost`, which is a secure context),
  with no dependency, no keys and no new routes. The production site
  is HTTPS, so the condition is met there.
- **On iPhone the API exists only inside a Home Screen web app.** In
  a Safari tab the `Notification` interface is undefined entirely
  (`"Notification" in window` is false). WebKit exposes it only when
  the page runs as an installed PWA (iOS 16.4+), and even then the
  only supported display path is
  `registration.showNotification()`, not the constructor. The app is
  therefore not installable today: it has no web manifest, no icons
  and no service worker. `display: "standalone"` in the manifest is
  the precondition for `Notification` to exist on iPhone at all.
- **The permission prompt needs a user gesture.** Safari and Firefox
  on Android prompt only from a gesture. The app asks once, at the
  first focus-session start, and never nags: the browser remembers a
  denial, and a denied prompt cannot be re-shown by the app.
- **The two events and their triggers already exist client-side.**
  The running-session poll (`useRunningSession`, 5 s) carries every
  active session, including `last_milestone_minutes` persisted by the
  scheduler (ADR-028); the local tick (`useTicker`) counts the
  seconds. A session that leaves the running list has ended, the way
  `useRefreshStatisticsOnSessionEnd` already detects it. No new
  polling and no new state are needed.
- **The notification text should read the same on both channels.**
  The ntfy builders (`src/genesis/notify/messages.py`) are the
  reference: "Focus session finished" / "<label>", "Focus milestone"
  / "<label> · N min".
- **The CSP is strict** (ADR-037 section 3): `script-src 'self'`, no
  inline scripts. A service worker file served from the app's origin
  is `'self'` and passes; a manifest and icon files are not scripts
  and are unaffected. This was verified, not assumed: the policy
  needed no change.
- **The in-page API has no delivery channel.** The page's browsing
  context must be alive: a background tab is fine, a locked phone or
  a closed app is not. iOS suspends backgrounded web apps, so the
  30-minute reminder can be missed if the app is suspended
  mid-interval.

## Decision

We will add browser notifications for the two focus events using the
in-page Notification API, and the minimal PWA work that makes them
work on iPhone. No Web Push, no VAPID, no `pywebpush`, no backend
change: the ntfy path is untouched and complements the new channel.

1. **PWA assets.** `webui/public/manifest.webmanifest` (name,
   short name, `display: "standalone"`, `start_url: "/"`, theme
   colour, icons) linked from `webui/index.html`; `icon-192.png` and
   `icon-512.png` generated from the existing favicon (the default
   icon, no design task); `webui/public/sw.js`, a pass-through
   service worker whose only behaviour is a `notificationclick`
   handler that focuses an open app window or opens `/focus`. No
   caching: a pass-through worker carries no stale-bundle risk. No
   `push` handler in this phase; the follow-up adds it. The worker is
   registered from `webui/src/main.tsx` after load.
2. **Pure helpers** (`webui/src/lib/notifications.ts`): feature
   detection (`"Notification" in window`, plus the secure-context and
   service-worker checks), the prompt-once bookkeeping
   (`localStorage`, so the app never asks twice), and the trigger
   arithmetic: the end-of-session transition read from the poll, and
   the 30-minute crossings of a running session, deduped per uid
   against the session's `last_milestone_minutes`. Unit tested with a
   fixed clock.
3. **One hook** (`webui/src/hooks/use-focus-notifications.ts`),
   mounted in the shell next to the poll it observes. It fires:
   - the end of a session, when a uid leaves the running list while
     the app is open (the countdown hitting zero, stopped by the
     scheduler, or a stop from any device);
   - the 30-minute milestone, once per uid per crossing, computed
     against `last_milestone_minutes` so a reload does not re-fire a
     crossing the server already recorded.
   Display goes through the service worker registration's
   `showNotification`, the one path that works on iPhone and desktop
   alike. Text mirrors the ntfy builders.
4. **The prompt UX.** Permission is requested once, from a user
   gesture, at the first focus-session start (the start dialog's
   confirm path and the quick starts). In an iPhone Safari tab, where
   feature detection fails, the app shows the Add-to-Home-Screen
   instruction instead. Settings > Notifications carries a one-time
   "Enable notifications" control and a status line (granted /
   denied / unsupported); after a denial the control says so and
   offers nothing else. Local state only; no new provider.
5. **The known limit, stated plainly.** No notification fires when
   the phone is locked or the app is closed, because the in-page API
   has no delivery channel. On iPhone the app must be installed to
   the Home Screen (iOS 16.4+), opened from its icon, and kept open
   during the session. This is accepted for phase 1: the workflow is
   to keep the app open during a session.

## Status

Accepted (Gen approved 2026-12-27). Plan: `docs/plans/web-notification.md`.

## Consequences

Positive:

- Focus notifications reach the iPhone without the blocked ntfy
  channel, over the app's own HTTPS origin, with zero backend
  surface: no dependency, no keys, no new routes, no config.
- The triggers, the poll and the milestone arithmetic already exist;
  the hook adds observation, not new state.
- The text reads the same as ntfy, so the two channels do not
  contradict each other.

Negative:

- Notifications stop when the page is not running: a locked phone, a
  closed app, or iOS suspending a backgrounded web app. Phase 1
  accepts this.
- A denied permission cannot be re-asked by the app; the only path
  is the user's browser settings.
- The service worker is new machinery. Kept minimal (no caching, no
  push handler) to keep the risk small.
- Both channels fire for the same events. Accepted as complementary;
  if the duplication becomes noise, a later step can turn ntfy off
  per user in config.

Neutral / follow-up:

- **Web Push is the documented next step** when locked-phone delivery
  is needed: service worker `push` handler, `PushManager.subscribe`,
  VAPID keys and a subscription store on the backend (a new
  dependency, needing developer approval per AGENTS.md), delivered
  through FCM/Mozilla/Apple's push services to a locked phone and a
  closed app. Phase 1 is built for it: the worker, the manifest and
  the display path already exist; Web Push adds the delivery
  channel, not the triggers.
- References: ADR-027 (the ntfy channel this complements), ADR-028
  (`last_milestone_minutes` is server-persisted), ADR-029 (the
  scheduler stops countdowns server-side), ADR-037 (the SPA boundary
  and the CSP), ADR-040 (the facade owns the side effects of a
  domain event, ntfy's included), ADR-044 (the fullscreen focus
  overlay the notification's tap leads to).
