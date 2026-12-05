# 036. Address CalDAV objects by href instead of by filtered query

## Context

Every single-object lookup in the CalDAV layer went through
`calendar.object_by_uid(uid)`. python-caldav implements that as a
filtered `calendar-query` REPORT with a UID filter. Radicale's
`multifilesystem` storage evaluates such a filter by walking every
item in the collection and parsing each `.ics` with `vobject`, so the
lookup is O(n) in the size of the collection.

A task write paid that price several times over:

- the API router read the task to check it existed;
- the facade read the task again for the series-ownership check;
- the task module read it a third time before mutating it;
- the shadow VEVENT maintenance read the events collection.

Four full-collection scans to change one label. The measurements on a
collection of 931 tasks (a replica of the live collection size) gave,
per task write:

```
REPORT .../tasks/   in 0.264 s  -> 207     <- full-collection scan
REPORT .../tasks/   in 0.035 s  -> 207
REPORT .../tasks/   in 0.034 s  -> 207
REPORT .../tasks/   in 0.269 s  -> 207     <- full-collection scan
...
PUT    .../tasks/t-xxx.ics  in 0.006 s -> 204   <- the actual write
```

The write itself was 6 ms. The scans were the cost. The same object,
two ways:

```
direct GET  .../tasks/t-crzapk.ics            -> 0.002 s
object_by_uid(uid)  (filtered calendar-query) -> 0.729 s
direct PUT  same href (If-Match etag)        -> 0.010 s
```

Radicale names a calendar object resource `<uid>.ics` inside its
collection, so a GET or PUT on that href is O(1). The application
never used it.

The user-visible symptom was an agent batch update of eight task
labels taking over a minute. The same pattern made every other
endpoint that touches a big collection slow: `GET /productivity/recurrences`
was quadratic (one task-collection scan per series, 20 s on live),
and the list endpoints inherited one scan per query.

Two other findings came out of the same investigation:

- Every API handler ended with `finally: facade.shutdown()`. The
  facade is cached per subject, so the first request stopped the
  shared Radicale server and the shared focus scheduler, and neither
  was ever restarted.
- The CLI issued one HTTP request per item of a batch, and a new TCP
  connection per request.

## Decision

We will address a CalDAV object by its href (`<collection>/<uid>.ics`)
when the server resolves it, and fall back to the filtered query when
it does not.

### 1. One addressing helper, three states per collection

A new module `src/genesis/caldav/objects.py` owns the addressing. The
facade exposes `load_object(collection, uid)`, and the entity modules
call it instead of `object_by_uid`.

The direct path is validated on every load:

- a 404 (the href does not resolve) is a miss;
- a 200 whose component carries a different UID (the server does not
  name its items by UID) is a miss too.

A miss is ambiguous: the object may not exist, or the server may not
name its items by UID. The resolver therefore keeps one of three
states per collection:

- **unknown** - the collection was never loaded by href. The href is
  tried first; a miss falls back to the filtered query, which tells
  the two cases apart. If the filtered query finds the object, the
  collection is *not addressed by UID*. If it does not, the object
  simply does not exist and the collection stays unknown, so a UID
  that is absent does not disable the fast path for the whole
  collection.
- **addressed by UID** - a direct load succeeded for this collection
  before. The href is tried first; a 404 then means the object does
  not exist, so the filtered query is not issued at all. Without this
  positive fact, every write to a task without a shadow event would
  scan the whole events collection to learn that the shadow is not
  there. A UID mismatch still falls back to the filtered query: the
  object may have been renamed.
- **not addressed by UID** - the filtered query is used directly.

A server whose storage names its items differently therefore degrades
to the previous behaviour instead of breaking, and a collection that
answers by href never pays for a scan it does not need.

### 2. The write path keeps its optimistic concurrency check

The direct save sends `If-Match` with the ETag from the load, exactly
as `obj.save()` does on the python-caldav path. A stale ETag is
rejected with the same `ETagMismatchError` as before. The direct path
replaces only "find one object by UID" and "write that object back";
searches, creates, and deletes keep using python-caldav.

### 3. One scan per write

A write loads its object once and passes it down. The facade loads the
task for the series-ownership check and hands the same object to the
task module; the API router no longer pre-reads the task. The delete
path takes the same shape, and the optional series cancellation rides
along with the delete so the caller does not have to read the task
again to learn its series.

### 4. The recurrence summaries are grouped in memory

`series_summaries` loads the series collection once and the task
collection once, and groups the occurrences by
`X-RECURRENCE-SERIES-ID` in memory. It no longer asks the store for
the occurrences of each series separately, which was one full
collection scan per series.

### 5. A batch endpoint for task updates

The API gains an additive `PATCH /productivity/tasks/batch`:

```jsonc
// request
{"items": [{"uid": "t-abc", "status": "in-progress"}]}
// response 200
{"items": [ ...TaskOut... ], "errors": [{"uid": "t-def", "detail": "..."}]}
```

The items are applied in order. The first failing item stops the
batch and is reported in `errors`; the items applied before it stay
applied. The batch is not atomic, exactly like the per-item loop the
CLI used before. A write that changes a series-owned field of an
occurrence is refused with the same message the single-item path
returns in its 409. The `GET` and `POST` shapes are untouched.

### 6. Shared resources outlive a request

The API router no longer shuts the cached facade down at the end of a
request. The facade is shared: shutting it down stopped the shared
Radicale server and the shared focus scheduler, and neither was ever
restarted. The facade is closed when it leaves the cache, and the
cache is closed when the process exits.

`Facade.shutdown()` stops the DAV server it started but no longer
stops the focus scheduler. The scheduler is a per-user resource owned
by `genesis.focus_scheduler.runtime`, which already documents that "a
Facade that returns from a request does not stop the scheduler". A
caller that owns the scheduler's lifetime calls
`Facade.stop_focus_scheduler()`.

### 7. Amendment to ADR-029

ADR-029 (Accepted) states: "`Facade.shutdown()` calls
`stop_for_user(self._configs.user)` before stopping Radicale. Order
matters: stopping Radicale first would make the next tick fail."

That contract is superseded by this ADR. The scheduler is a per-user,
per-process resource shared by every Facade of that user, and the API
caches one Facade per subject and shares it across requests. A
request-scoped `shutdown()` therefore killed the scheduler for the
whole process after the first request, and the scheduler was never
restarted (`Facade.__init__` is the only place that starts it). The
same call also stopped the API-owned Radicale server.

ADR-029 is not edited; this ADR records the amendment:

- `Facade.shutdown()` stops the DAV server it started. It does not
  touch the focus scheduler.
- `Facade.stop_focus_scheduler()` stops the scheduler of the Facade's
  user. It is called by the owners of the scheduler's lifetime: the
  API's facade-cache eviction, the UI's logout and teardown paths, and
  the `genesis scheduler start` CLI.
- The scheduler's tick still relies on Radicale, so the owner stops the
  scheduler before the server. The API's facade eviction and the UI's
  teardown keep that order.

Everything else in ADR-029 stands: the per-process runtime cache, the
`ensure_scheduler_running` contract, the 5 s tick, and the atexit
drain.

## Status

Accepted. Amends ADR-029 (Accepted): the focus scheduler is no longer
stopped by `Facade.shutdown()`. See section 7.

## Consequences

Positive:

- A single-object lookup is O(1) instead of O(n). On a 300-task
  collection, `get_task` went from 0.22 s to 0.002 s and
  `update_task` from 0.54 s to 0.019 s.
- A task write costs one lookup of the task and one of its shadow
  instead of four full-collection scans.
- The recurrence summary list is linear instead of quadratic.
- The API process keeps its Radicale server and its focus scheduler
  across requests.
- An agent can apply a batch of task updates in one request.

Negative:

- The href naming is a Radicale `multifilesystem` convention, not a
  CalDAV guarantee. Every load validates the answer and the fallback
  keeps a differently-named storage working, at the old speed.
- The direct path bypasses the python-caldav object model for the
  read-modify-write of one object. The body written is the same
  document the object model would have written.
- The batch endpoint is not atomic. Items applied before a failure
  stay applied.

Neutral:

- The new endpoint is additive. The CLI falls back to the per-item
  loop when the endpoint answers 404 or 405, so the CLI can be
  upgraded before the backend is redeployed.
- The list endpoints keep one collection scan per query. A
  `sync-collection` index would fix them; that is a separate ADR.

Amendment to ADR-029:

- `Facade.shutdown()` no longer stops the focus scheduler (section 7).
  The scheduler's lifetime belongs to its owner: the API's facade
  cache eviction, the UI's logout and teardown, the `scheduler start`
  CLI, and the process-exit drain in `genesis.focus_scheduler.runtime`.
- A caller that used to rely on `Facade.shutdown()` to stop the
  scheduler must call `Facade.stop_focus_scheduler()` instead. The
  in-repo callers were updated; an out-of-tree caller that relied on
  the old behaviour has to change.

## References

- ADR-029: focus scheduler — the per-process runtime cache and the
  `Facade.shutdown()` contract this ADR amends (section 7).
- ADR-012: CalDAV collection layout.
- ADR-015: agent API server.
