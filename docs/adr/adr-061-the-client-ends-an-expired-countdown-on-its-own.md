# 061. The client ends an expired countdown on its own

## Context

A countdown focus session ends in two places at once, and they do
not agree on the timing. The server's scheduler stops the session
when the countdown's `due` passes (`FocusScheduler._maybe_auto_stop`,
`src/genesis/focus_scheduler/scheduler.py:252`), fires the "session
finished" ntfy when it wins the If-Match race, and the web client
learns about it through the running-session poll
(`useRunningSession`, `webui/src/api/queries.ts:653`, every five
seconds). The client only ever discovers the end; it never causes
it.

The lag that follows is not a small one. The poll runs on
`refetchInterval`, and TanStack Query only runs an interval poll
while the window is focused (`refetchIntervalInBackground` defaults
to false, `node_modules/@tanstack/query-core/build/modern/queryObserver.js:293`).
So a session that ends while the tab is in the background is not
discovered until the user comes back to the tab: the clock sits at
`0:00`, the session is still listed as active, and the notification
arrives minutes or hours later. On a network blip the poll fails,
the client never learns the session ended, and the same `0:00`
stuck state follows. The end of a session is the one event the user
is waiting for, and it is the one event the client cannot see
without the network.

The client already owns the arithmetic that knows the session is
over: the countdown's `due` and the browser's clock
(`remainingSeconds`, `webui/src/lib/focus.ts:125`), ticked locally
by `useTicker` (`webui/src/hooks/use-ticker.ts:20`). The client
also already has the write that records the end
(`POST /productivity/time_log/{uid}/stop`,
`src/genesis/api/routers/productivity.py:2055`) and the pattern for
an optimistic write that the server later confirms (the task patch,
`webui/src/api/mutations.ts:329`, with the cache write in
`onMutate` and the revert in `onError`).

Forces in play:

- **The server owns the record.** ADR-037: the browser talks to the
  HTTP API and to nothing else. The session's end is a fact on the
  server; the client's clock is a reading of it.
- **The server owns the ntfy.** ADR-040: `Facade.stop_session`
  fires the notification when, and only when, the stop won the
  If-Match race, so one session produces exactly one notification
  whichever side stopped it (`src/genesis/core/facade.py:712`).
  The rule is what keeps the ntfy channel exactly-once across the
  scheduler, the CLI, two devices and the SPA.
- **The browser cannot post to ntfy.** The Content-Security-Policy
  is `connect-src 'self'` (`src/genesis/api/static.py:54`). The
  ntfy origin is a per-user setting (`ntfy.url` in the
  configuration document), so no static allowlist can cover it, and
  the server's own ntfy push to iOS is blocked by Apple anyway
  (ADR-054's context). A browser-posted ntfy would also race the
  scheduler: the client cannot know whether the scheduler already
  stopped the session, so the two would both notify.
- **The client owns the browser notification.** ADR-054: the
  in-page Notification API, displayed through the service worker
  registration. It is the only channel that reaches an iPhone.
- **A running session cannot be paused or edited.** There is no
  intermediate state a client could be wrong about: the session is
  running or it is over. The only thing the client can get wrong is
  the moment, and ADR-014's rule (`src/genesis/core/focus.py:17`)
  clamps the recorded end to the countdown's target, so the record
  does not move with the client's clock.
- **The offline queue already carries a stop.**
  `useStopFocusSession` queues the write when the network fails
  (ADR-060 D6) and stamps the real stop moment at queue time
  (`webui/src/api/mutations.ts:875`), so a replayed stop records
  the target, not the reconnect time.

## Decision

We will let the client end an expired countdown on its own, and we
will keep the server as the authority of the record.

1. **The client detects the expiry locally.** The running-session
   poll carries the session's `due`; the browser's clock says when
   it has passed. A countdown whose `due` has passed is over, and
   the client says so without asking the server.
2. **The client keeps a ledger of the sessions it ended.** The
   ledger is a small client-side record (uid, when, state), held in
   memory and mirrored in `localStorage`. The running list the UI
   shows is the server's list minus the ledger's pending entries:
   the session leaves the active list at once, and the pill, the
   card, the overlay and the tray all agree.
3. **The client fires the browser notification at once.** The
   end-of-session notification is triggered by the local expiry, not
   by the poll transition. It needs no network and no round trip.
4. **The client asks the server to record the stop at once**, with
   `completed_at` set to the session's own `due`. The domain rule
   then records the target as the end, whatever the client's clock
   says. The request is the ordinary stop request, so a network
   failure queues it (ADR-060 D6) and the replay records the same
   target.
5. **The server stays the authority.** The record, the statistics
   and the ntfy are the server's. The ntfy still fires from
   `Facade.stop_session`, exactly once, when the stop wins the
   If-Match race (ADR-040). The client's request only makes that
   happen at the due instead of at the scheduler's next tick.
6. **The browser does not post to ntfy.** The client's notification
   channel is the browser notification (ADR-054); the ntfy channel
   is the server's, and the client's stop request triggers it
   immediately. The reasons are in the Context: the CSP forbids the
   connection, the origin is per-user, the server's push to iOS is
   blocked regardless, and a browser-posted ntfy would double the
   notification against the scheduler's.
7. **The next poll reconciles.** A ledger entry whose session the
   server no longer lists is confirmed and dropped. A ledger entry
   whose session the server still lists means the stop has not
   landed (in flight, queued, or refused); the entry stays, the
   session stays out of the running list, and the detector does not
   fire again for it.
8. **The failures are the write's own.** A 409 "Session already
   completed" is the outcome, not an error: the server (or another
   device) stopped it and its ntfy fired. A 409 "Session was
   modified concurrently" is retried. Any other refusal marks the
   ledger entry failed: the session becomes visible again, so the
   user can stop it by hand, and the client does not claim an end
   the server refused.

## Status

Proposed

## Consequences

Positive:

- The end of a session is noticed at the due, not at the next poll.
  A backgrounded tab no longer holds the clock at `0:00` waiting
  for the user to come back, and a network blip no longer leaves
  the countdown stuck on an active session.
- The notification needs no network. The browser notification fires
  from the local clock, which is the channel that reaches an iPhone
  (ADR-054).
- The ntfy lands at the due too: the client's stop request reaches
  the server at once, so the scheduler's five-second tick is no
  longer in the path.
- The pattern is the one the task write already uses: act locally,
  send the write, let the server's answer replace the local state.
- The record does not move with the client's clock: `completed_at`
  is the session's own target, and ADR-014's rule clamps the end to
  it.

Negative:

- The client holds state the server does not: the ledger. It is a
  second source of truth about "is this session over", and it can
  disagree with the server for as long as the stop is in flight.
  The rule that keeps the disagreement short and harmless is the
  reconcile: the server's next poll wins.
- The client can end a session the server would not have ended yet
  (its clock is ahead). The record is still the target, so the
  difference is the moment of the stop, not the length of the
  session.
- The browser notification can fire twice for one session if the
  page is reloaded between the eager end and the server's answer.
  The ledger is in `localStorage` to make that window small, not
  closed.
- A suspended page (iOS backgrounding the app) runs no JavaScript,
  so no eager end and no browser notification. The server's
  scheduler still stops the session and fires the ntfy. ADR-054's
  known limit stands.

Neutral / follow-up:

- The browser notification and the ntfy still fire for the same
  event, one on the device and one on the server's channel. That is
  ADR-054's arrangement, unchanged.
- The milestone notification is untouched: it is the server's
  (ADR-028, ADR-029), and it has no local trigger.
- A future step may move the ntfy to a delivery channel that
  reaches a locked phone (Web Push, ADR-054's follow-up). That is a
  different decision from this one.

## References

- ADR-014: the focus session's end rule (`session_end`).
- ADR-027: the ntfy channel and its transport.
- ADR-029: the focus scheduler that stops the countdowns.
- ADR-037: the client-server boundary; the browser talks to the
  API and to nothing else.
- ADR-040: the facade owns the side effects of a domain event; the
  ntfy fires exactly once per session.
- ADR-054: the in-page notifications and the PWA; the browser
  notification is the client's channel.
- ADR-060: the offline capability; the outbox and the replay of a
  queued stop.
