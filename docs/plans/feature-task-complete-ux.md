# Plan: one-tap task completion

## Summary

The selection checkbox of the task list becomes the complete control:
one tap sets the task's status to completed, optimistically, and the row
reads as done. Bulk selection moves to a "Select" item in the row menu.
The card view splits internally: a narrow checkbox column on the left,
the current card content on the right.

## Behaviour

1. **The checkbox is a status toggle, not a selection toggle.**
   - Checked state: the task's status is `completed`.
   - Tick a non-completed task: status becomes `completed`. The previous
     status is remembered, so an untick restores it (the task comes back
     the way it was).
   - Untick a completed task: status is restored to the remembered
     previous status. If there is no remembered state (the task arrived
     already completed), it restores to `needs-action`.
   - A task whose status is `canceled` shows the checkbox disabled.
     Canceled is a final state; a row cannot be completed into it and a
     canceled task has no meaningful "open again" status.
   - The header checkbox completes every non-completed row on the page
     in one batch request. If every row is already completed it is
     unchecked and inert.

2. **Optimistic update.** The tick writes to the react-query cache
   before the request answers: every task list query and the task
   detail are updated in place, and the row re-renders immediately.
   The PATCH is sent; the query is invalidated when it answers. A
   refused or failed request reverts the row to the status it had
   before the tick and raises a danger toast naming the task.

3. **Bulk selection moves to the row menu.** A "Select" item is added
   to the row's actions menu (below the dots), always present. It adds
   the row to the selection (or removes it if the row is already
   selected, labeled accordingly). The existing bulk bar, sheet and
   actions are unchanged. While a selection is in progress the
   checkbox stays active: completing a row from the selection surface
   is a meaningful action.

4. **The completed visual.** A task whose status is completed:
   - the title is struck through and faded,
   - the row's text is faded to the muted colour.
   Applied in both the table view and the card view, derived from the
   status the cache holds, so the change appears in the same frame as
   the tick. The status badge keeps its normal appearance.

5. **The card layout.** When the card's checkbox column is present, the
   card is internally a two-column row: a narrow left column holding
   the checkbox (44px touch target on touch devices, the base layer's
   rule applies since this is a card and not a table cell), and the
   current card content in the rest. The checkbox aligns with the top
   of the content (the title line). The existing "tap anywhere on the
   card to select" behaviour is unchanged; a tap on the checkbox
   completes instead of selecting.

6. **Scope.** The checkbox is a task concept, so it is wired only where
   the task list is selectable today: the tasks page, the dashboard
   sections and the project detail's task list. Other lists (projects,
   journal, contacts, series) keep the plain selection checkbox.

## Steps

1. `webui/src/api/queries.ts`: a helper `patchTaskStatusInCache(queryClient,
   uids, byUid, status)` that updates every `tasks.list` and `tasks.detail`
   cache entry in place, and `revertTaskStatusInCache` for the failure
   path. Pure over the query client, unit testable.
2. `webui/src/components/tasks/task-columns.tsx`: the task columns
   accept an `onPatchStatus` option. The title column carries a
   `complete` marker (checked value, disabled rule, the tick handler).
   Completed rows render the title struck through and faded in the
   table cell and in the card heading.
3. `webui/src/components/table/DataTable.tsx`:
   - `RowContext` gains `done: boolean` (a list marks its rows done;
     absent means nothing is done).
   - a column's `complete` marker renders the checkbox in the table
     layout (a checkbox cell before the first column, reusing the
     selection strip's mechanics: width, sticky, the header cell) and
     in the card layout (the narrow left column).
   - the row click handler skips a tap on the complete checkbox, as it
     already skips a tap on the selection checkbox.
4. `webui/src/components/tasks/TaskTable.tsx`:
   - the optimistic tick handler (update the cache, send the PATCH,
     revert and toast on failure), wired to the column's `complete`
     marker.
   - the remembered previous status, kept in a local map keyed by uid
     (in-memory; a refresh rebuilds it from the server state).
   - the "Select" row menu item.
   - the checkbox state is read from the status, so the header cell
     derives its checked state from the page's rows.
5. `webui/src/components/table/row-actions.tsx`: nothing changes to the
   menu itself; the "Select" item comes from the task's action list.
6. Tests:
   - unit: the cache patch and revert helpers (mock query client).
   - component: the task table's checkbox ticks optimistically and
     reverts on a refused patch; the header completes the page; the
     canceled row is inert; the "Select" item adds and removes the row
     from the selection.
   - component: the card shows the checkbox column and the completed
     card is struck and faded.
7. Verification:
   - screenshots at 390, 768, 1024, 1280, 1440 of the table and the
     cards, before and after, plus a completed row in each.
   - drive: tick a row in the table (status changes in the frame, the
     row fades), untick it (it comes back), tick a card on 390, complete
     a page from the header, open the row menu and use "Select", then
     the bulk bar as before.
   - `make check` and `make webui-probe` (the table's strip changed).

## Not in scope

- The dashboard's one-table redesign.
- An undo toast (the untick is the undo).
- Animations for the completion.
