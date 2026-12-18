# 047. Structured tags, an activity event log, and an optional backlog designation

## Context

Some projects in this system act as a backlog for an external workflow
(software development, content pipelines). Today two things are encoded
as free text:

- The project's role is a manually written name prefix, "[se-backlog]".
  The SPA parses it in `webui/src/lib/project.ts` (`splitProjectName`)
  and renders it as a pill. An agent looking for backlog projects must
  scan project titles for the prefix text. There is no API filter.
- A task's position inside its workflow is a manually written prefix
  in the task title or description, and progress is recorded by
  appending bullet points to the task description. The appending is
  unstructured, so every writer phrases it differently, and it adds
  friction to every write.

The desirable outcome (ticket t-6ji11b): metadata such as tags becomes
a data structure exposed via the API for both projects and tasks;
event logs become a data structure exposed via the API; a project can
carry structured backlog metadata (is it a backlog, of what kind, what
phases it allows); tasks carry free-form tags, and a "backlog state"
in the UI is one of those tags; lifecycle events are recorded
automatically and progress can be appended via the API.

The constraint is the hard part. The data model must stay general. The
productivity system should make workflow and backlog tracking easier
without turning every project and task into a workflow object. A
design that adds a `WorkflowItem` entity, a mandatory workflow state
machine, or a project "mode" flag that changes how every consumer reads
the entity would fail this constraint.

Forces at play:

- Storage is CalDAV (ADR-012): tasks and projects are VTODOs, events
  and time logs are VEVENTs in fixed top-level collections. Custom
  fields ride as `X-` properties (the recurrence series, ADR-033, set
  the precedent).
- The API is the single implementation of the domain rules (ADR-037)
  and the patch convention is fixed (ADR-038): absent field means not
  patched, explicit null clears a clearable field.
- Side effects of a domain event live in the domain method that owns
  the event (ADR-040). The XP event rides on `Facade.update_task`;
  automatic event recording must ride the same way, or it will be
  forgotten by the next consumer.
- Immutable append-only records already have a storage precedent: the
  XP events collection (ADR-026).
- The legacy Streamlit surface is frozen; nothing may be added to it.

## Decision

Three additive, general changes. None of them changes how an ordinary
task or project behaves; every new field is optional and every new
endpoint is opt-in by the caller.

### 1. Tags are a first-class field on both entities

`Task` and `Project` gain `tags: list[str]`, a free-form list of
short strings with no vocabulary owned by the system. Storage: one
`X-TAGS` property on the VTODO, comma-separated, parsed to and from
the list in `caldav/ical.py`. Filtering: the API accepts a repeatable
`tag` query parameter on `GET /productivity/tasks` and
`GET /productivity/projects`; the server pushes a `contains` filter on
`X-TAGS` and re-checks each candidate by exact tag match client-side,
the same push-then-verify pattern the completed-at window already uses
in `list_tasks`.

There is no tag registry, no reserved prefix, and no vocabulary. The
only rule a tag must satisfy is that it is a non-empty string without
a comma: the comma separates the tags in the `X-TAGS` encoding, so a
tag that carries one would be split into two on the way in and would
come back as two tags. The API refuses such a tag with a 422 and says
why. The same rule applies to the states of a backlog spec, which ride
in the same comma-separated encoding. A tag that happens to name a
workflow phase is still just a tag.

Tags are occurrence-owned, not series-owned (ADR-033). A recurrent
task created with tags puts them on the current occurrence, the one
the creation returns: the recurrence engine builds that occurrence
from the series template, and the template owns no tags, so the
creation carries the tags on the write that applies the status. The
later occurrences of a series carry the series' own tags and never a
copy of the first occurrence's; a later occurrence is tagged with the
ordinary task patch, like any other occurrence. The API never drops a
tag silently.

### 2. The activity event log is a new collection, general to every entity

A new top-level collection `activity` stores one immutable VEVENT per
recorded event, following the XP events pattern (ADR-026) exactly.
The entity, `ActivityEvent`, holds: `uid`, `kind` (one of `created`,
`status_changed`, `progress`, `note`), `text` (the human-readable
record), `task_id` (nullable FK), `project_id` (nullable FK),
`occurred_at`, `created`. Exactly one of `task_id` / `project_id` is
set. Events are append-only; there is no update and no delete through
the API.

Automatic recording is a side effect of the domain method that owns
the event, per ADR-040:

- `Facade.create_task` (new; the API route moves onto it) records
  `created`.
- `Facade.update_task` records `status_changed` when the status
  transitions, and records nothing for other field patches.
- `Facade` project writes (`create_project` / `update_project` gain
  facade-level wrappers, the same move the task write already made)
  record `created` and `status_changed` for projects.

The creation is not a transition. A task or a project created with
an explicit status was never in another state, so the log records
the creation and nothing else: the status is applied as part of the
creation, inside the domain method, and the create-then-update pair
never writes a `status_changed` event. The creation earns no XP
either: XP belongs to the transition of a task that exists, and the
completion of a task that was born completed is not a transition.
Both create paths behave the same: the plain one and the recurrence
one.

Manual recording is an explicit API operation, not a side effect:
`POST /api/v1/productivity/tasks/{uid}/events` and
`POST /api/v1/productivity/projects/{uid}/events`, body
`{ "text": "...", "kind": "progress" | "note" }`. This is the call an
agent makes instead of appending bullets to a description. The body
carries only the two kinds a caller writes; the lifecycle kinds are
the system's, and the schema says so. The text is trimmed, and a
text that is empty once trimmed is a 422. Reads are
`GET /api/v1/productivity/tasks/{uid}/events` and
`GET /api/v1/productivity/projects/{uid}/events`, paged and filtered
by `kind`, collection envelope per ADR-038. The two read endpoints
are collection endpoints like any other: they take `q`, `sort`,
`limit` and `offset`, and they state the convention.

The log is ordered by the moment the event happened. iCalendar
stores `DTSTART` at second precision, so the moment rides twice: the
`DTSTART` of the VEVENT (the second-precision twin, and the property
the range filters read) and an `X-OCCURRED-AT` property that carries
the full precision. The order is built on the full-precision one, so
two events recorded in the same second keep the order they were
recorded in.

The event log is not workflow-aware. It records what happened to a
task or a project; it has no notion of phases, transitions allowed,
or backlog membership.

### 3. The backlog designation is an optional structured object on a project

`Project` gains one optional field, `backlog: BacklogSpec | None`,
where `BacklogSpec` holds `type: str` (free-form, e.g. "se") and
`states: list[str]` (the allowed phases, free-form). The presence of
the object designates the project as a backlog of that kind; its
absence leaves the project an ordinary project. The `X-BACKLOG-TYPE`
and `X-BACKLOG-STATES` properties carry it; `states` is stored
comma-separated in one property, same encoding as tags.

The API exposes it on `ProjectCreateIn`, `ProjectUpdateIn` (null
clears it, ADR-038 convention) and `ProjectOut`. `GET
/productivity/projects` gains `is_backlog: bool | None` and the
shared `tag` filter. An agent looking for SE backlog projects queries
`/projects?is_backlog=true&tag=se`-style through structured fields,
not title text.

No validation connects a task's tags to a project's `backlog.states`.
The link exists only in the SPA: on a task whose project has a
backlog spec, the detail panel offers a "backlog state" select whose
options are the project's states; choosing one sets or removes the
matching tag on the task. The select also takes a state of the
reader's own: the vocabulary belongs to the project, but a free entry
is written the same way, as one free-form tag. Under the hood it is
one free-form tag, and any client may set any tag at any time. The
server stays general; the workflow semantics live in the presentation
layer, which is exactly where the constraint wants them.

The legacy name-prefix pill (`splitProjectName`) stays as a display
fallback for projects that carry no structured tags, so existing data
keeps rendering; the SPA prefers `project.tags` when present. No
migration script: every new field is optional and absent properties
parse to the empty state.

### 4. What the log does not cover

The log covers the writes the domain owns:

- a task or a project creation records `created`;
- a task or a project status change records `status_changed`;
- the cascade of a completed or canceled project onto its open tasks
  (ADR-022) records the `status_changed` of every task it moved;
- a focus session that flips its task to IN_PROGRESS records the
  `status_changed` of that task.

Two cases are accepted exceptions:

- The legacy Streamlit surface writes some of its changes through
  the caldav layer directly and records no events for them. The
  surface is frozen; those records are not in the log.
- A task that is deleted takes its log with it: the log of a task
  that no longer exists is not readable.

### Rejected alternatives

- A free-form `metadata: dict` on both entities. One generic bag would
  technically cover everything, but it has no schema, no query
  surface, and every consumer re-invents key conventions. The three
  named fields above are additive and typed; a future need gets a
  future field, the same way `recurrence` arrived.
- A `WorkflowItem` entity or a project "mode". Rejected by the
  constraint: it changes how every consumer reads the entity and makes
  the general case pay for the specialized one.
- Recording progress as description edits. Rejected: it is the status
  quo, the unstructured process the ticket exists to remove.
- Storing activity events as journal entries. Journal is markdown,
  per-day, and not queryable by entity; the event log needs
  per-entity, filtered, immutable reads.
- Creating a task and then writing its status as a second write.
  Rejected: it writes a transition that never happened, and it earns
  XP for a creation. The status is part of the creation.

## Status

Proposed

## Consequences

Positive:

- Agents query backlog projects and tagged tasks through the API
  instead of parsing title text, and append progress with one typed
  call instead of free-form description surgery.
- The UI can generate pills, the backlog-state select and the event
  timeline programmatically from structured data.
- The event log gives every task and project a reviewable history,
  including automatic lifecycle records, without any workflow model.
- Generalizability is preserved: ordinary projects and tasks carry no
  backlog fields, no state machine, and no required tags.

Negative:

- One more collection and one more entity type to maintain, and the
  `X-TAGS` comma encoding makes exact-match filtering a
  push-then-verify operation rather than a pure server-side match.
- Tag semantics are unenforced: two agents can write conflicting tags,
  and a backlog-state tag can be set on a task whose project is not a
  backlog. Accepted: the vocabulary belongs to the consumer, and the
  UI only offers the project's states.
- The legacy Streamlit surface calls the caldav layer directly for
  some of its writes and so records no events for them. It is frozen
  and retired; this is accepted, not fixed.
- A task created completed earns no XP, and a task that was already
  completed earns none again. The XP belongs to the transition, which
  is where the reward was always meant to sit.

Neutral:

- The activity collection is empty for existing users until new writes
  land; history before this change is not backfilled.