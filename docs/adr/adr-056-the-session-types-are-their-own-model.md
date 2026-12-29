# 056. The session types are their own model, in their own section of the configuration document

## Context

The focus page's start menu holds seven entries: the six quick
starts of the app's one list (ADR-052), and the custom session,
which opens a dialog. Every reader gets the same menu. The reader
cannot add the session types they use: someone who reads books for
an hour every evening, or who speaks a language for twenty minutes
every morning, has no way to make "Reading books" or "Speaking"
one of the menu's own entries.

The reader asked for their own session types: a label, a mode, a
length or an open-ended session, a category and an icon, defined
once and then started like the built-ins. The definition surface is
the Focus tab of the settings page, and nowhere else: the start
dialog keeps its one job (starting a session), and the focus page
does not write the configuration document at all.

Forces at play:

- The settings of an account are the configuration document
  (ADR-037 section 3a): one flat list of field descriptors, served
  by `GET /api/v1/user-config` and patched by
  `PATCH /api/v1/user-config` under ADR-038's convention P. A new
  setting is a new field descriptor, and the patch model is
  `{section: {key: value}}` with `extra="forbid"` on the sections,
  so a new section is one line in the wire model and nothing in
  the router.
- ADR-055 settled the representation of a list-valued setting: one
  string field, because the document has never held a list and a
  new field type would grow the mechanism, the wire shape and the
  generic renderer for one field. The session types are a list of
  objects, not a list of scalars, so the encoding is a JSON array
  in one string field: `session_types.items`.
- The quick action menu (ADR-055) is a list of ids today. A session
  type is not an action: it is a definition of a session, with a
  label, a mode, a length, a category and an icon. The two must
  not share a section, and a menu item must never carry a session
  type's fields.
- The six built-in types stay in the source code: ADR-052 and
  ADR-055 put the built-in vocabulary in the frontend's one list,
  and a second copy in the backend is the drift those ADRs exist
  to prevent.
- The display is the app's `DataTable`, through the `ListTable`
  shell, the way every other list in the app is drawn: the phone
  gets cards and the room decides.
- The session type maps onto the request the API already takes
  (`FocusSessionStartIn`: label, mode, duration_minutes,
  category), so a type starts a session with the same
  `POST /productivity/time_log` call the built-ins send. No
  backend domain change.

## Decision

We will make the session types their own model: definitions in
their own section of the configuration document, listed in a table
in the Focus settings tab, and started from the focus page's start
menu.

### 1. A session type is a definition

A session type is what a session *is*: a label, a mode
(countdown or count-up), a length in minutes (null for a count-up),
a category (one of the ten of `TimeLogCategory`) and an icon (a
name in a small declared catalogue). It is NOT a quick action.

The model lives in one leaf module, `webui/src/lib/session-types.ts`.
The quick action menu references the types and never carries their
fields: the menu's module (`webui/src/lib/quick-actions.ts`)
imports the session types' catalogue, one way, and a menu item
names a type by id and nothing else.

### 2. The storage is a JSON-encoded string field

The types live in their own section, `session_types`, under one
key, `items`: a `string` field, with no environment variable,
clearable, with a help line. The value is a JSON array, one object
per type, with exactly the six keys: `id`, `label`, `mode`,
`duration_minutes`, `category`, `icon`.

The representation is confirmed at the second gate. The recorded
alternative is a real YAML list and a new "list" field type in the
mechanism (`_validate_value()` grows a branch, the frontend's
`ConfigFieldType` and `ConfigFieldKind` unions grow a member, and
the generic renderer grows a guard, because it would otherwise draw
a list as `String(value)` in a text input). The YAML list is the
nicer file; the string field is the one that keeps the mechanism as
it is, the way ADR-055 settled the quick action list.

The backend owns the shape of the value and the cap. It refuses an
item that is missing a required field, a non-boolean `open_ended`
shape (the mode is `countdown` or `countup`, and a count-up
carries no duration), a duration that is not a positive whole
number of minutes (1..240, the same range the focus durations
use), a category outside the ten, an id that does not match the
pattern, a duplicate id, and more than twenty types. The canonical
JSON is written back, so the file holds one shape for the same
list.

### 3. The id rule

The id of a type a reader defines is `custom-<slug of the label>`,
where the slug is the label lowercased, the non-alphanumerics
folded to `-`, trimmed, cut at 24 characters. A collision gets a
suffix: the same label twice gives `custom-reading-2`, and so on.

The id is assigned when the type is created and **never changes**:
a rename keeps the id, so the references to it keep working and
the stored list needs no rewriting. The backend checks the shape
(`^[a-z0-9_-]+$`, the pattern the menu's tokens use) and that the
ids are unique; it does not know the vocabulary.

The built-in types keep their ids (`work`, `short-break`,
`long-break`, `workout`, `play`, `sleep`): they are not in the
document, so the document never holds them.

### 4. The cap is twenty

`MAX_SESSION_TYPES = 20`, in the backend and in the frontend. The
backend refuses more; the Focus tab disables the add button at the
cap and its count line says "N of 20 types". The cap is the
number of definitions an account holds, not the number of pills
the tray shows: the quick action list keeps its own cap of seven
(ADR-055).

### 5. The definition surface is the Focus tab, and nowhere else

The Focus settings tab grows a "Session types" section, the first
group of the tab. It shows the six built-in types (read-only, in a
table of their own) and the account's own types (editable, in a
table of their own, with the row actions Edit and Delete). The
"Add type" button opens a dialog that reuses the start dialog's
fields, extracted into one shared component
(`webui/src/components/SessionFields.tsx`) so the two dialogs
cannot drift, adapted: no task alignment, an explicit category
(without "Auto (inferred)"), an icon picker, and a "Create type"
button that writes the configuration document.

The start dialog's "save as a session type" switch is out. The
focus page no longer writes the configuration document at all:
the dialog's one job is starting a session.

The display is the app's `DataTable`, through the `ListTable`
shell, with a session-type column set: the table/cards decision
stays the shell's, and the phone gets cards. The one adaptation
the shared table needs is an additive `pager={false}` prop on
`DataTable` (default `true`), because a settings section has one
page and "6 of 6 / Page 1 of 1" is noise.

### 6. The focus page's start menu lists the catalogue

The catalogue is the built-ins plus the account's own types, in
that order. The focus page's "Start session" menu lists the
catalogue, each entry with its icon. A type starts a session with
the same request the built-ins send (`POST
/productivity/time_log`, the label, the mode, the duration and
the category of the type).

The built-in types gain an icon *name* in the shared list, so the
surfaces draw by name and the duplication ADR-052 admits to
disappears: the icon is a decoration with a declared vocabulary,
and the vocabulary is one list.

### 7. The quick action menu references the types

The phone's tray lists the menu items, which are references: a
kind and the kind's parameter. A menu item that names a session
type names it by id, and the tray renders it by looking the type
up in the session types' catalogue. A reference to a type that is
gone is dropped (ADR-055's rule for an unknown id, now applied to
a reference). The grammar of the token and the migration of the
stored list are the plan's task C; this ADR records only the
separation: two sections, two modules, one-way import, and a menu
item that never carries a type's fields.

## Status

Accepted (Gen approved the plan carrying this ADR, round 3,
2026-12-29). Task t-13d448.

## Consequences

Positive:

- The reader defines the sessions they actually run, and the
  definition lives in the settings page, where the account's other
  settings live.
- The separation is structural: the definitions and the references
  are two sections of the document, two modules of the SPA, and a
  one-way import. The two models cannot drift back together without
  breaking the module boundary.
- The start dialog keeps its one job, and the focus page writes no
  configuration at all: the new write path the earlier plan carried
  is gone.
- The two dialogs share one component for the four fields they
  both have, so the mode, the duration rules and the category list
  cannot drift between them.
- A type starts a session through the API the app already has. No
  new endpoint, no new domain model, no change to the session
  request.
- The built-ins gain icon names, so the surfaces draw by name and
  the duplicated icon maps collapse into one declared catalogue.

Negative:

- The stored value is opaque to a human reading `configs.yaml`:
  the JSON array is not a YAML list. The Focus tab is the
  supported way to change it, and the field's help line says what
  the value is. (Confirmed and accepted at the second gate.)
- The phone cannot define a session type: the definition surface
  is the settings page only. The Focus tab is one tap away in the
  phone's navigation, and the remedy (a `settings:session-types`
  quick action kind) is offered for later, not built.
- The cap is held in two places: the backend holds the number, and
  the frontend holds the same number for its own controls.
- A hand-edited file can hold an icon the frontend does not know;
  the frontend falls back to a default icon, and the backend only
  checks the shape of the name.

Neutral:

- The configuration file is not part of the backup: the session
  types stay on the machine, like the quick action list does today.
- The legacy Streamlit surface is untouched. It is frozen
  (AGENTS.md) and it has no session types.
- The document reports an unset list as an empty value, the way
  the quick action list does (ADR-055).

## References

- ADR-037: the Vite and React SPA. The configuration document and
  its flat list of field descriptors.
- ADR-038: the API request conventions. Convention P, the patch of
  the user's configuration.
- ADR-045: the focus background, the unset-field chain this field
  follows.
- ADR-047: the settings page's tabs and groups. A tab owns a
  section, and a group is a card.
- ADR-052: the phone's quick add tray, and one list of quick
  starts. The built-in types are that list, and the icon names
  retire the per-surface icon maps ADR-052 left to them.
- ADR-055: the quick action list is a string field. The session
  types follow the same representation; the menu references the
  types and never carries their fields.
- `docs/webui-frontend-conventions.md`: the leaf layer for pure
  helpers, the open and closed state in the owning component.
- `webui/src/lib/session-types.ts`: the model, the parse, the id
  rule, the icon catalogue, the catalogue assembly.
- `src/genesis/settings/facade.py`: the section, the field, the
  resolver, the descriptor, the validator branch.
