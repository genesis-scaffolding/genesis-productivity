# Plan for adr-040: the facade owns the side effects of a domain event

## Context

The ntfy notification and the XP event are side effects of domain
events, and both are fired by whoever is holding the domain object at
the time. The XP event is fired from four places outside the core
facade, two of them by calling `facade._fire_xp_safely`, a private
method, from outside the class. The ntfy notification on session start
lives only in the legacy Streamlit dialog, so the live SPA and the CLI
never send it, and the manual stop never sends it anywhere.

ADR-040 moves both side effects into the domain method that owns the
event. The details and the reasoning are in the ADR. This plan is the
file-level todo list.

## Steps

1. In `src/genesis/core/facade.py`:
   - Add `from ..notify import messages` to the top-level imports.
     There is no cycle: `genesis.notify.messages` imports only
     `genesis.entities`, and `genesis.entities` imports nothing from
     `genesis.core`.
   - Add a private `_notify_safely(self, builder)` next to
     `_fire_xp_safely`: run the builder, call `self.notify.send(...)`,
     and on any exception log a warning and carry on. It never raises.
   - Add `update_task(self, uid, update)`: call
     `self.caldav.update_task(uid, update)` and return its result.
     When the update carries `status=COMPLETED` and the stored task
     comes back COMPLETED, fire the XP event with
     `occurred_at=updated.completed_at`. The domain's `ValueError`
     (a write the recurrence series owns) propagates: the API maps it
     to a 409 and that mapping is the route's business.
   - Rewrite `complete_task(self, uid)` to delegate to
     `update_task` with `TaskUpdate(status=TaskStatus.COMPLETED)`.
     The XP event is then fired in one place with one timestamp, the
     domain's `completed_at`, instead of `datetime.now(UTC)`.
   - In `start_session(...)`, after the entry is persisted and the
     aligned task is flipped to IN_PROGRESS, send the notification:
     `messages.session_started(entry, task_title=...)`. The task is
     already fetched there for the flip, so the title costs no extra
     CalDAV round trip. When the session has no task, the title is
     `None` and the builder falls back to the session label.
   - In `stop_session(...)`, inside the existing `if updated is not
     None:` block, send `messages.session_finished(updated,
     task_title=...)`. The title needs one CalDAV lookup of
     `updated.task_id`; add a small private helper for it. Only the
     If-Match winner reaches this line, so one session produces one
     notification.
   - In `lodge_completed_session(...)`, coerce the start with
     `to_utc(start)` instead of `start.replace(tzinfo=UTC)`. The
     current code treats a naive datetime as UTC; the entity
     convention is that a naive datetime is local wall time, and
     `genesis.tz.to_utc` is what the storage layer uses. The API
     sends an aware UTC timestamp so its behaviour does not change;
     the legacy dialog sends a naive local one and is 10.5 hours out
     under the current code.

2. In `src/genesis/api/routers/productivity.py`:
   - In the single task PATCH route, replace
     `facade.caldav.update_task(uid, TaskUpdate(**kwargs))` with
     `facade.update_task(uid, TaskUpdate(**kwargs))`. Delete the
     `completing` computation and the `_fire_xp_safely` block: the
     facade owns that rule now. The `try/except ValueError` that
     maps to 409 and the `None` check that maps to 404 stay exactly
     as they are.
   - In the batch task PATCH route, the same change per item. The
     per-item error handling, the break on the first failure and the
     errors list stay as they are.

3. In `src/genesis/focus_scheduler/scheduler.py`:
   - In `_maybe_auto_stop`, delete the
     `self._notify_safely(lambda: messages.session_finished(...))`
     call. The facade sends it now, through the same `stop_session`
     the scheduler calls. Keep `_notify_safely` and the milestone
     notification: a milestone is the consequence of time passing, not
     of a domain call, and it has no domain method to live in.

4. In `src/genesis/ui/_render.py`:
   - In `focus_create_dialog`, replace the
     `caldav.create_time_log_entry(build_focus_session_entry(...))`
     call with `facade.start_session(label=..., mode=..., duration_minutes=...,
     category=..., task_id=...)`. The facade flips the aligned task to
     IN_PROGRESS, so delete the local flip. Delete the local
     `try/except` notification block.
   - In the retrospective session log dialog, replace
     `facade.caldav.create_time_log_entry(build_retrospective_entry(...))`
     with `facade.lodge_completed_session(...)`, and delete the manual
     `_fire_xp_safely` block. The dialog's own
     `facade.complete_task(selected_task.uid)` call for the "also
     complete the task" checkbox stays as it is.
   - Delete `build_focus_session_entry` and `build_retrospective_entry`.
     Both become unused once the dialogs go through the facade.

5. In `src/genesis/ui/_table.py`:
   - Change `apply_inline_task_edit(caldav, task, update)` to
     `apply_inline_task_edit(facade, task, update)`: it calls
     `facade.update_task(task.uid, update)` and returns the error
     message when the domain refuses the write. The signature of the
     return value does not change.
   - In the inline edit handler, get the core facade with
     `get_facade()` (the file already does this for the XP block) and
     pass it in. Delete the manual `_fire_xp_safely` block.

6. In `tests/conftest.py`:
   - Add `update_task(self, uid, update)` to the mock facade: it
     delegates to `self.caldav.update_task` and applies the same
     "COMPLETED earns XP" rule as the real facade.
   - Add a `notify` property to the mock facade: a recorder with a
     `send(title, message, *, priority=3, tags=None)` method that
     appends to a list. The mock facade has no `notify` today, so
     without this the API tests would reach the network.

7. Tests:
   - New `tests/test_focus_notify_unit.py`, at the facade level:
     - `start_session` sends "Focus session started" with the task
       title when the session is aligned to a task, and the label
       when it is not.
     - `stop_session` sends "Focus session finished" when it wins the
       race.
     - A stop that returns `None` (the If-Match loser) sends
       nothing.
     - A notification that raises does not break the write: the
       session is still created and stopped.
     - `update_task` fires the XP event when the task transitions to
       COMPLETED, with the domain's `completed_at` as the event time,
       and does not fire it for any other update.
     - `lodge_completed_session` with a naive start stores the UTC
       instant of the local wall time.
   - In `tests/test_focus_scheduler_unit.py`, the assertion that the
     scheduler sends "Focus session finished" moves to the facade
     test. The scheduler test asserts that the scheduler itself does
     not send it, because `stop_session` owns it now.
   - In `tests/test_session_log_unit.py`, delete the file. Both of its
     subjects, `build_retrospective_entry` and
     `build_focus_session_entry`, are gone, and the behaviour they
     encoded now lives in the facade. The coverage moves to
     `tests/test_focus_notify_unit.py`: the retrospective entry is
     COMPLETED with due == completed_at, a naive start is coerced to
     UTC, every category round-trips, a countdown gets a due and a
     count-up does not.
   - In `tests/test_ui_recurrence_unit.py`, the two
     `apply_inline_task_edit` tests pass the core facade instead of
     `facade.caldav`. The local `_FakeFacade` in that file gains an
     `update_task` that delegates to `self.caldav.update_task`.
   - In `tests/test_ui_table_identity_unit.py`, the local `_FakeFacade`
     gains the same `update_task`. The table's inline edit goes
     through the facade now.
   - In `tests/test_api_focus_sessions.py`, assert that a start and a
     stop each produce one notification, through the API and the mock
     facade's recorder.

8. Run the gates: `make lint`, `make typecheck`, `make test`.

9. Deploy: push the branch to master, CI builds
   `ghcr.io/genesis-scaffolding/genesis-productivity:latest-amd64`,
   the worker pulls it and recreates the container.

## Out of scope

- Reliable delivery. A notification is still lost when ntfy is
  unreachable at the moment the event fires. A persisted outbox and a
  drain loop would fix that, and it is a separate decision.
- The retrospective session log stays silent. It earns XP and sends
  no notification. One line changes it if that is wanted.
- The 30-minute milestone stays in the focus scheduler.
- The game API's manual XP endpoint keeps calling `record_xp_event`
  directly.
- The Streamlit surface is still frozen. Nothing is added to it; the
  three changes above are the mechanical consequence of the facade
  move, and the surface is being retired.

## Files touched

- `src/genesis/core/facade.py`
- `src/genesis/api/routers/productivity.py`
- `src/genesis/focus_scheduler/scheduler.py`
- `src/genesis/ui/_render.py`
- `src/genesis/ui/_table.py`
- `tests/conftest.py`
- `tests/test_focus_notify_unit.py` (new)
- `tests/test_focus_scheduler_unit.py`
- `tests/test_session_log_unit.py` (deleted)
- `tests/test_ui_recurrence_unit.py`
- `tests/test_ui_table_identity_unit.py`
- `tests/test_api_focus_sessions.py`
- `docs/adr/adr-040-the-facade-owns-the-side-effects-of-a-domain-event.md`
- `docs/plans/adr-040-the-facade-owns-the-side-effects-of-a-domain-event.md`

## Verification

- `make lint`, `make typecheck`, `make format-check`: clean.
- `make test`: 1236 passed. `make test-integration`: 115 passed.
- The SPA gate: 375 passed, no SPA file changed.
- Live, against the running instance's Radicale and the real ntfy
  server: a session started and stopped through the facade sent
  "Focus session started" and "Focus session finished", both naming
  the aligned task. The test session, its task and its XP events
  were deleted afterwards.
