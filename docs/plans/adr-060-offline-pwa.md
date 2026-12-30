# Plan for adr-060

## Steps

### Phase 0: the ADR and the plan (no code)

1. Create `docs/adr/adr-060-offline-pwa.md`, amending ADR-054's
   no-caching stance, covering D1 to D9, the outbox shape, S1 to
   S5, and the scope statement (per-device outbox, no
   multi-device merge).
2. Create this plan, `docs/plans/adr-060-offline-pwa.md`.

### Phase 1: the shell and the read cache (no server change)

3. Install `vite-plugin-pwa@2.0.0` (devDependency) and
   `@tanstack/react-query-persist-client@5.108.4` plus
   `@tanstack/query-async-storage-persister@5.108.4` (dependencies)
   with `npm install --save-exact`; commit `package-lock.json`.
4. Add the `VitePWA` plugin to `vite.config.ts` with the D1
   options (`injectManifest`, `rollupFormat: "iife"`,
   `manifest: false`, `injectRegister: null`,
   `devOptions.enabled: false`) and a `__BUILD_ID__` define.
5. Rewrite `webui/public/sw.js`: precache `self.__WB_MANIFEST`
   (defensively `?? []`), `activate` drops old caches and claims
   clients, `fetch` handles navigations network-first with the
   cached `index.html` fallback, precached assets cache-first,
   `/api/*` not intercepted; `notificationclick` unchanged;
   injection point exactly once.
6. Create `webui/src/lib/idb.ts`: narrow `get`/`put`/`delete`/
   `list`/`clear` over named stores, the TanStack `AsyncStorage`
   adapter, and an `IDBFactory` seam for tests.
7. Rework `webui/src/query-client.ts`: build the persister and
   `persistQueryClient` with the two-family predicate (task list,
   active session), `maxAge` 7 days, `buster` the build id.
8. Rework `webui/src/main.tsx`: await the restore before the
   first render, keep the manual SW registration.
9. Rework `webui/src/router.tsx` `guardLoader`: 401 still
   redirects; a network failure (not `ApiError`) lets the
   navigation through.
10. Rework `webui/src/api/mutations.ts` sign-out path: clear
    persisted storage next to `queryClient.clear()`.

### Phase 2: the outbox and the offline writes that need no server change

11. Add `NetworkError` to `webui/src/api/client.ts`, wrapping the
    `fetch` rejection.
12. Create `webui/src/lib/outbox-store.ts`: the item shape from
    ADR-060, enqueue, read, remove, change notification.
13. Create `webui/src/api/outbox.ts`: the drain algorithm,
    backoff `min(2s * 2^(n-1), 5min)` with jitter, outcome
    classification, invalidation, triggers (start, `online`,
    debounced enqueue, 30s tick, manual retry); no Background
    Sync.
14. Create `webui/src/hooks/use-outbox.ts` and
    `webui/src/components/OfflineBanner.tsx` with the pending
    row marker.
15. Offline branches in `webui/src/api/mutations.ts` for
    `patch_task` (edit and mark-done) and `stop_session`: network
    failure enqueues and the mutation resolves; HTTP error does
    not enqueue and rejects; optimistic write proceeds; `onError`
    reverts only on refusal. Create/start branches land in Phase 4.

### Phase 3: the server changes S1, S2, S3 and S5

16. Add `uid` to `TaskCreateIn` and `FocusSessionStartIn` and
    `start` to `FocusSessionStartIn` in `src/genesis/api/schemas.py`;
    thread them through the domain facade and the CalDAV layer;
    get-or-create semantics (existing UID returns 200 with the
    current resource and no second `created` event; fresh UID
    returns 201).
17. `due = start + duration_minutes` for a countdown when a
    client `start` is supplied.
18. Map `ETagMismatchError` on the task write path to 409, not
    500, with the regression test that forces the race.
19. Replay marker so a replayed start does not fire a late ntfy
    "session started" and a replayed create does not log a second
    `created` activity event.
20. Python tests for S1, S2, S3 and S5 in the style of
    `tests/test_api_focus_sessions.py` and `tests/mock_caldav.py`.

### Phase 4: offline create and offline session start (client)

21. Create `webui/src/lib/uid.ts` generating `t-` or `l-` plus 6
    base36 characters via `crypto.getRandomValues`.
22. Offline `create_task` and `start_session` branches in
    `webui/src/api/mutations.ts` carrying `client_uid` and
    `depends_on` (a session start aligned to an offline-created
    task depends on that create).
23. Disable the recurrence option in the create form while
    offline.

### Tests

24. Unit tests per ADR-060: in-memory IndexedDB fake, outbox
    store, replay engine against a fetch stub, offline branch of
    each mutation, persistence predicate, uid generator, guard.
25. Add `tools/offline-probe.mjs` in the shape of
    `tools/filter-panel-probe.mjs` using
    `context.setOffline(true/false)` against the dev instance
    only; run it and look at the screenshot.
26. `make webui-build` assertions: exactly one `sw.js` in
    `webui/dist` with the injected precache manifest, precache
    does not list `sw.js`, `index.html` has exactly one manifest
    link and no injected register script, built worker is a
    classic script.
27. Run the Python gate (`uv run ruff check .`, `uv run pytest
    -q -m 'not integration'`, `uv run pyright src/ tests/`) and
    the webui gate (`npm run typecheck`, `npm run lint`,
    `npm run test`).

### Out of scope

Phase 5 (S4 version stamps and the conflict UI) and Phase 6
(polish). S6 is deferred.