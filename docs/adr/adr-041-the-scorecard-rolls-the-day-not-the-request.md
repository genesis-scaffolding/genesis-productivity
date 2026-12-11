# 041. The scorecard rolls the day, not the request

## Context

ADR-040 recorded that a domain event has consequences besides the
write itself, and decided that the domain method that owns the event
owns them: a session that starts notifies, a task that completes earns
XP. Today there are two such consequences, and they live in the core
facade. The life-system scorecard introduces a third: the day-row
cache.

The scorecard shows one row per local day. The rows are expensive to
compute (a roll re-fetches the completed time log and the full task
list and splits every session across the days it spans) and they are
mostly static: a past day's sessions and task events do not change.
The naive implementation re-rolls the whole window on every request;
the cached one computes each day once and serves the file until the
day's facts change.

Caching is safe only if the cache knows when a fact changed. Two
kinds of change exist. A write the system makes itself: a session
started or stopped, a task created or completed, a retrospective
session logged. And a write the system does not make: an external
CalDAV client editing the same collections, a hand-edited file on
the server. The first kind is visible to the code that performs the
write. The second kind is not: no code path sees it, and nothing
fails when the cache misses it.

The day-row cache lives in the `stats` module, one JSON file per
local day, under the user's data directory (the same directory that
holds `profile/`). The facade is the only place that knows the cache
exists; the session and caldav layers know nothing about statistics.

## Decision

We will extend ADR-040's decision to a third consequence of a domain
event: the dirty mark on the day-row cache.

The unit of cache is the **local day**. A write that touches a past
day sets that day's row `dirty`; the next read recomputes just that
day from CalDAV and clears the flag. The current day is always
computed fresh and never served from cache: it is still accumulating
sessions, and recomputing it costs little. This is the "cache first,
recompute after a successful calculation" rule, with invalidation by
fact instead of a TTL. The rule is "a write marks the day it touches"
rather than "a write recomputes the day", because the write path must
stay cheap and a read is always coming.

A second, coarser tripwire catches the writes the hook cannot see.
Each rolled row stores a `collection_etag` snapshot: the `{DAV:}getetag`
of the time-log collection and of the task collection, taken at roll
time. On the next roll, a drifted etag marks the day dirty. An
out-of-band edit changes the collection's content, which changes the
etag, which dirties the days whose snapshot no longer matches. The
tripwire is coarse: it can over-invalidate (any edit to either
collection re-rolls every past day whose snapshot differs) and it can
under-invalidate against a server that does not answer `getetag`
(the snapshot degrades to an empty string, drift detection is off for
that roll, and the dirty flag is all that remains). It is a net under
the dirty mark, not a replacement for it.

The facade calls a `stats` entry point with raw UTC datetimes; the
local-day mapping, the file layout, and the serde are the `stats`
module's business. A consumer that calls `facade.stop_session` cannot
forget the dirty mark, because the mark is not its decision to make.
This is the shape of the XP and notification rules in ADR-040,
applied to a consequence that lives in a cache instead of a ledger or
a notification server.

The failure policy is the one ADR-040 already fixed for the other two
consequences: best-effort, wrapped, logged as a warning. A dead cache
directory, an unwritable file, or a caldav error during a re-roll
never breaks the write that preceded it. A missed dirty mark is a
stale day, not a data loss: the next etag check repairs it, and the
scorecard can show a day that is slightly behind the facts. XP and
the notification are events the user experiences; the dirty mark is
bookkeeping the user never sees. The mechanism is the same; the
promise is weaker, and that is why it may be weaker.

## Status

Proposed

## Consequences

Positive:

- A past day is computed once and served from a file until a fact
  changes. The scorecard's steady state costs no CalDAV fetch per
  request.
- A consumer cannot forget the dirty mark, because it is not the
  consumer's to write. The silent-staleness failure mode of ADR-040
  does not apply to the write path.
- Out-of-band edits are caught by the etag tripwire on the next
  read, with no server-side support and no additional write.
- The cache has no TTL, no background job, and no server. It is a
  directory of JSON files next to the profile, and deleting it is a
  safe reset: the next read re-rolls.

Negative:

- A write path that does not go through the facade (an external
  CalDAV client, a hand edit) is invisible to the dirty mark until
  the etag check runs. A scorecard read in that gap shows stale
  rows. The etag tripwire narrows the gap; it does not close it.
- The etag tripwire is coarse: any change to either collection
  re-rolls every past day whose snapshot differs. The cost is a
  fetch, not a correctness loss.
- A day row stores the open-task stock as of roll time. Rolling an
  old day recomputes that field against the current task list, the
  best available approximation; the field is a snapshot, not a sum
  over the day's events.
- The `stats` module gains I/O it did not have before. The rollup
  in `stats/facade.py` stays pure; the store is a separate module
  with its own failure mode.

Neutral:

- The session and caldav layers are untouched. They know nothing
  about statistics, and the store fetches their data through the
  two existing calls, `list_time_log()` and `list_tasks()`.
- The roll reproduces the attribution and duration rules of
  `compute_rollup` exactly: duration is `due - start`, session
  counts follow the start day, non-sleep minutes split across local
  days, and sleep lands whole on its end day.
- ADR-040's XP and notification rules are untouched. This ADR adds a
  third consequence to the same domain methods; it does not change
  the first two.

## References

- ADR-040: the facade owns the side effects of a domain event. This
  ADR extends its decision to the dirty mark on the day-row cache.
- ADR-014: the focus timer VTODO model. The `due - start` duration
  rule and the completed-only scope the roll inherits.
- ADR-012: the time-layer CalDAV model. The fixed collections the
  etag snapshot reads.
- `src/genesis/stats/facade.py`: the existing rollup whose rules the
  roll reproduces.
- `src/genesis/stats/store.py`: the day-row store this ADR describes.
