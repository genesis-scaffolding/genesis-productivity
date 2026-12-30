# 060. Offline capability for the PWA

## Context

The PWA is installable and shows focus notifications (ADR-054), but
it needs the network for every read and every write. On a train or
in a basement the app shows an error page, and a change the user
makes offline is lost. The app has to work offline: the shell, the
task list and the running session readable, and the writes queued
and sent when the network comes back.

Forces at play:

- **The worker was kept pass-through on purpose (ADR-054).** A
  caching worker carries stale-bundle risk. Caching is now wanted,
  but only for the shell: the data is the query cache's business,
  and a service-worker response cache would be invisible to the
  app, unversioned and untestable.
- **The dev workflow is fragile.** The dev instance is served by
  the Vite dev server with a raw `webui/public/sw.js`. Any plugin
  that injects a registration script, emits a manifest or serves a
  development worker changes the instance the browser probes
  drive.
- **The route guard calls the API directly.** Offline it rejects
  with a network error, which is neither a 401 nor a success, so
  a cold offline start never reaches a page.
- **None of the five writes is idempotent at the HTTP level.**
  A retried task create mints a second UID and logs a second
  `created` event; a retried session start mints a second session
  and fires a second ntfy notification. A queue that retries a
  create blindly duplicates work.
- **The task write race is a 500.** `CalDAVObject.save()` raises
  `ETagMismatchError` on a 412, and only the stop path catches it.
  A task patch that loses the race is indistinguishable from a
  server crash.
- **The version primitive is the CalDAV ETag, and `modified` is
  not one.** `modified` is written only on create; the update path
  does not touch it. Conflict detection needs the ETag, which is
  S4 and is deferred to Phase 5.
- **iOS Safari has no Background Sync** and evicts web storage
  under pressure. The replay must run from the page, and the
  outbox is a known loss risk, surfaced rather than hidden.

## Decision

We will add offline capability in four layers, keeping the worker
and the replay engine independent: the page coordinates them.

1. **The shell worker is built by `vite-plugin-pwa` in
   `injectManifest` mode, amending ADR-054's no-caching stance.**
   The custom worker file stays at `webui/public/sw.js`. The
   plugin configuration is: `strategies: "injectManifest"`,
   `srcDir` and `filename` at their defaults (`public`, `sw.js`),
   `injectManifest.rollupFormat: "iife"` (the default `"es"`
   builds a module worker, which the classic registration in
   `main.tsx` cannot run), `manifest: false` (the repo's
   hand-written manifest is authoritative; the plugin must not
   emit or link a second one), `injectRegister: null` (the manual
   registration in `main.tsx` stays, failure swallowed), and
   `devOptions.enabled: false` (the dev server is untouched by
   construction). The worker source reads the injection point
   defensively (`self.__WB_MANIFEST ?? []`), so it is valid both
   as the raw dev file and as the injected build, and the
   injection point appears exactly once. The worker precaches
   the build's assets, serves navigations network-first with the
   cached `index.html` as the fallback, serves precached assets
   cache-first, drops the old cache buckets on `activate`, and
   claims its clients. It never intercepts `/api/*`. The
   `notificationclick` handler is unchanged.
2. **The cached reads are TanStack Query persistence, and only
   the reads.** `persistQueryClient` with
   `createAsyncStoragePersister` over an IndexedDB async storage
   adapter. Only two query families are dehydrated: the task
   list (`queryKeys.tasks.listPrefix`) and the running session
   (`queryKeys.timeLog.active`). `maxAge` is 7 days, a
   whole-store expiry. `buster` is the build id, so a deploy
   drops the persisted store. Sign-out calls
   `persister.removeClient()` next to the existing
   `queryClient.clear()`. The app awaits the restore before the
   first render. The session and the configuration are not
   persisted.
3. **The outbox and the replay engine stay custom.** The outbox
   is one IndexedDB store, `outbox`, in the same database as the
   `query-cache` store but a separate store, so clearing the
   read cache on sign-out cannot throw a queued write away. An
   item carries: its own `id`, the `kind` (`create_task`,
   `patch_task`, `start_session`, `stop_session`), the exact
   request `payload`, the `client_uid` for the creates, the
   `depends_on` ids, `created_at`, `attempts` and `last_error`.
   The engine drains serially, one pass at a time, in
   `created_at` order with `id` as the tie-break. An item is
   ready when every dependency has landed or been dropped or
   permanently failed; a failed dependency fails its dependents.
   A retryable failure blocks the item and its dependents but
   not unrelated items, and backs off as
   `min(2s * 2^(n-1), 5min)` with jitter in [-0.2, +0.2]. The
   triggers are: app start after the restore, the `online`
   event, a debounced enqueue, a 30 second tick, and a manual
   retry. There is no Background Sync. The outbox lifetime is
   30 days, matching the session cookie's `Max-Age`, with a
   per-item discard and a discard-all. The outbox is not
   cleared on sign-out.
4. **The offline branch is on the fetch outcome, never on
   `navigator.onLine`.** `api/client.ts` gains a `NetworkError`
   wrapping the `fetch` rejection. A network failure enqueues
   and the mutation resolves; an HTTP answer of any status is
   not queueable and the mutation rejects, and `onError`
   reverts the optimistic write only on a refusal. The replay
   runs from the page through `apiSend`, so it carries the
   cookie and passes the CSRF check. The worker and the replay
   engine never talk to each other.
5. **The route guard tolerates a dead network.** A 401 still
   redirects to `/login`. A network failure lets the navigation
   through: the answer is unknown, not negative. The shell
   renders and the persisted task list serves the page.
6. **Client UIDs and get-or-create (S1).** The client generates
   UIDs in the server's shape, `t-` or `l-` plus 6 base36
   characters, drawn with `crypto.getRandomValues`. `POST
   /productivity/tasks` and `POST /productivity/time_log`
   accept a client-supplied `uid`: an existing UID returns 200
   with the current resource and creates nothing (no second
   `created` activity event, no second ntfy notification); a
   fresh UID returns 201 and stores under that UID.
7. **Client-supplied start (S2).** `POST /productivity/time_log`
   accepts a client `start`. For a countdown, `due` is
   `start + duration_minutes`, so an offline session records
   its real start and its intended target.
8. **The task race maps to 409 (S3).** `ETagMismatchError` on
   the task write path becomes a 409, not a 500. The client
   classifies it as a conflict, re-reads, and drops the item
   when the desired state is already reached.
9. **The replay marker (S5).** A replayed start carries a
   marker so the server does not fire a late ntfy "session
   started", and a replayed create does not log a second
   `created` activity event. Get-or-create already prevents
   the second event; the marker covers the start.
10. **The outcome classification of a replay.** 2xx: remove
    and invalidate the affected query keys. 409 "Session
    already completed": success, remove. 409 "Session was
    modified concurrently": re-read; drop when the desired
    state is reached, else re-queue with backoff. Any other
    409, a 403, or a 4xx: park with the message, do not retry.
    404: drop. 401: park the whole outbox and ask for a
    re-login, discarding nothing. 5xx and network failure:
    retry with backoff.
11. **The conflict policy, for the record.** Auto-merge
    different fields; ask on the same field. Session times are
    the real start and the real stop. Offline creates are
    plain tasks only, no recurrence. S6 is deferred. Phase 5
    (S4 version stamps and the conflict UI) and Phase 6
    (polish) are out of scope for this branch.
12. **Scope.** The outbox is per-device. There is no
    multi-device merge: resolution is by arrival order, and a
    second device sees a queued write only after the replay.

The three dependencies, all at exact versions: `vite-plugin-pwa`
2.0.0 (devDependency), `@tanstack/react-query-persist-client`
5.108.4 and `@tanstack/query-async-storage-persister` 5.108.4
(dependencies). No other dependency is added; the IndexedDB
fake for tests is written in the repository.

## Status

Accepted (Gen approved 2026-12-30). Amends ADR-054 (the
no-caching stance). Plan: `docs/plans/adr-060-offline-pwa.md`.

## Consequences

Positive:

- The app opens offline and shows today's tasks and the running
  session from the persisted query cache, and writes made
  offline survive a tab close and replay in order.
- The worker's surface stays small: shell only, versioned
  cache buckets, dropped on `activate`. The data policy is
  visible to the app, versioned by the buster, and cleared on
  sign-out.
- Get-or-create makes creates replay-safe without a separate
  idempotency key, and the client UID shape keeps ADR-016's
  collision risk unchanged in kind.

Negative:

- The persisted task list can be days old. The `maxAge`, the
  buster and a visible cached-data marker bound the staleness.
- iOS Safari can evict web storage under pressure, and the
  eviction can take the outbox with it. The reads are
  re-fetchable; a lost write is not. The banner surfaces the
  queue so the loss is visible, not silent.
- A 409 "modified concurrently" on a task write is classified
  by message until S4 lands; the message strings are stable in
  the server code.
- Offline creates widen the UID pool from a device that may
  be offline for days. A collision means the second create
  silently returns the first; the shape and the risk are the
  ones ADR-016 already accepts.

Neutral / follow-up:

- Phase 5: S4 version stamps (the CalDAV ETag, never
  `modified`) and the conflict UI, auto-merge on different
  fields and ask on the same field.
- Phase 6: the offline indicator, the outbox inspector with
  per-item retry and discard, the cache age in the UI, and
  the worker documentation.
- S6 (clamping an overdue auto-stopped session's
  `completed_at`) stays deferred; an offline session that is
  stopped offline sends its real `completed_at`.