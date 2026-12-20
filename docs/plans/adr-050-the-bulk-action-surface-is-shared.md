# Plan for adr-050

The bulk action surface is shared, and a bulk action is one request.

## Steps

1. Add the batch route for the projects.
   - `src/genesis/api/schemas.py`: add `ProjectBatchItemIn`,
     `ProjectBatchUpdateIn` and `ProjectBatchUpdateOut`; rename
     `TaskBatchErrorOut` to `BatchErrorOut` and keep the old name as
     an alias.
   - `src/genesis/api/routers/productivity.py`: extract
     `_project_update_kwargs` out of `update_project`; add
     `PATCH /projects/batch` **before** `PATCH /projects/{uid}`; the
     handler applies the items in order and reports the first refusal.
   - `tests/test_api_conventions.py`: add the new route to
     `PATCH_MODELS` and add the route-ordering test.
   - `tests/test_api.py`: the happy path, the refused item and the
     missing project.

2. Extract the shared bulk surface.
   - `webui/src/components/bulk/BulkBar.tsx`: the bar, the two
     layouts, the counts, the "Show" popover, the clear button, the
     session counter.
   - `webui/src/components/bulk/BulkSurface.tsx`: the sheet on the
     phone, the dialog on the desktop, the header, the body, the
     footer.
   - `webui/src/components/bulk/BulkActionList.tsx`: the menu of the
     actions.
   - `webui/src/components/bulk/bulk-summary.ts`: `summarizeBatch`,
     moved out of `components/tasks/task-bulk.ts`.
   - `webui/src/components/tasks/TaskBulkBar.tsx` and
     `TaskBulkSheet.tsx`: become the task-specific bars and surfaces
     on top of the shared ones. No behaviour change.

3. Build the project's bulk actions.
   - `webui/src/components/projects/project-bulk.ts`: the action ids,
     the payload builders, the choice.
   - `webui/src/components/projects/ProjectBulkSheet.tsx`: the action
     registry and the status step.
   - `webui/src/components/projects/ProjectBulkBar.tsx`: the bar, the
     status fast path, the apply.
   - `webui/src/components/projects/use-selected-projects.ts`: the
     selected projects that are not on the page.

4. Wire the projects page.
   - `webui/src/components/projects/ProjectTable.tsx`: `selectable`,
     the selection, the row's "Select" action, the room under the
     list, the bulk bar.
   - `webui/src/routes/projects.tsx`: pass `selectable`.
   - `webui/src/api/queries.ts`: `useProjectsByIds`.
   - `webui/src/api/mutations.ts`: `useBatchUpdateProjects`; it
     invalidates the projects, the activity logs and the task list
     (the cascade).
   - `webui/src/api/types.ts`: `ProjectBatchUpdateOut`.

5. Test.
   - `webui/src/components/projects/project-bulk.test.ts`: the payload
     builders.
   - `webui/src/components/projects/ProjectBulkBar.test.tsx`: the two
     layouts, the one request.
   - `webui/src/components/projects/ProjectBulkSheet.test.tsx`: the
     action list, the status step.
   - `webui/src/routes/projects.test.tsx`: the selection and the bar.

6. The browser.
   - `tools/screenshot-bulk.mjs`: the selection step must work on a
     card list, whose select checkbox is invisible and
     pointer-transparent.
   - `make webui-shot ROUTE=/projects WIDTHS=390,1440`,
     `make webui-shot-bulk ROUTE=/projects`, `make webui-probe`.
