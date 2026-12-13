# Plan for adr-043

The detail page of a task, a contact and a project is hoisted into one
shared component, the way the data table is: `EntityDetail` owns the
frame, and each entity specialises it in its own bucket. The three
pages keep their URLs, their `returnTo` and their linkable state.

The design is in ADR-043. This file is the step list and the record of
what landed.

## Steps

1. Write the ADR (`docs/adr/adr-043-entity-detail-component.md`) and get
   it approved.
2. Copy this plan to `docs/plans/adr-043-entity-detail-component.md`.
3. Create `webui/src/components/detail/` with `EntityDetail.tsx` (the
   shared frame), `DetailProperties.tsx` (the panel of facts and the
   `DetailProperty` descriptor), `DetailSection.tsx` (a named section
   and the `DetailSection` descriptor) and `EntityDetailStates.tsx`
   (the pending state and the not-found state), plus
   `EntityDetail.test.tsx` (the contract of the frame).
4. Rewrite `webui/src/components/tasks/TaskDetailPanel.tsx` as the task
   specialisation: the status, the priority and the deadline in the
   identity line, the description as the summary, the facts in the
   properties panel, the recurrence and the journal entries as sections,
   and the edit link, the delete confirmation and the journal editor as
   the task's own behaviour.
5. Create `webui/src/components/contacts/ContactDetailPanel.tsx`: the
   organization and the job title as the summary, the nickname, the
   birthday and the history in the properties panel, the name parts,
   the ways to reach the contact and the note as sections, and the edit
   form and the delete confirmation as the contact's own behaviour.
6. Create `webui/src/components/projects/ProjectDetailPanel.tsx`: the
   chips as the identity line, the dates, the progress and the counts
   in the properties panel, and the task table as its section.
7. Point the three routes at their panels: `routes/task-detail.tsx`,
   `routes/contact-detail.tsx` and `routes/project-detail.tsx` become
   thin. The routes keep their paths, their `returnTo` handling, the
   contact's `?mode=edit` and the project's table URL state.
8. Update the three route tests and add the shared component's contract
   test. The assertions about the facts move with the facts; the
   contract assertions stay.
9. `make check`, the browser loop (the dev instance, the screenshots at
   390 and 1440 in both themes, the probes) and the driven
   interactions.
10. Commit the work on the branch, the files of this task only.
