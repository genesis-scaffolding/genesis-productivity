# 055. The quick action list is a string field in the configuration document

## Context

The phone's quick add tray holds a fixed list of seven pills: add a
task, and the six quick starts of the focus page's menu (ADR-052).
The list is the app's decision, and every reader gets the same one.
The reader's own interests are not asked: someone who never starts a
session still carries the six session pills, and someone who wants a
journal entry from the tray cannot have one, because the tray has no
journal action at all.

The user asked for the list to be the account's own: a new setting,
a new tab in the settings page, and a tray that draws the account's
list instead of a fixed one. The brief also generalises the running
session's rule: while a session runs, the actions that start a
session go, and one stop pill comes, and the actions that do not
start a session stay. ADR-052 fixed that rule to "add a task" and
"stop", and the general rule covers a list nobody could have
predicted.

Forces at play:

- The settings of an account are the configuration document
  (ADR-037 section 3a): one flat list of field descriptors, served
  by `GET /api/v1/user-config` and patched by `PATCH
  /api/v1/user-config` under ADR-038's convention P. The settings
  page renders itself from that document, and a new field needs no
  new page code.
- The document has never held a list. Every field is one scalar: a
  string, an integer or a boolean, plus the two picker types, which
  are strings with a catalogue. The patch model is
  `{section: {key: value}}` with a scalar value, and the validator
  has one branch per type and returns a scalar.
- The quick start ids belong to the frontend's one list of quick
  starts (ADR-052). A second copy of that list in the backend is the
  drift ADR-052 exists to prevent.
- The tray may not look crowded. The brief asks for a hard cap at the
  number of options the menu uses today: seven.
- The stored value lands in the account's `configs.yaml` and stays
  there. A change of encoding later means reading the old shape.

Three representations were considered.

**One boolean field per action.** Nine actions, nine booleans. It
uses the existing type exactly and every toggle's state is readable
in the file. But the order is not expressed (the tray would rebuild
it from a canonical list), the cap cannot be checked by a field's
own validator (it is a constraint across nine fields, and ADR-038's
"merge section by section" semantics make a partial state legal),
and the backend would have to know the nine names.

**A new field type, "list".** The document would grow a type: a new
branch in the validator, a new value shape on the wire, and a branch
in the generic renderer, which today would draw a list as
`String(value)` in a text input. The value could be a real YAML
list, which is the nicest storage, but the generic renderer still
could not draw the cap, so the bespoke group is needed anyway, and
the mechanism grows a type for one field.

**One string field holding a comma separated list.** The list is
expressed as a list, order included, in the type the mechanism
already has. Nothing in the mechanism changes: no new type, no new
wire shape, no change to the generic renderer, no change to the
patch convention. The patch is still one key and one value, and an
explicit `null` still clears the field.

## Decision

We will make the tray's list a per-account setting, stored as one
string field, `quick_actions.items`, and we will generalise the
running session's rule.

### 1. The list is one string field

The field is `quick_actions.items`: a `string`, in a section of its
own, with no environment variable (this is a per-account choice,
not a deployment knob). Its value is the ids of the chosen actions,
separated by commas, in the order the tray shows them.

The document has never held a list, and this is the first one, so
the encoding is on the record: a list valued setting is one string
field, comma separated, until a second one needs more than a string
can carry.

The backend owns the shape of the value and the cap. It refuses a
value that is not a string, an empty item (`"a,,b"`, a trailing
comma), an item that is not a lower case name (`[a-z0-9_-]+`), and
a list of more than seven items. The backend does not know the
names: a name the frontend does not know is dropped by the
frontend, not refused by the API. The vocabulary is the frontend's,
because the actions are frontend behaviours.

### 2. The vocabulary lives in the frontend

The action ids are `add-task`, `new-journal`, `custom-session` and
the ids of the quick starts, and they live in one leaf module,
`webui/src/lib/quick-actions.ts`. The catalogue of the actions an
account can choose is built from `quickStarts(durations)`, so it
follows the shared list of quick starts and cannot drift from it.

The tray and the settings tab both read that module, so they cannot
disagree about what an action is or what the app's own list is.

### 3. The cap lives in three places, and each one has a job

Seven is the cap: the number of pills the tray shows today.

- The settings tab: the eighth switch is disabled, and the count
  line says why. The cap at selection time.
- The backend: a patch with more than seven items is a 422. The cap
  as an invariant of the stored value.
- The tray: the list it is given is truncated to the cap. The cap at
  render time, and the safety net for a hand edited `configs.yaml`
  and for a cap that changes later.

The frontend's cap is the length of the app's own list, so it
follows the list it caps. The backend holds the number.

### 4. Unset is the app's own list; an empty list is a choice

An account that has said nothing sees the tray it has always seen:
add a task, then the six quick starts, in today's order. The
document reports the field as unset, and the frontend reads an unset
field as the app's own list.

The key's presence tells "unset" from "chosen nothing": a stored
empty string is an empty selection, and the tray holds no pills. The
key's presence is what tells them apart, the way the other
resolvers check `if key in stored`.

### 5. The running session's rule is generalised

While a session is running, every action that starts a session is
hidden, and exactly one stop pill is added to the list. The actions
that do not start a session stay. The stop pill keeps its place: the
top of the column, which is where it is today (ADR-052).

This changes ADR-052's rule, which was fixed to "add a task" and
"stop". The new rule says what the old rule was a case of, and it
covers a list of actions nobody could enumerate when ADR-052 was
written.

### 6. Two actions reach other pages through the URL

Two of the actions are a page and a dialog on another page, so they
are links:

- the journal entry opens the journal page's create dialog, which
  becomes linkable state: `?new=misc` asks for a new free form
  entry. The free form type is the one that needs no period lookup
  and can never collide with an entry that already owns the period.
- the custom session opens the focus page's start dialog, which is
  already linkable (`/focus?start=1`, ADR-052 section 4).

The journal page's create dialog keeps its own local state for the
page's own menu. The two meet in one place: the dialog is open when
either the local state or the parameter says so, and closing clears
whichever opened it.

### 7. The settings tab owns the section

The settings page's tabs own the sections of the document
(ADR-047), and the new tab owns the new section. The tab is URL
state like the others, so `/settings?tab=quick-actions` is a link.

The group is not a generic group of fields: a list of choices with a
cap is not a row with a Save button. It is a group of its own kind,
the way the browser notification group is, and it draws the switches
itself.

## Status

Accepted (Gen approved the plan carrying this ADR, 2026-12-28). Task
t-nbyo4s; the plan is
`docs/plans/t-nbyo4s-configurable-quick-actions.md`.

## Consequences

Positive:

- The tray is the reader's. The actions that matter to them are one
  tap away, and the actions that do not are gone.
- The journal page and the custom session dialog are reachable from
  the phone's capture button, which they were not.
- The running session's rule is one rule, not a fixed pair of pills.
- The mechanism grows nothing: no new field type, no new wire shape,
  no change to the generic renderer, no change to the patch
  convention.
- The vocabulary has one home, and the two surfaces that read it
  cannot drift.

Negative:

- The stored value is opaque to a human reading `configs.yaml`:
  `items: add-task,work` is not a YAML list. The settings tab is the
  supported way to change it, and the field's help line says what
  the value is.
- The names of the actions live in the frontend, so a hand edited
  file can hold an id the app does not know. The frontend drops it
  silently, and the settings tab never writes one.
- The encoding is now on the record. A later change to a real YAML
  list means reading the old shape too.
- The cap is held in two places: the backend holds the number, and
  the frontend derives its cap from the length of the app's own list.
  A new quick start type would make the app's own list eight long,
  and the backend's number would have to follow.

Neutral:

- The document reports an unset list as an empty value, because the
  app's own list is the frontend's to know. The focus background has
  the same shape (ADR-045).
- Until the document lands, the tray shows the app's own list. The
  window is the first moments after a page load, and it needs a tap
  inside it. The same window and the same accepted behaviour as the
  focus durations.
- A reader who keeps only session actions gets a tray with one pill
  while a session runs. The rule, applied to a selection with no
  other action.
- The legacy Streamlit surface is untouched. It is frozen (AGENTS.md)
  and it has no quick add tray.
- The journal page's create dialog is half linkable: its open state
  is the local state and the `?new` parameter, and the parameter is
  removed when the dialog closes.

## References

- ADR-037: the Vite and React SPA. The buckets, the import direction
  and the leaf layer for pure helpers.
- ADR-038: the API request conventions. Convention P, the patch of
  the user's configuration.
- ADR-047: the settings page's tabs and groups. A tab owns a
  section, and a group is a card.
- ADR-052: the phone's quick add tray, and one list of quick starts.
  This ADR changes the tray's list and generalises its running
  session rule.
- `docs/webui-frontend-conventions.md`: linkable state in the query
  string, open and closed state in the owning component, the leaf
  layer for pure helpers.
- `webui/src/lib/quick-actions.ts`: the vocabulary, the app's own
  list, the parse and the cap.
- `webui/src/components/MobileQuickAdd.tsx`: the tray that draws the
  list.
