# Plan for adr-036

## Steps

1. **`src/genesis/caldav/ical.py`**
   - Add the calendar-document round trip the direct path needs:
     `parse_calendar`, `calendar_component`, and `calendar_to_ical`.

2. **`src/genesis/caldav/objects.py`** (new)
   - Add `object_href`, the `CalDAVObject` handle (component, `save()`,
     `delete()`), and the `ObjectResolver` that loads one object by
     href and falls back to the filtered query.
   - Remember the fallback per collection, and only when the filtered
     query actually finds the object.

3. **`src/genesis/caldav/facade.py`**
   - Add `load_object(collection, uid)`; every entity module goes
     through it.
   - Load the task once in `update_task` and `delete_task` and pass
     the object down to the task module.
   - Let `delete_task` cancel the series in the same call.

4. **`src/genesis/caldav/tasks.py`, `events.py`, `projects.py`,
   `time_log.py`, `xp_events.py`, `recurrence.py`**
   - Replace every `object_by_uid` lookup with the facade helper.
   - Accept an already-loaded object in `update_task` and
     `delete_task`.

5. **`src/genesis/caldav/recurrence.py`**
   - Add `RecurrenceStore.list_tasks_by_series` and implement it in the
     CalDAV store with one collection scan.
   - Build the series summaries from the grouped occurrences.

6. **`src/genesis/api/schemas.py`**
   - Add `TaskBatchItemIn`, `TaskBatchUpdateIn`, `TaskBatchErrorOut`,
     and `TaskBatchUpdateOut`.

7. **`src/genesis/api/routers/productivity.py`**
   - Add `PATCH /productivity/tasks/batch`.
   - Extract the task-update kwargs so the single and the batch path
     build the same update.
   - Stop pre-reading the task and the project in the update paths.
   - Drop the per-request `facade.shutdown()`; close the facade when
     it leaves the cache, and close the cache at process exit.

8. **`src/genesis/core/facade.py` and `src/genesis/cli/scheduler.py`**
   - `Facade.shutdown()` stops the DAV server but not the focus
     scheduler; add `Facade.stop_focus_scheduler()` for the callers
     that own the scheduler's lifetime.

9. **`tests/mock_caldav.py`**
   - Mirror the `cancel_series` argument of the task delete.

10. **Tests**
    - Unit coverage of the addressing helper: href construction, the
      404 fallback, the UID-mismatch fallback, and the remembered
      fallback.
    - Integration coverage of the round trip against a real Radicale,
      including the `If-Match` conflict.
    - API coverage of the batch endpoint: the happy path, the
      series-ownership refusal, a batch whose second item fails, and
      the unchanged single-item path.
    - Unit coverage of the series summaries: no query per series.

11. **Verify**
    - Run `make lint`.
    - Run `make format`.
    - Run `make typecheck`.
    - Run `make test`.
    - Run `make test-integration`.
    - Run `make test-all`.

## Implementation notes

- **The direct path returns a small handle, not a python-caldav
  object.** `CalDAVObject` holds the icalendar component and knows
  how to write it back (`PUT` with `If-Match`) or delete it. The
  fallback path wraps the python-caldav object and delegates `save()`
  and `delete()` to it, so both paths share one call site.
- **The fallback is remembered only when it is the server's fault.**
  A 404 is ambiguous: the object may not exist, or the server may not
  name its items by UID. The filtered query tells the two apart. If it
  finds the object, the collection is marked as not addressable by
  href; if it does not, the object simply does not exist and the fast
  path stays enabled.
- **The UID is validated on every direct load.** A 200 whose
  component carries a different UID is treated as a miss.
- **The write body is unchanged.** The direct path parses the stored
  document, mutates the component in place, and serializes the same
  document back. The `Content-Type` and the `If-Match` header match
  what python-caldav sends.
- **The delete path carries the series cancellation.** The API router
  used to read the task to learn its series before deleting it. The
  facade now takes a `cancel_series` flag, so the delete costs one
  lookup.
- **`Facade.shutdown()` no longer stops the focus scheduler.** The
  scheduler registry in `genesis.focus_scheduler.runtime` is
  per-user and per-process; the facade only holds a handle to it.
  `runtime.ensure_scheduler_running` already documented that "a
  Facade that returns from a request does not stop the scheduler".
- **The batch endpoint fires the XP event per completed item**, the
  same way the single-item path does, so a batch completion still
  records XP.
- **The batch is not atomic.** The first failing item stops the batch
  and is reported in `errors`; the items applied before it stay
  applied. That is the behaviour the CLI's per-item loop had.
