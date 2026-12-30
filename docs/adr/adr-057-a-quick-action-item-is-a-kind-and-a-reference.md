# 057. A quick action item is a kind and a reference

## Context

The quick action menu of the phone's tray holds a stored list of
bare ids: `task, journal:misc, ...` is not what the file holds
today; the file holds `add-task,work,sleep`, the ids of ADR-055's
flat vocabulary. The list works, and it holds what the app decides
an action is.

Three things press on that shape:

- The menu is to hold references, not only fixed ids. A menu item
  may point at a session type, a built-in one or one of the
  account's own (ADR-056). A bare id says nothing about what it
  points at: `work` is an action id today and would be a session
  type's id tomorrow, and the two would share one namespace. The
  reader, or a hand-edited file, could not tell an action from a
  reference without a lookup order.
- The vocabulary is to grow: `project`, `contact`, and the four
  period journal kinds (`journal:daily`, `journal:weekly`,
  `journal:monthly`, `journal:yearly`), whose logic is ported from
  the journals page's "New entry" drop-down. Each variant of one
  kind is one parameter of one kind, not an invented id per
  variant.
- The stored list is the account's own and lives in its
  `configs.yaml`. A change of the stored shape means the accounts
  that already have one must keep working.

Forces at play:

- ADR-055 settled the representation of the list: one string
  field, `quick_actions.items`, comma separated, capped at seven,
  unset means the app's own list, and the vocabulary lives in the
  frontend. The backend checks only the shape of one item.
- ADR-056 settled the session types: they are their own model, in
  their own section, and the quick action menu references them and
  never carries their fields.
- The tray runs no second request stream (ADR-052): a pill that
  needs server state navigates and lets the page ask.

## Decision

We will make a quick action item a reference: a kind, and the
kind's parameter.

### 1. The token grammar

The stored form of one item is a token, `kind` or `kind:ref`:

```
task                     add a task
journal:misc             a new free form journal entry
journal:daily            the entry that owns today's daily period
journal:weekly           the entry that owns today's weekly period
journal:monthly          the entry that owns today's monthly period
journal:yearly           the entry that owns today's yearly period
project                  a new project
contact                  a new contact
session:work             start the work session type
session:custom-reading   start the account's own type
session-dialog           open the focus page's start dialog
```

The kind is in the token, so the question "is this id an action or
a type?" does not arise, and a session type's id may be anything
the id rule of ADR-056 allows. The grammar costs one character in
the backend's pattern and a read-side migration of the bare ids
(section 4).

### 2. The vocabulary of kinds

The kinds are `task`, `journal`, `project`, `contact`, `session`
and `session-dialog`. The journal kinds carry the journal type as
their reference; the session kinds carry the session type's id as
their reference; the other kinds carry none.

The "starts a session" property is a property of the kind, not of
a list of ids: a `session` item starts a session, and it is hidden
while a session runs. This fixes the round-1 finding that the
tray's static set of the built-in ids would not know a session
type of the account's own.

### 3. The menu names a session type by id, and looks it up

A menu item never carries a session type's fields (ADR-056). The
tray renders a `session:` item by looking the type up in the
session types' catalogue (`lib/session-types.ts`): the label, the
icon and the request body all come from the type. When the type is
gone, the reference is dropped: the catalogue is the one list, and
an id it does not hold names nothing (ADR-055's rule for an
unknown id, applied to a reference).

### 4. The migration of the bare ids is read-side

The accounts that already have a stored list hold bare ids. The
read side migrates a bare id to its token:

```
add-task       -> task
new-journal    -> journal:misc
custom-session -> session-dialog
work, short-break, long-break, workout, play, sleep -> session:<id>
anything else  -> dropped (an unknown id is dropped, ADR-055)
```

Nothing is written at migration time: the next Save writes the new
tokens. The backend never needs to know the vocabulary.

### 5. The backend widens one character

The token pattern widens from `^[a-z0-9_-]+$` to
`^[a-z0-9_:-]+$`, and the field's help line says what a token is.
This amends one rule of ADR-055 (the token pattern of section 1).
The rest of ADR-055 stands: the section, the field, the comma
separated list, the unset/empty rule, the vocabulary in the
frontend and the cap in the backend. ADR-055 is not superseded and
is not edited.

### 6. The new actions reach their pages through the URL

- `project` navigates to `/projects?new=1` and `contact` to
  `/contacts?new=1`: the create dialog's open state becomes
  linkable on its page, the ADR-055 precedent. The page keeps its
  own local state for its own menu, and the parameter opens the
  dialog when it is there; the parameter is removed when the
  dialog closes.
- The four period kinds navigate to `/journal?period=<type>`. The
  journals page's drop-down logic is ported into one pure
  resolver (`lib/journal.ts`), shared by the page's own menu and
  the new parameter, so the two cannot disagree: the entry that
  owns the period opens when there is one, and the create dialog
  opens for that type and date when there is not. The tray asks
  the API nothing (ADR-052's rule).

## Status

Accepted (Gen approved the plan carrying this ADR, 2026-12-29).
Task t-13d448; the plan is `docs/plans/t-13d448-session-types.md`.

## Consequences

Positive:

- The stored data says what an item is: `session:custom-reading`
  is a reference to a session type, and the type's fields are not
  in the file.
- No namespace collision: the kind is in the token, so an action
  and a session type may never be confused, and the frontend needs
  no lookup order.
- The vocabulary carries a parameter: one journal kind with five
  references, not five invented ids.
- The running session's rule is one rule: "starts a session" is a
  property of the kind, so an account's own session type is hidden
  while a session runs without anybody saying so.

Negative:

- The stored token gains a `:`, so the backend's pattern widens by
  one character, and the accounts that already have a stored list
  need the read-side migration. The migration is total over the
  old vocabulary and writes nothing.
- The token grammar is one more shape for a hand-edited file to
  get wrong. The parser is total over it: a malformed token is
  dropped, like an unknown id today.

Neutral:

- The flat id list of today keeps working on the read side through
  the migration, so an account that never opens the settings tab
  sees the same tray.
- The period kinds wait on the period's answer before the journal
  page acts, the way the page's own menu already does. The tray
  asks for nothing.

## References

- ADR-052: the phone's quick add tray. The tray runs no second
  request stream, and the period kinds follow that rule.
- ADR-055: the quick action list is a string field. This ADR
  amends its one rule, the token pattern, and leaves the rest
  standing.
- ADR-056: the session types are their own model. The menu
  references the types by id and never carries their fields.
- `docs/webui-frontend-conventions.md`: linkable state in the
  query string, the leaf layer for pure helpers.
- `webui/src/lib/quick-actions.ts`: the kinds, the model, the
  grammar, the migration, the catalogue.
- `webui/src/lib/journal.ts`: the period resolver, the ported
  journals-page logic.
