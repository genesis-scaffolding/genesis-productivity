# 038. API request conventions: the collection query and the patch semantics

## Context

The HTTP API grew endpoint by endpoint, and each endpoint grew its
own way of expressing the same three things.

The collection endpoints disagree about everything except the response
envelope:

| Endpoint | Free text | Sort | Pagination default |
|---|---|---|---|
| `GET /productivity/tasks` | `search_query` | `sort_by` (list) + `order` (one direction for all) | no limit: every row |
| `GET /productivity/projects` | `search_query` | `sort_by` (list) + `order` | no limit: every row |
| `GET /productivity/journals` | `search_query` | `sort_by` (list) + `order` | `limit=50` |
| `GET /productivity/contacts` | `q` | `sort_by` (list) + `order` | `limit=50` |
| `GET /productivity/time_log` | none | `sort_by` (list) + `order` | `limit=100` |
| `GET /productivity/recurrences` | none | none | no envelope at all |

So the same client has to learn three spellings of "search", two
spellings of "sort", two spellings of "page size", and one endpoint
that does not report a total. A single-direction `order` cannot express
the task table's default sort either: `hard_deadline` ascending,
`priority` descending, `created` ascending.

The patch endpoints disagree about the one question that matters most
when a client edits a resource: what does an absent field mean, and
what does an explicit `null` mean? Today the answer differs per
endpoint, and one of them is a third answer.

`PATCH /productivity/tasks/{uid}` ignores an explicit `null` and clears
a field only when a separate `clear_*` boolean flag is sent
(`clear_assigned_date`, `clear_scheduled_start`, `clear_project_id`).
So "not patched" and "cleared" are two different spellings of the same
intent, and a client that sends `null` gets silence instead of the
clear it asked for.

The silence is load bearing today, and that is the finding that
shapes this ADR. The agent extension's CLI builds its update models
with **every** field passed as an explicit keyword argument, so every
unset field lands in the model's `fields_set`, and its client dumps
the body with `exclude_unset=True` only. The extension therefore
sends an explicit `null` for every field the user did not supply. The
server ignores those nulls, so nothing is lost. A convention in which
a null clears the field would, applied to that route, make
`genesis tasks update <uid> --title "new"` clear the task's
description, status, assigned date, deadline, scheduled start,
duration, priority and project.

That is a long-running error in the client, not a rule the server
should keep. The convention wins, and the client is fixed.

`PATCH /profile/{target}` is a surgical text replacement and has its
own body shape.

The Streamlit UI writes `configs.yaml` through the settings facade and
reads the ntfy values with their layer (ADR-035). The browser has no
way to do either, because there is no route for the user's
configuration at all.

Two forces shape this decision:

- The SPA needs one convention. It writes a filter bar, a sort
  control and a pager once and points them at every list. It patches
  the settings form with one JSON body. A per-endpoint spelling is a
  per-endpoint branch in the client.
- The agent extension already calls these paths with the current
  parameter names. A convention that breaks it is a coordinated
  release of two repositories.

The second force is why the conventions and the version prefix land
together. ADR-037 moves every route under `/api/v1`. That prefix
turns every mismatch between the client and the server into a 404, so
the incompatible half of this ADR (null clears a field) can be applied
everywhere without a window in which an old client silently clears a
user's data. The price is that the extension must be patched in the
same release; the benefit is that the patch is safe to schedule.

So the convention has to be one convention *and* it has to keep the
old names working. This ADR records the convention, the shared
mechanism that implements it, and the tests that enforce it, so that
the next endpoint cannot quietly invent a fourth spelling.

## Decision

We will record one convention for collection queries and one
convention for patch bodies, implement both in shared helpers, and
enforce both with contract tests.

### 1. Scope

Every path in this ADR is written with the version prefix ADR-037
introduced: the API's routes live under `/api/v1`. The paths below
are the paths under that prefix, and the contract document is at
`/api/v1/openapi.json`.

**Convention Q (the collection query convention)** applies to every
endpoint that returns a collection envelope:

- `GET /api/v1/productivity/tasks`
- `GET /api/v1/productivity/projects`
- `GET /api/v1/productivity/journals`
- `GET /api/v1/productivity/contacts`
- `GET /api/v1/productivity/recurrences`
- `GET /api/v1/productivity/time_log`
- `GET /api/v1/productivity/events` (added by the SPA port)

It does not apply to the endpoints that return a single object, to the
derived endpoints (`/api/v1/productivity/statistics`,
`/api/v1/productivity/journals/period`,
`/api/v1/productivity/projects/{uid}/summary`) or to the file
endpoints (`/api/v1/backup`).

**Convention P (the patch convention)** applies to every `PATCH`
endpoint, **with no exceptions in the rules**: there is no route that
ignores an explicit `null` and no route that treats an unknown key as
anything but a `422`. (The *mechanism* is the shared applier
everywhere except the user-config document patch, whose clearability
is the settings facade's registry to decide; section 5.)

- `PATCH /api/v1/productivity/tasks/{uid}`
- `PATCH /api/v1/productivity/tasks/batch`
- `PATCH /api/v1/productivity/projects/{uid}`
- `PATCH /api/v1/productivity/journals/{uid}`
- `PATCH /api/v1/productivity/recurrences/{series_uid}`
- `PATCH /api/v1/productivity/contacts/{uid}`
- `PATCH /api/v1/productivity/time_log/{uid}` (added by the SPA port)
- `PATCH /api/v1/game/stats/{stat_id}` (brought onto the convention in
  the SPA port)
- `PATCH /api/v1/profile/{target}` (out of scope: a text surgery, not
  a field patch)
- `PATCH /api/v1/user-config` (added by the SPA port)

`PUT /api/v1/profile/{target}` is a full overwrite and is not a
patch. It keeps its own semantics.

### 2. Convention Q: the collection query convention

**The envelope.** Every collection endpoint answers with

```json
{ "items": [...], "total": 42, "offset": 0, "limit": 25 }
```

`total` is the number of rows that match the filters, before the page
is cut. `offset` and `limit` are the page that was served. The
recurrence series list, which today answers with `items` and `total`
only, is brought into line.

**Pagination.** Two parameters, on every collection endpoint:

| Parameter | Type | Default | Meaning |
|---|---|---|---|
| `offset` | int >= 0 | `0` | the index of the first row of the page |
| `limit` | int, 1..500 | `50` | the page size |

There is no page-number parameter at the API level. A client that
wants a page number multiplies. `limit` above the maximum is a `422`.

**Sorting.** One parameter, repeatable:

```
?sort=hard_deadline:asc&sort=priority:desc&sort=created
```

Each entry is a field name, optionally followed by `:` and a
direction (`asc` or `desc`). A bare field name means ascending. The
entries are the sort levels, in order: the first is the primary sort,
the second breaks its ties, and so on. An unknown field name or an
unknown direction is a `422`.

**Filtering.** Flat parameters, named after the field they filter:

| Shape | Spelling | Example |
|---|---|---|
| equality | the field name | `?project_id=p-1` |
| equality, many values | the field name, repeated | `?status=needs-action&status=in-progress` |
| range | `<field>_start` and `<field>_end` | `?hard_deadline_start=2026-01-01T00:00:00Z` |
| free text | `q` | `?q=report` |

A repeated parameter means "any of these", which is the only reading
that composes with the equality form.

**Unknown parameters are ignored.** A parameter the endpoint does not
declare is not an error. The agent extension sends `include_completed`
and `query_logic` today, which the API does not implement, and a
client that sends them must not get a `422` for it.

**Legacy names.** The names the agent extension already uses keep
working for one release. They are documented as deprecated aliases in
the OpenAPI description of each endpoint, and they are translated into
the canonical form:

| Legacy | Canonical | Rule |
|---|---|---|
| `search_query` | `q` | `q` wins when both are sent |
| `sort_by` (list) + `order` (one direction) | `sort` (list of `field[:dir]`) | `sort` wins when it is sent; the legacy pair expands to one `field:order` entry per `sort_by` value |

The legacy `clear_*` flags on the update bodies are **retired** with
this ADR; see section 4.

### 3. Convention P: the patch convention

A patch body is a JSON object. Every key is optional. The rules are
per leaf field:

| In the body | Meaning |
|---|---|
| the key is absent | the field is **not patched**. It keeps its value. |
| the key is present, value `null` | the field is **cleared**. It is set to the domain's empty state (the value is removed; the field falls back to its default). |
| the key is present, any other value | the field is **set** to that value. |

Three more rules:

1. **Unknown keys are rejected.** The body model forbids extra
   fields, so an unknown key is a `422`. A typo in a field name is
   silent otherwise, and a silent typo in a setting is a support
   question.
2. **A field that cannot be empty rejects `null`.** Clearability is
   declared per field, not inferred from the type. A task's `title`
   cannot be empty, so `null` for it is a `422`, not a silent
   no-op.
3. **A nested object is merged, not replaced.** The keys inside it
   follow the three rules above. A section that is absent from the
   body is untouched.

The response of a patch is the whole resource after the patch, so a
client never has to re-fetch to learn the result.

### 4. The coordinated release: the prefix and the null-clears rule

The null-clears rule applies to **every** patch endpoint. There is no
exception list, and there is no per-route "a null is ignored" mode.

That could not be done on its own, because a client in production
sends an explicit `null` for every field it did not mean to change.
The agent extension's CLI builds its update models with every field
passed as an explicit keyword argument, so every unset field lands in
the model's `fields_set`, and its client dumps the body with
`exclude_unset=True` only. Applied to `PATCH
/api/v1/productivity/tasks/{uid}` on its own, the rule would make
`genesis tasks update <uid> --title "new"` clear the task's
description, status, assigned date, deadline, scheduled start,
duration, priority and project, silently.

**The version prefix makes the release safe.** ADR-037 moves every
route under `/api/v1`, and the agent extension builds its URLs as
`api_host + path` with no notion of a path prefix. So during the
release:

- an extension that has not been updated calls the old, unprefixed
  paths and gets a **404**. It never reaches a patch handler, so its
  nulls are never interpreted. The failure is loud and it destroys
  nothing;
- an extension that has been updated calls the prefixed paths and
  gets a 404 against a server that has not been deployed yet. Again
  loud, and again nothing is touched.

There is no state in which an old client's nulls reach a
null-clears handler. That is the property that lets the rule be
applied everywhere, and it is why the two changes are released
together.

**The ordering constraint.** The extension patch lands first and
carries two parts in one commit:

1. the client prefixes every path with `/api/v1`;
2. the single-item update paths stop sending nulls for fields the
   user did not supply.

Then the API is deployed. The window between the two is a
**broken-tool window**: the CLI answers 404 for every call. It is
not a data-loss window, and it is not silent.

**The extension patch, in detail.** The routes that receive nulls
today are the three single-item updates: the task update, the project
update and the contact update. The fix is to build the update models
with only the fields the user supplied, the way the extension's
recurrence CLI already does, so that `exclude_unset=True` means what
it says. `exclude_none=True` on the dump is **not** the fix: it makes
a deliberate `null` unsendable, and a deliberate `null` is how a
field is cleared under this ADR.

**The `clear_*` flags are retired with this release.** With
null-clears everywhere, `clear_assigned_date`, `clear_scheduled_start`,
`clear_project_id` (task, project and journal), `clear_task_id`
(journal), `clear_end_date` (series) and the nine contact
`clear_*` flags are redundant spellings of "clear this field". They
are removed from the request models in the same release that applies
the null-clears rule, because the extension is being patched anyway
and there is no compatibility window to protect: the extension 404s
on the old paths the moment the prefix lands, and the old paths stop
existing.

The deliberate clear is therefore spelled as an explicit `null` in
the extension's request body, and the server maps it onto the domain
layer's existing clear (the entity-level `TaskUpdate` and its
siblings already treat "set this field to None" as a clear; the
`clear_*` booleans there are internal and stay).

**What is not an exception.** Nothing. `PATCH
/api/v1/productivity/tasks/batch` carries one patch body per item,
and each item follows the same rule as the single-item route.

**The contract test.** The exception list is gone, so the test that
asserted it is replaced by the opposite assertion: for every patch
endpoint, an omitted field is unchanged, an explicit `null` clears
it, and an unknown field is a `422`. A route that reintroduces the
old "a null is ignored" behaviour fails the test.

### 5. Enforcement

**Shared helpers.** Two modules, both under `src/genesis/api/`:

- `query.py` holds the collection parameter model, the sort parser
  (`field[:dir]`), the legacy alias translation and the page slice.
  Every collection endpoint builds its parameters through it.
- `patch.py` holds `PatchBody` (the base model with
  `extra="forbid"`), `merge_patch(current, patch)`, the applier that
  implements the absent / null / set rules over nested mappings and
  reports the paths it cleared.

Every patch body model inherits `PatchBody`, and every patch route
applies its body through the same applier. There is no second
applier: the "a null is ignored" mode is gone.

**Contract tests.** `tests/test_api_conventions.py`:

1. Every collection endpoint in the scope list declares `limit`,
   `offset` and `sort`, returns the four-field envelope, and declares
   no legacy parameter other than the documented aliases. The test
   walks the OpenAPI document, so a new endpoint that forgets the
   convention is caught by its own addition.
2. The default page size is the same on every collection endpoint, and
   `limit` above the maximum is a `422`.
3. The sort parser accepts `field`, `field:asc` and `field:desc`, and
   rejects an unknown field or direction.
4. The legacy pair `sort_by` + `order` produces the same order as the
   equivalent `sort` entries, and `search_query` produces the same
   result as `q`.
5. Every resource patch body model is a subclass of `PatchBody` and
   forbids extra fields. The user-config document patch is the one
   body that is not a `PatchBody`: its fields are checked against the
   settings facade's registry, and the tests pin that it forbids
   extra sections and rejects an unknown one.
6. `merge_patch` implements the three cases, the nested merge and the
   unknown-key rejection.
7. A patch that omits a field leaves it unchanged, a patch that sends
   `null` clears it, and a patch that sends an unknown field is a
   `422`, exercised against **every resource** patch endpoint in the
   scope list. The user-config document patch is exercised in
   `tests/test_user_config_unit.py` (its rules are the same, its
   registry is the settings facade's) and the profile patch is a text
   surgery, out of scope.
8. **No route reintroduces the old behaviour.** The test walks the
   patch endpoints and asserts the null-clears semantics on each one;
   a route that ignores an explicit `null` fails the test.
9. **No `clear_*` flag is left on a request model.** The test asserts
   that no patch body model declares a field whose name starts with
   `clear_`, so the retired spelling cannot come back quietly.
10. **The prefix.** The test asserts that every path in the OpenAPI
    document except `/health` starts with `/api/v1/`, so no route is
    left unversioned by accident.

**OpenAPI descriptions.** Every collection endpoint's description
states the pagination and sorting rules. Every patch endpoint's
description states the absent / null / set rules in one sentence, and
the shared text lives in one constant so the two cannot drift.

### 6. The consequence the extension sees

Two, and they are released together with the version prefix
(section 4).

**The paths change.** Every route moves under `/api/v1`, so the
extension's client must prefix its paths. The extension's own tests
pin the paths it calls, so they are updated in the same patch.

**The default page size becomes 50** on every collection endpoint. A
client that omits `limit` used to get every row and now gets the
first 50. The extension's CLI always sends a `limit`, so it is
unaffected. The one call site that omits it is the `overview` helper
in the extension, which needs to paginate or pass a limit. That is a
follow-on change in the extension repository and it is recorded in
the SPA port plan.

### 7. The user's configuration

`GET /api/v1/user-config` and `PATCH /api/v1/user-config` are the
browser's way in to the user's configuration, and they follow this ADR: the `GET`
returns the configuration as a flat list of field descriptors (the
value, the stored value, the layer it came from and whether it is
clearable), and the `PATCH` takes a nested JSON body of plain values
and follows convention P, where `null` clears the setting.

The onboarding decision is one field of that configuration
(`onboarding.completed`). There is no onboarding endpoint.

## Status

Accepted

## Consequences

Positive:

- One spelling for a filter, a sort and a page, on every collection
  endpoint. The SPA's filter bar, sort control and pager are written
  once.
- A patch says what it means. "Not patched" and "cleared" are
  different, and a client never has to send a second flag to clear a
  field.
- A typo in a patch body is a `422` instead of a silent no-op.
- The conventions are enforced by tests that walk the OpenAPI
  document, so they hold for the endpoints that come after this ADR
  as well.

Negative:

- The default page size change truncates a client that omits `limit`.
  Two such call sites are known (the extension's overview journal and
  task fetches, whose query dicts carry no `limit` key) and need a
  follow-on in the extension repository.
- **The release is coordinated.** The agent extension must be patched
  in the same release as the API (section 4), because the extension's
  paths change with the version prefix and because its null-sending
  bodies must not reach a null-clears handler. The failure in the
  window between the two releases is a loud 404, not a silent data
  loss, but the CLI is unusable until the extension is upgraded.
- The `clear_*` flags are removed, so any client that still sends
  them gets a `422` (an unknown key). That is the intended loud
  failure, but it is a break for a client the project does not know
  about.
- Two sets of parameter names live side by side for one release. The
  OpenAPI description and the contract test keep them honest.

Neutral:

- The API's paths are versioned under `/api/v1` (ADR-037), and the
  agent extension's paths change with them.
- `PUT` stays a full overwrite and is not covered by the patch
  convention.
- `GET /health` stays at the root and unversioned: it is read by the
  deployment's container health check and by the ingress probe, and
  it is not part of the resource contract.

## References

- ADR-015: the agent-facing FastAPI server. The API is the contract
  this ADR standardises.
- ADR-035: the settings edit surface. The layer reporting in
  `GET /api/v1/user-config` follows it.
- ADR-021: the session cookie. The browser authenticates with it.
- ADR-037: the Vite and React SPA. The SPA is the first client of
  these conventions, and the version prefix that makes this ADR's
  coordinated release safe is decided there.
- The agent extension's client and command code, in
  `~/Documents/my-agent-skills/src/my_extensions/genesis/`: the
  evidence for which routes receive explicit nulls, and for the
  call sites that omit a page limit.
