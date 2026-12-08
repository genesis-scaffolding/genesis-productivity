# 040. The facade owns the side effects of a domain event

## Context

Two things happen when the user works in this system: an XP event
is recorded, and (from ADR-027) an ntfy notification is posted.
Neither is a fact about the data. Both are consequences of a domain
event: a session started, a session stopped, a task was completed.
They are fired by whoever happens to be holding the domain object at
the time, and today that is not one place.

The XP event is fired from seven places. Three are inside the core
facade (`complete_task`, `stop_session`, `lodge_completed_session`).
Four are not:

- `api/routers/productivity.py:811` (batch task patch),
- `api/routers/productivity.py:907` (single task patch),
- `ui/_table.py:633` (the Streamlit inline task edit),
- `ui/_render.py:1301` (the Streamlit retrospective session log).

Two of those four reach into the class to do it, calling
`facade._fire_xp_safely(...)`, a private method, from outside the
class. The rule "a completed task earns XP" is therefore written
twice, in two shapes, and the two shapes disagree about one thing:
the API uses the domain's `completed_at` as the event time and
`complete_task` uses `datetime.now(UTC)`.

The ntfy notification has the same shape and a shorter history. ADR-027
scoped it to the focus page and recorded the decision as "the consumer
(UI or FastAPI) decides when and what to notify", with the explicit
note "No FastAPI / CLI surface. ... this ADR stops at UI." That was a
correct reading of a world with one consumer. ADR-037 then made FastAPI
the single implementation of the domain rules and moved the product's
surface to the SPA, so the consumers of a session became the API route
and the CLI client, and neither carried the wiring across. The
notification on start lived in the Streamlit dialog, on a surface that
is now the legacy one and is not reachable through the proxy. The
live product has sent no session-start and no manual-stop
notification since the SPA landed. The countdown auto-stop and the
30-minute milestone kept working, because the focus scheduler lives in
the API process and survived the move.

The rule broke in the same way both times, and for the same reason. A
side effect that lives in a consumer can be forgotten by the next
consumer, and nothing fails when it is: the session still starts, the
task still completes, the XP ledger is simply short a row. The failure
is silent, which is the worst kind.

There is a place where this does not happen. `start_session`,
`stop_session`, `lodge_completed_session` and `complete_task` are
methods on the core facade, and they exist precisely because the XP
event rides along with them. A consumer that calls `facade.stop_session`
cannot forget the XP, because the XP is not its decision to make. The
one domain operation without such a method is a task patch, and that
is exactly the one whose side effect had to be written in the route.

The costs of putting the side effects in the facade are real and
should be stated. The facade is the domain layer, and a domain method
that posts HTTP is no longer a pure model of the domain. The failure
policy has to be decided rather than inherited: the module raises, and
the consumer catches, so a dead ntfy server cannot break a write. That
policy already exists in the codebase (`_fire_xp_safely`) and would be
reused, not invented.

## Decision

We will move the side effects of a domain event into the domain method
that owns the event. A consumer calls the facade method and does not
decide whether to notify or to reward.

The core facade gains one method and changes four.

- `Facade.update_task(uid, update)` is new. It performs the write and
  owns the rule "a task that transitions to COMPLETED earns XP". It
  lets the domain's `ValueError` through, because the API maps that
  error to a 409 and the mapping is the route's business.
- `Facade.complete_task(uid)` delegates to `update_task`. The XP event
  is fired in one place, with one timestamp, the domain's
  `completed_at`.
- `Facade.start_session(...)` sends the "session started"
  notification after the session is persisted and the aligned task is
  flipped to IN_PROGRESS.
- `Facade.stop_session(...)` sends the "session finished"
  notification when, and only when, the stop won the If-Match race.
  The loser of the race gets `None` back and sends nothing, so one
  session produces exactly one notification whichever side stopped it.
- `Facade.lodge_completed_session(...)` keeps firing the XP event and
  sends no notification. A retrospective log is a backfill of work
  that already happened, not an event the user is waiting on.
- `Facade.discard_session(...)` sends nothing. The session never
  happened.

Two things deliberately do not move.

The 30-minute milestone notification stays in the focus scheduler. It
is not the consequence of a domain call, it is the consequence of time
passing, and it has no domain method to live in.

The game API's manual XP endpoint keeps calling `record_xp_event`
directly. That endpoint exists to record an XP event; the domain
method it would call is the thing it is calling.

The failure policy is the one the codebase already uses for XP: the
side effect is best-effort, wrapped, and logged as a warning. A dead
ntfy server, a disabled game layer, or a malformed XP source never
breaks the write that preceded it. The notification is posted
synchronously, with the transport's existing two-second timeout, so
the write path does not grow a queue.

The legacy Streamlit surface moves onto the same facade methods and
its own copies of these rules are deleted. It is frozen, and this is
the mechanical change the move requires rather than an improvement to
it: a surface that reaches the domain layer by a different route is a
surface whose side effects diverge from everyone else's. The surface
is being retired, and it is currently unreachable through the proxy.

ADR-027 is superseded on one point: who decides. The transport, the
configuration, the message builders and the failure policy are
unchanged.

## Status

Proposed

## Consequences

Positive:

- One rule per domain event, written once. The session that starts
  notifies, whether it was started by the SPA, by the CLI, by the
  focus scheduler, or by a legacy page, because all of them call
  `facade.start_session`.
- A consumer cannot forget a side effect, because it is not the
  consumer's to forget. The silent-shortfall failure mode goes away
  for the events that are covered.
- The XP event stops being fired from outside the class. The private
  method called from a route is gone, and the two shapes of the
  "completed task" rule become one, with one timestamp.
- The task patch gains the treatment the session already had: a
  domain method that owns its own consequences.

Negative:

- The domain layer performs I/O it did not perform before. A method
  named `start_session` now posts an HTTP request as well as writing
  a calendar object. The write is the fact and the notification is a
  consequence of it, but the method now has two failure modes
  instead of one.
- The write path gains a latency it did not have: up to the
  transport's two-second timeout when ntfy is unreachable. A refused
  connection returns immediately, so the cost is only paid when the
  server is a blackhole.
- The legacy Streamlit surface changes, which the freeze in AGENTS.md
  discourages. The change is mechanical: the same behaviour, reached
  through the domain method instead of around it.
- The retrospective session log is inconsistent with the live session
  by design: it earns XP but sends no notification.

Neutral:

- ADR-027's transport, configuration and message builders are
  untouched. Only the decision about who calls them moves.
- The milestone notification is untouched.
- Nothing is persisted to make the notification reliable. A
  notification is still lost if ntfy is unreachable at the moment the
  event fires. Delivery guarantees would need a persisted outbox and a
  drain loop, and that is a separate decision.

## References

- ADR-026: the game module and the XP event.
- ADR-027: ntfy notifications for focus sessions. Superseded on the
  point of who decides when to notify.
- ADR-037: the Vite + React SPA and the client-server boundary. The
  move that left the notification behind.
- ADR-038: the API request conventions.
- AGENTS.md: module boundaries, the facade pattern, the frozen
  Streamlit surface.
