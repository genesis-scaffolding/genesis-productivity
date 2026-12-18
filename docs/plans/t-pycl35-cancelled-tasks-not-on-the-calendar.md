# Plan for t-pycl35: cancelled tasks are not on the calendar day page

## Context

Reported as "Bug: cancelled tasks appear in the tasks list of calendar
day page", expected: they should not be there.

A calendar day card has a "Today's tasks" box: the tasks that were
assigned to that day. A cancelled task is a final state: the work was
abandoned, so it is neither the plan of the day nor a record of it. It
does not belong in that box.

The cause is in the query, not in the API. `webui/src/routes/calendar.tsx`
asks for the week's assigned tasks without a `status` filter, and the
API's rule is "no status filter means every status"
(`src/genesis/api/routers/productivity.py`, `list_tasks`). The API
already knows how to answer the filtered query; the calendar view never
asks for it. The API's default is right and stays: the tasks page has
an "All" selection, and the agent extension's CLI needs every status.

The hole is per view. Every other view picks its own status window on
purpose (the tasks page and the project detail default to the open
statuses, the dashboard uses them too, the retrospective log dialog
deliberately wants every status, the journal picker and the onboarding
wizard are pickers over everything). So the fix belongs in the calendar
route alone.

## Decision

The calendar asks the API for the open work only:

```ts
const DAY_STATUSES = ["needs-action", "in-progress"];
```

Approved by Gen on 2026-12-18: the day box shows the open work only, so
completed tasks are excluded too. The visible effect: a completed task
disappears from the day box rather than showing as done, because the
box renders no status marker.

The filter travels in the request, not in the browser. ADR-038,
convention Q: the filters, the sort and the page are applied by the
API, never in the browser. Filtering on the client would also spend
the week's page budget (`TASK_LIMIT`, 200) on rows that can never be
shown.

## Steps

1. In `webui/src/routes/calendar.tsx`, add the constant next to
   `PLANNED_SORT`:

   ```ts
   /** The statuses a day may show: the open work only. */
   const DAY_STATUSES = ["needs-action", "in-progress"];
   ```

2. In the same file, add `status: DAY_STATUSES,` to the `useTaskList`
   call that fetches the week's planned tasks. The comment above the
   query gets one line saying why: a cancelled task is a final state
   and does not belong to a day.

3. In `webui/src/routes/calendar.test.tsx`, add the regression test
   next to "asks the API for the tasks planned in the week": the
   calendar's task request must carry the status filter, and neither
   `canceled` nor `completed` may be among the statuses. The assertion
   is on the request URL, the way the sibling tests do it, because the
   filter is the API's job now.

## Out of scope

The same day card's "Appointments" box has the same shape of hole for
*events*: `useEventList` sends no `status`, and the API's events have a
`canceled` status. The legacy Streamlit calendar only ever asked for
`EventStatus.CONFIRMED`. In practice a cancelled task with a scheduled
start keeps a `CONFIRMED` shadow event, so it stays in the appointments
box after this fix. That is a separate defect from the reported one
(tasks, not events) and has its own task.

## QA

- `make check`: the Python gate (pytest, ruff, pyright) and the SPA
  gate (typecheck, build, lint, vitest).
- The dev instance: `make dev-up`, then look at `/calendar` at 390 and
  1440 px. The committed fixture holds "A cancelled task" assigned
  four days before the day the instance is seeded, and "A finished
  task" (completed) five days before it. After the fix both are gone
  from their day cards, while the open tasks of the same week stay.
