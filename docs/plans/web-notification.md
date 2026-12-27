# Plan: browser notifications for focus sessions (phase 1: in-page API + PWA install)

Status: plan only. No code written, no branch, no commits.
Decisions locked by Gen on 2026-12-27 (see "Locked scope" below).

## Locked scope (2026-12-27)

- The **in-page Notification API** for the two notifications: the end
  of a focus session, and a reminder every 30 minutes of a running
  session.
- The **PWA work needed to make notifications work on iPhone**: the
  web manifest, the icons (default icon is fine, no design task), and
  the service worker only to the extent the PWA needs it
  (manifest + icons + installability).
- **No Web Push, no VAPID, no pywebpush, no backend push endpoints**
  in this phase. Alisa will install the PWA on her iPhone and keep
  the app open during a focus session.
- Web Push is the documented follow-up (section "Follow-up: Web
  Push", ADR-054 sketch). Out of scope here; the record stays
  complete.

## Known limit, stated plainly

**No notification when the phone is locked or the app is closed.**
The in-page Notification API has no delivery channel: the page must
be running the code. On iPhone the app must additionally be installed
to the Home Screen (iOS 16.4+), opened from the icon, and kept open
during the session. If the screen locks, iOS suspends the web app,
and neither the end-of-session nor the 30-minute notification fires.
This is accepted for phase 1: Gen's workflow is to keep the app open
during a session. Web Push is the step that removes this limit, and
it is described in the follow-up section.

## Goal

The web app notifies by itself over HTTPS for two events:

1. the end of a focus session (countdown hits zero, or the session
   stops);
2. every 30 minutes of a running focus session.

The backend keeps its ntfy notifications (ADR-027); the browser
notifications complement them. The motivating case is Alisa's iPhone,
where Apple blocks the self-hosted ntfy push. With the PWA installed
and the app open, the in-page API works there.

## 1. Current state

(Kept from the investigation; the parts that only mattered for Web
Push have moved to the follow-up section.)

### How a focus session runs

- A session is a CalDAV VTODO created by
  `Facade.start_session` (`src/genesis/core/facade.py`): label,
  `start`, optional `due`, mode (`countdown` or `countup`), status
  `IN_PROGRESS`. The server is the single source of truth
  (ADR-014, ADR-029).
- The SPA learns about sessions by polling:
  `useRunningSession()` in `webui/src/api/queries.ts` polls
  `GET /api/v1/productivity/time_log/active` every 5 s. The poll
  carries the session's identity (`uid`, `start`, `due`, `mode`,
  `category`, `task_title`, `last_milestone_minutes`); the seconds
  are ticked locally by `useTicker(1_000)` (`webui/src/hooks/use-ticker.ts`).
  There is no client-side timer that survives a reload.
- The clock arithmetic is pure, in `webui/src/lib/focus.ts`:
  `sessionSeconds`, `remainingSeconds`, `elapsedSeconds`,
  `clockUrgency`, and the milestone helper `minutesToNextMilestone`
  (the 30-minute cadence constant `MILESTONE_MINUTES = 30` lives
  here too).
- The surfaces: `FocusClock` (the top-bar pill), the session cards on
  `webui/src/routes/focus.tsx`, and the fullscreen overlay
  (`?fullscreen`, `FocusSessionOverlay`, ADR-044). The overlay is
  rendered only while the parameter is present and a session is
  running; it ticks on the same poll plus `useTicker`.

### How a session ends

- Countdown reaching its `due`: the backend `FocusScheduler`
  (`src/genesis/focus_scheduler/scheduler.py`, ADR-029) auto-stops it
  through `Facade.stop_session`, which owns the `session_finished`
  ntfy notification (ADR-040). The browser sees the session vanish
  from the active poll within one 5 s interval.
  `useRefreshStatisticsOnSessionEnd` already detects exactly this
  transition (uid was running, is not running any more).
- Manual stop (pill, card, overlay): `useStopFocusSession` mutation.
- A countup session has no end; it ends only by a stop.

### Where session state lives

Server (CalDAV) for everything durable, including
`last_milestone_minutes` (ADR-028). Client for nothing durable.

### What the backend already notifies (ntfy, ADR-027/028/029)

- `src/genesis/notify/facade.py`: `NotifyFacade`, one stdlib POST per
  message to `{ntfy.url}/{ntfy.topic}`. Best-effort, no retry, no
  queue.
- `src/genesis/notify/messages.py`: pure builders `session_started`,
  `session_milestone` ("Focus milestone", "<label> · N min"),
  `session_finished` ("Focus session finished", "<label>").
- Fire points: `Facade.stop_session` fires `session_finished` on an
  If-Match win; `Facade.start_session` fires `session_started`; the
  `FocusScheduler` daemon thread fires `session_milestone` on every
  30-minute crossing, persist-before-notify, race-safe across devices.
- Config: `Configs.ntfy` (`src/genesis/configs.py`), per-user YAML +
  env overrides; edit surface on the Settings page's Notifications
  tab (ADR-035), which reads the configuration document
  (`ntfy.url`, `ntfy.topic`).

### Frontend conventions and ADRs relevant here

- `docs/webui-frontend-conventions.md` and ADR-037: the nine buckets,
  one-way imports (`lib/` is a leaf), `boundaries.test.ts` enforces it.
- ADR-037 section 3: FastAPI serves the built SPA from `webui/dist`
  and every response carries the strict CSP
  (`src/genesis/api/static.py`): `script-src 'self' ...`, no
  `unsafe-inline`, `connect-src 'self'`. There is no inline script in
  the bundle. A service worker file served from the app's origin is
  `'self'` and passes; a manifest and icon files are not scripts and
  are unaffected.
- No service worker exists today: no `sw.js`/`sw.ts` anywhere in
  `webui/`, no `navigator.serviceWorker` call, no web app manifest,
  no `<link rel="manifest">` in `webui/index.html`. `webui/public/`
  holds only the favicon.
- No browser-`Notification` code exists today; the only "Notification"
  in the SPA is the Settings tab named after ntfy.

## 2. The technology question (phase 1 scope)

### The in-page Notification API

- `Notification.requestPermission()` and `registration.showNotification()`
  (or the `Notification` constructor where supported). Requires a
  secure context: HTTPS or `localhost`. Prod is HTTPS now, so this is
  satisfied there. The dev instance is plain HTTP over the LAN, so it
  is not a secure context except on `localhost`; verification on a
  phone needs either `localhost` or an HTTPS tunnel.
- What it can do: display a notification while the page's browsing
  context is alive. A background tab, a phone with the screen on and
  the app in the foreground, another window: fine. Phone locked, OS
  killed the tab, or the app closed: no. There is no delivery channel;
  the page itself must be running the code.
- The permission prompt: Safari (desktop and iOS) requires a user
  gesture; Firefox on Android prompts only on a gesture too. A request
  on page load or from a timer does not prompt. The app asks once,
  from a tap, and never nags.
- iOS Safari reality (this is the decisive fact for Alisa): in a
  Safari **tab** on iPhone, the `Notification` interface is undefined
  entirely. `'Notification' in window` is false, and touching
  `Notification.requestPermission` throws `ReferenceError`. WebKit
  only exposes `Notification` when the page runs as a Home Screen web
  app (Add to Home Screen; iOS 16.4+). Even inside the installed app,
  `new Notification()` is not a supported path: the only way to
  display is `registration.showNotification()` from a service worker
  registration. So the phase 1 design must (a) make the site
  installable (manifest with `display: standalone`, icons), and
  (b) display notifications through the service worker's
  `showNotification`, not the constructor.
- Desktop and Android Chrome/Firefox/Edge: works from a tab, with the
  usual permission prompt. The constructor path works there too, but
  the service-worker path works everywhere phase 1 supports, so the
  app uses one display path.

### What phase 1 does NOT get (Web Push, see follow-up)

- Delivery when the page is closed or the phone is locked.
- The backend fan-out to stored subscriptions, VAPID keys, push
  endpoints.

## 3. Design (phase 1)

### Frontend

- **Service worker** (`webui/public/sw.js`): registered from
  `main.tsx`. It does two things and nothing else: it exists so the
  site is a PWA (installable on iPhone), and it owns the `push`-free
  display path via `registration.showNotification` calls made from
  the page (the worker also handles `notificationclick` to focus or
  open `/focus`). No caching: a pass-through worker, so there is no
  stale-bundle risk and no cache-invalidation machinery to maintain.
  A worker with no `push` handler is fine for phase 1; the follow-up
  adds the handler.
- **Manifest** (`webui/public/manifest.webmanifest`): `name`,
  `short_name`, `display: "standalone"`, `start_url: "/"`,
  `theme_color`, and icons. Linked from `webui/index.html`. The
  default icon is fine: generate 192 and 512 px PNGs from the existing
  favicon (no design task). `display: standalone` is what makes iOS
  (up to 18) treat a Home Screen add as a web app, which is the
  precondition for `Notification` to exist on iPhone at all.
- **Permission and subscription-free display**: a small module
  (`webui/src/lib/notifications.ts`, pure helpers: feature detection,
  the prompt-once bookkeeping) plus a hook
  (`webui/src/hooks/use-focus-notifications.ts`) that owns the two
  triggers. Permission is requested once, from a tap, and the result
  is remembered in `localStorage` (the browser remembers a denial
  anyway; the app just does not ask twice). If denied or unsupported,
  the app works exactly as today, it just shows no notification.
- **The two triggers**, wired into the existing session lifecycle
  (no new polling, no new state):
  - **End of session.** The hook watches the running-session poll the
    same way `useRefreshStatisticsOnSessionEnd` does: a session that
    was in the running list and is not any more has ended. When it
    ends and the app was showing it (or any session ended while the
    app is open), show "Focus session finished" with the label. This
    covers the countdown hitting zero (the scheduler stops it
    server-side and the poll carries the change) and a manual stop.
  - **30-minute reminder.** The hook watches the local tick against
    the running session's elapsed time and fires once per 30-minute
    crossing per session uid (deduped in a ref, keyed on uid, so a
    reload does not re-fire a crossing that already passed: compare
    against `last_milestone_minutes` from the poll, which the server
    already persists per ADR-028). Text mirrors the ntfy builder:
    "Focus milestone", "<label> · N min".
- **The prompt moment.** Ask once, at a sensible moment, never nag.
  Chosen moment: the first time the user starts a focus session from
  the app (the start dialog's confirm, or right after a session
  starts). Rationale: it is the moment the notifications are about,
  it is a user gesture, and it happens at most once per lifetime.
  Fallback surface: a one-time "Enable notifications" control on the
  Settings > Notifications tab for anyone who missed it (and for
  re-asking after a browser-side reset). If the browser reports
  `denied`, the control says so and offers nothing else.
- **iOS install guidance.** In a Safari tab on iPhone, feature
  detection (`"Notification" in window` false) shows a short
  "Add to Home Screen, then open the app from its icon" instruction
  instead of a permission prompt. No platform sniffing beyond the
  feature test; the test is the install check.

### Backend

None in phase 1. No new routes, no new dependency, no config, no
keys. The ntfy path is untouched. (The follow-up section records what
Web Push would add.)

### UX summary

- Notification text mirrors the ntfy builders, so the two channels
  read the same: "Focus session finished" / "<label>", "Focus
  milestone" / "<label> · N min".
- Tap behaviour: `notificationclick` focuses an open app window or
  opens `/focus`. (On iOS the installed app is the target; there is
  no deep-link nuance to solve in phase 1.)
- No badge, no actions, no silent notifications.

## 4. Risks and limits (phase 1)

- **The locked-phone limit is real and accepted** (see "Known limit"
  above). If Gen's workflow changes to "start a session and walk
  away", phase 1 does not cover it and Web Push becomes the next
  phase, not a patch.
- **iOS suspends backgrounded web apps.** Keeping the app open means
  keeping the screen on or the app in the foreground; iOS may still
  suspend it after a while. The 30-minute reminder can be missed if
  iOS suspends the app mid-interval. This is inherent to the
  mechanism, not a bug to fix.
- **Permission is per-origin and the browser remembers it.** A denied
  prompt cannot be re-shown by the app; the only path is the user's
  browser settings. The app must not pretend otherwise.
- **The service worker is new machinery**, kept minimal (no caching)
  to keep the risk small. It must be registered from the app's origin
  and passes the existing CSP as `'self'`; verify, do not assume.
- **Duplicate notifications with ntfy.** Both channels fire for the
  same events. Accepted: they complement, and on Alisa's iPhone ntfy
  is the unreliable one anyway. If the duplication becomes noise, the
  follow-up can turn ntfy off per user in config.

## 5. Follow-up: Web Push (out of scope, recorded for completeness)

Web Push is the documented next step when locked-phone delivery is
needed. Sketch, so the record is complete (this is the ADR-054
sketch; the ADR itself is written when the phase starts):

- **Mechanism**: service worker + `PushManager.subscribe` + VAPID.
  The backend stores subscriptions per user/device, encrypts payloads
  (RFC 8291) and POSTs them to the push service with a VAPID JWT
  (RFC 8292). Delivery through FCM/Mozilla/Apple's `*.push.apple.com`
  reaches a locked phone and a closed app.
- **What it adds**: the `pywebpush` dependency (developer approval
  per AGENTS.md), `Configs.push` with VAPID keys (YAML +
  `GENESIS__PUSH__*` env overrides, ADR-007 pattern), a per-user
  subscription store, `POST/DELETE /api/v1/push/subscriptions`
  (ADR-038, CSRF), a `push` handler in the existing service worker
  (which must always `showNotification`; Safari revokes permission
  otherwise), `pushsubscriptionchange` re-subscription, and the
  fan-out at the existing fire points (`stop_session`, scheduler
  milestone loop), best-effort like ntfy.
- **iOS constraints it must respect**: iOS 16.4+, Home Screen web
  app, permission from a tap, `userVisibleOnly: true`, no silent
  push, manual Add-to-Home-Screen instruction (no `beforeinstallprompt`
  on WebKit).
- **ADR**: ADR-054, "Browser web push notifications for focus
  sessions", extending ADR-027/028/029. It is an ADR because it adds
  a subsystem, keys and hard-to-reverse commitments.

Phase 1 is built so the follow-up drops in: the service worker and
manifest already exist, the display path is already
`registration.showNotification`, and the triggers already exist. Web
Push adds the delivery channel, not the triggers.

## 6. Plan (phase 1)

Branch: `feature/focus-browser-notifications` (off main, per
AGENTS.md). No commits until developer sign-off.

### Step 1: ADR + plan approval

Write `docs/adr/adr-054-in-page-notifications-and-pwa.md` (Nygard
format): the in-page Notification API for the two focus events, the
PWA install (manifest, icons, minimal service worker), the known
limit, and the Web Push follow-up as the documented next step.
Referencing ADR-027/028/029/037/044. Developer reviews and approves
before coding (AGENTS.md workflow).

### Step 2: PWA assets

- `webui/public/manifest.webmanifest`: name, `short_name`,
  `display: "standalone"`, `start_url: "/"`, icons, theme colour.
- Icons: generate `icon-192.png` and `icon-512.png` from the existing
  favicon (default icon, no design task). Add to `webui/public/`.
- `webui/index.html`: `<link rel="manifest" href="/manifest.webmanifest">`.
- `webui/public/sw.js`: pass-through worker; `notificationclick`
  opens/focuses `/focus`. No caching, no `push` handler yet.
- `webui/src/main.tsx`: register the worker after load; keep the
  registration reachable for the display path.
- CSP check: the worker and manifest are `'self'`; no CSP change
  expected. Confirm against `src/genesis/api/static.py` and
  `tests/test_api_static.py`.

### Step 3: notification helpers (pure, leaf layer)

- `webui/src/lib/notifications.ts`: feature detection
  (`"Notification" in window`, `PushManager` not needed in phase 1),
  the prompt-once bookkeeping (localStorage key), the trigger
  arithmetic for the two events (end-of-session transition from the
  poll; 30-minute crossings deduped per uid against
  `last_milestone_minutes`). Pure functions, unit tested with a fixed
  clock, like `lib/focus.ts`.

### Step 4: the hook and the two triggers

- `webui/src/hooks/use-focus-notifications.ts`: mounted in the shell
  (it needs the running-session poll, which the shell already runs,
  and the local tick). Fires:
  - end of session: a uid leaves the running list while the app is
    open;
  - 30-minute crossing: elapsed time crosses a multiple of 30 for the
    leading session, once per uid per crossing.
  Displays via the service worker registration's
  `showNotification` (the one path that works on iPhone and desktop
  alike). Text mirrors `notify/messages.py`.
- The hook reads no provider; it reads the query and the ticker. If
  two unrelated surfaces end up needing the permission state, a
  provider is the conventions' answer, but phase 1 expects none.

### Step 5: the prompt UX (ask once, never nag)

- First focus-session start (the start dialog's confirm path or right
  after `start.mutateAsync` succeeds): if permission is `default` and
  the context supports it, request it from the gesture. On iPhone in
  a tab, show the Add-to-Home-Screen instruction instead.
- Settings > Notifications tab: a one-time "Enable notifications"
  control for anyone who missed the first prompt, and a status line
  (`granted` / `denied` / `unsupported`). No re-prompt after a
  denial.
- Local state only; no new provider.

### Step 6: tests

- Frontend unit (vitest): the pure helpers in `lib/notifications.ts`
  (crossing arithmetic, dedup, prompt-once bookkeeping) with a fixed
  clock; the hook's two triggers with the poll and ticker mocked; the
  feature-detection branches (unsupported, denied, granted) with
  `Notification` stubbed in the test setup (jsdom has none).
- The service worker file is not unit tested (it is a few lines of
  platform glue); it is covered by the dev-instance check below.
- `make check` (Python gate unchanged; SPA gate: typecheck, lint,
  vitest, boundaries) before hand-off.

### Step 7: dev-instance verification

- The dev instance is plain HTTP on the LAN: not a secure context.
  The in-page API works on `localhost` over HTTP, so:
  1. `make dev-up`, `make dev-info`.
  2. Open `http://localhost:<port>`: the worker registers, the
     manifest is served, the app is installable (check the manifest
     in devtools).
  3. Start a short countdown session, grant the prompt at first
     start, let it hit zero: the end-of-session notification appears.
  4. Start a session and fast-forward or wait out one 30-minute
     crossing (or drive the tick in devtools): the milestone
     notification appears once.
  5. Deny the prompt once, reload: no second prompt, app works.
  6. Screenshot the Settings notifications surface
     (`make webui-shot ROUTE=/settings?tab=notifications WIDTHS=390,1440`)
     and look at it.
  7. `make dev-reset`, `make dev-down`.
- PWA install check (Add to Home Screen) needs HTTPS or a real
  device; on the LAN dev instance it cannot be exercised. The real
  iPhone check happens after deploy (step 8).

### Step 8: post-deploy iPhone verification (Alisa's device)

1. Open the prod HTTPS URL in Safari, Share > Add to Home Screen,
   open the app from its icon.
2. Confirm the app opens as a web app (no browser chrome) and the
   permission prompt appears at the first session start.
3. Run a short countdown session with the app open and the screen on:
   confirm the end-of-session notification appears on the Lock Screen
   or Notification Center.
4. Confirm the 30-minute reminder fires once with the app open.
5. Record the known limit for Gen: locking the screen or closing the
   app stops notifications until the app is reopened.

### Sizing (phase 1)

- PWA assets (manifest, icons, worker, registration): ~half a day.
- Helpers + hook + triggers: ~1 day including tests.
- Prompt UX + settings control: ~half a day.
- ADR + review: ~half a day.
- Dev verification: ~half a day. iPhone verification: after deploy,
  ~1 hour on Alisa's device.

Roughly 2-3 working days total. The reduced scope removes the whole
backend push subsystem (dependency, keys, store, routes, fan-out),
which was the bulk of the original estimate.

## Findings that contradict the request's assumptions

(Kept from the investigation; items 1 and 2 still shape what Alisa
will experience, item 3 is now in scope as PWA work, item 4 is
deferred to the follow-up.)

1. **"HTTPS now live means the web app can ask for notification
   permission" is not true on iPhone.** On iOS, a Safari tab does not
   expose the `Notification` interface at all; permission can only be
   requested inside a Home Screen web app (iOS 16.4+). HTTPS is a
   necessary but not sufficient condition. Alisa must add the site to
   her Home Screen and open it from the icon before anything can be
   asked or delivered. Phase 1 accepts this: she installs the PWA and
   keeps the app open.
2. **The in-page `new Notification()` constructor is not a viable
   display path on iOS**, even inside the installed app; the only
   supported path is a service worker's `showNotification`. Phase 1
   therefore registers a (minimal, pass-through) service worker and
   displays through it, on every platform.
3. **The app has no service worker and no manifest today.** Both are
   new in phase 1, and the strict CSP (`script-src 'self'`, no
   inline) must be verified against the worker file (it passes as
   `'self'`, but the check belongs in the work).
4. **A new Python dependency would be required for Web Push**
   (`pywebpush` or equivalent; the repo has none). Deferred to the
   follow-up; no dependency is added in phase 1.
