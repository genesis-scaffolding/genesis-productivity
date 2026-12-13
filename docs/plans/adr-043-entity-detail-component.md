# Plan for adr-043

The detail page of a task, a contact, a project and a journal entry is
hoisted into one shared component, the way the data table is:
`EntityDetail` owns the frame, and each entity specialises it in its
own bucket. The pages keep their URLs, their `returnTo` and their
linkable state.

The design is in ADR-043. This file is the step list and the record of
what landed.

## Steps

1. Write the ADR (`docs/adr/adr-043-entity-detail-component.md`) and get
   it approved.
2. Copy this plan to `docs/plans/adr-043-entity-detail-component.md`.
3. Create `webui/src/components/detail/` with `EntityDetail.tsx` (the
   shared frame), `DetailProperties.tsx` (the list of facts and the
   `DetailProperty` descriptor), `DetailSection.tsx` (a named section
   and the `DetailSection` descriptor) and `EntityDetailStates.tsx`
   (the pending state and the not-found state), plus
   `EntityDetail.test.tsx` (the contract of the frame).
4. Write the four panels: `components/tasks/TaskDetailPanel.tsx`,
   `components/contacts/ContactDetailPanel.tsx`,
   `components/projects/ProjectDetailPanel.tsx` and
   `components/journal/JournalDetailPanel.tsx`. Each one builds its
   entity's facts and its sections, and owns its entity's own
   behaviour: the edit link or form, the delete confirmation and the
   dialogs.
5. Point the four routes at their panels: `routes/task-detail.tsx`,
   `routes/contact-detail.tsx`, `routes/project-detail.tsx` and
   `routes/journal-entry.tsx` become thin. The routes keep their
   paths, their `returnTo` handling, the contact's and the journal
   entry's `?mode=edit` and the project's table URL state.
6. Update the four route tests and add the shared component's contract
   test. The assertions about the facts move with the facts; the
   contract assertions stay.
7. `make check`, the browser loop (the dev instance, the screenshots at
   390 and 1440 in both themes, the probes) and the driven
   interactions.
8. Commit the work on the branch, the files of this task only.

## The presentation (round 1, after the PR gate)

The architecture held and the presentation was reworked:

- the facts are a quiet list of label and value, with no box and no
  rule around them;
- the reading order is the title, the facts, the entity's own words
  and then the sections;
- the entity's own words are markdown, rendered by the shared
  `Markdown` component;
- a section is a card, so a table or a list with its heading reads as
  one unit;
- there is no identity line: the status, the priority and the due
  date are rows of the facts, not chips above them;
- the journal entry page is the fourth specialisation.
