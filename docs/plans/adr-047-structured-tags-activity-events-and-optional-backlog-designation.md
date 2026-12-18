# Plan for t-6ji11b: support task-as-backlog-item mode better

Branch: `se/t-6ji11b-backlog-mode` (worktree of genesis-productivity).
ADR: `docs/adr/adr-047-structured-tags-activity-events-and-optional-backlog-designation.md`.

## Goal

Make backlog/workflow usage first-class structured data without
tailoring the general model to it:

1. Tags on tasks and projects, settable and filterable via the API.
2. An append-only activity event log per task and project, with
   automatic lifecycle records and manual progress/note records via
   the API.
3. An optional backlog designation on a project (`type`, allowed
   `states`), queryable via the API, rendered as pills in the SPA.
4. A "backlog state" select in the SPA task detail that writes one of
   the task's tags, driven by the containing project's spec.

The data model stays general: every new field is optional, no field
or endpoint encodes workflow rules, and an ordinary task or project is
byte-for-byte what it is today.

## Approach summary

- Tags: `list[str]` on `Task` and `Project`, stored as one `X-TAGS`
  comma-separated property (push-then-verify filtering, same pattern
  as the completed-at window).
- Activity: new `activity` CalDAV collection, immutable VEVENTs
  (XP-events pattern, ADR-026). Auto-records created/status_changed
  inside `Facade` domain methods (ADR-040 policy); manual records via
  explicit POST endpoints.
- Backlog: one optional `backlog: BacklogSpec | None` object on
  `Project`. No cross-validation with task tags; the workflow
  semantics live only in the SPA presentation layer.
- No migration. Old data parses to the empty state; the legacy
  name-prefix pill stays as a display fallback.

## Steps

### Python backend

1. `src/genesis/entities/task.py`
   - Add `tags: list[str] = []` to `Task`, `TaskCreate`, `TaskUpdate`.
   - `TaskUpdate` gains `tags` (whole-list replace; empty list clears,
     so no clear flag needed; add `"tags"` nowhere special since a
     sentinel-less replace covers set and clear).

2. `src/genesis/entities/project.py`
   - Add `BacklogSpec(BaseModel)`: `type: str`, `states: list[str]`.
   - Add `backlog: BacklogSpec | None = None` to `Project`,
     `ProjectCreate`, `ProjectUpdate`; add `tags: list[str] = []` to
     `Project`, `ProjectCreate`, `ProjectUpdate`.

3. New `src/genesis/entities/activity.py`
   - `ActivityEventKind(StrEnum)`: `created`, `status_changed`,
     `progress`, `note`.
   - `ActivityEvent` + `ActivityEventCreate` pydantic models, mirroring
     `xp_event.py` (uid, kind, text, task_id|project_id, occurred_at,
     created; exactly one FK).

4. `src/genesis/entities/__init__.py` — export the new names.

5. `src/genesis/caldav/constants.py`
   - `ACTIVITY_COLLECTION = "activity"`, update the module docstring.

6. `src/genesis/caldav/ical.py`
   - `tags_to_ical` / `tags_from_ical` helpers (comma-join / split,
     trim, drop empties) — or inline in the two to/from pairs.
   - `task_to_ical` / `task_from_ical`: `x-tags`.
   - `project_to_ical` / `project_from_ical`: `x-tags`,
     `x-backlog-type`, `x-backlog-states`.
   - `activity_event_to_ical` / `activity_event_from_ical` (VEVENT,
     `x-kind`, `x-text`, `x-task-id`, `x-project-id`, DTSTART =
     occurred_at), mirroring the xp_event pair.

7. `src/genesis/caldav/tasks.py`
   - `populate_task`: set/delete `x-tags` (whole-list).
   - `create_task`: carry `data.tags`.
   - `list_tasks`: new `tag: str | None` parameter; push `contains`
     filter on `X-TAGS`, then exact-match re-check client-side.

8. `src/genesis/caldav/projects.py`
   - `_populate`: `x-tags`, `x-backlog-type`, `x-backlog-states`.
   - `create_project` / `update_project`: carry the new fields (null
     `backlog` clears, ADR-038 convention P).
   - `list_projects`: new `tag` and `is_backlog` parameters; `is_backlog`
     is a client-side predicate on the parsed entity (no server-side
     property filter needed — `X-BACKLOG-TYPE` presence is not a
     Radicale-matchable construct we rely on; the collection is small).

9. New `src/genesis/caldav/activity.py`
   - `create_activity_event`, `list_activity_events` (filters:
     `task_id`, `project_id`, `kind`; `since`/`until` on DTSTART),
     `get_activity_event`. No update, no delete. Sort newest first,
     mirroring `xp_events.py`.

10. `src/genesis/caldav/facade.py`
    - Add `ACTIVITY_COLLECTION`, import `activity`, delegate
      `create_activity_event` / `list_activity_events`.

11. `src/genesis/core/facade.py`
    - New `Facade.create_task(data)`: delegates to
      `caldav.create_task`, then records a `created` activity event
      (best-effort, `_record_activity_safely` helper next to
      `_fire_xp_safely`, same swallow-and-log policy).
    - `Facade.update_task`: record `status_changed` when the status
      actually transitions (compare stored vs updated), best-effort.
    - New `Facade.create_project(data)` and `Facade.update_project(uid,
      update)`: same treatment for projects (created / status_changed).
      The routes move onto these wrappers so every consumer gets the
      events (the ADR-040 lesson).
    - New `Facade.record_activity(task_id=None, project_id=None, text,
      kind="progress")`: the manual-append entry point. Validates
      exactly one FK and that the entity exists (ValueError otherwise).

12. `src/genesis/api/schemas.py`
    - `TaskCreateIn` / `TaskUpdateIn`: `tags: list[str] | None`
      (update: null not clearable — empty list clears; add to
      `clearable_fields`? No: replace semantics. Document in the
      docstring).
    - `ProjectCreateIn` / `ProjectUpdateIn`: `tags`, `backlog`
      (`BacklogIn`: type non-empty, states list; `backlog` nullable,
      added to `clearable_fields`).
    - `TaskOut` / `ProjectOut`: `tags`. `ProjectOut`: `backlog`
      (`BacklogOut`).
    - New `ActivityEventOut`, `ActivityEventCreateIn`
      (`text` required non-empty, `kind` limited to progress|note),
      `ActivityEventListOut` (collection envelope).
    - Update the PATCH-description constants used by the routes.

13. `src/genesis/api/routers/productivity.py`
    - `_task_to_wire` / `_project_to_wire`: carry `tags`, `backlog`.
    - `list_tasks`: `tag: list[str] | None = Query(alias="tag")`
      parameter, threaded to `caldav.list_tasks` (first tag pushed,
      rest verified client-side, or single-tag only in v1 — v1: single
      `tag` param, repeatable later).
    - `list_projects`: `tag`, `is_backlog` query params.
    - `create_task` route: call `facade.create_task(data)` instead of
      `facade.caldav.create_task` (both the plain and recurrence paths
      go through it for the created event; recurrence path records via
      the same facade call).
    - `update_project` route: call `facade.update_project`.
    - New routes:
      - `GET /tasks/{uid}/events`, `POST /tasks/{uid}/events`
      - `GET /projects/{uid}/events`, `POST /projects/{uid}/events`
      - Paged, envelope per ADR-038; POST validates the task/project
        exists (404 otherwise), 422 on empty text.

14. `tests/mock_caldav.py`
    - In-memory activity store; `create_project`/`update_project`/
      `create_task`/`update_task` unchanged signatures; add the
      `tag`/`is_backlog` list filters.

15. Tests (regression model — only contracts, kept small):
    - `tests/test_caldav_unit.py`: tags round-trip on task and
      project; backlog spec round-trip; activity create/list/filter.
    - `tests/test_api.py` (mock backend): `POST /tasks` records a
      created event; status transition records status_changed;
      `POST /tasks/{uid}/events` appends and `GET` returns it;
      `GET /tasks?tag=` filters; `GET /projects?is_backlog=true`
      filters; patch tags on task and project; null backlog clears.
    - `tests/test_api_conventions.py` needs no change (new routes are
      not collection endpoints), but run it to confirm.

### Web UI (SPA)

Follow `docs/webui-dev-workflow.md`: start the dev instance, screenshot
before and after, drive interactions, reset, shut down.

16. `webui/src/api/types.ts`
    - `TaskOut.tags`, `ProjectOut.tags`, `ProjectOut.backlog`
      (`{ type: string; states: string[] } | null`), `ActivityEvent`,
      create/list body types.

17. `webui/src/api/queries.ts`
    - `useTaskEvents(uid)`, `useProjectEvents(uid)` hooks; extend
      `queryKeys`.
    - `taskAfterPatch`: handle `tags` (replace).

18. `webui/src/api/mutations.ts`
    - `useAppendTaskEvent`, `useAppendProjectEvent` (invalidate the
      event query on success).

19. Project pills
    - `webui/src/lib/project.ts`: prefer `project.tags` for the pill;
      keep `splitProjectName` as fallback for un-migrated names.
    - `webui/src/components/projects/project-columns.tsx` and
      `ProjectDetailPanel.tsx`: render `backlog.type` + `tags` pills
      when present.

20. Task detail (`webui/src/components/tasks/TaskDetailPanel.tsx`,
    `webui/src/routes/task-detail.tsx`)
    - New "Backlog state" section, shown only when the task's project
      has a `backlog` spec: a select of `backlog.states` plus free
      entry; choosing a state patches the task's tags (add the state
      tag, remove a previously-set state tag if the select switched).
      Pure helper in `webui/src/lib/` (e.g. `backlogState.ts`) with a
      unit test.
    - New "Activity" section: the event timeline (kind badge, text,
      time) and a one-line append box (progress note).

21. Project detail: "Activity" section, same component pattern.

22. `docs/dev-fixture.json`
    - Give one fixture project a backlog spec and tags, one a plain
      tag set, and a few fixture tasks tags, so the dev instance
      exercises the new UI. Extend `scripts/dev_seed.py` only if the
      fixture format needs it.

## Files/areas touched

- `src/genesis/entities/` (task, project, new activity, __init__)
- `src/genesis/caldav/` (constants, ical, tasks, projects, new
  activity, facade)
- `src/genesis/core/facade.py`
- `src/genesis/api/` (schemas, routers/productivity)
- `tests/` (mock_caldav, test_caldav_unit, test_api)
- `webui/src/api/` (types, queries, mutations), `webui/src/lib/`
  (project, new backlogState), `webui/src/components/` (projects,
  tasks detail panel), `webui/src/routes/` (task-detail,
  project-detail)
- `docs/adr/adr-047-*.md` (new), `docs/dev-fixture.json`
- No change to: the legacy Streamlit surface (frozen), backup, auth,
  the recurrence layer.

## QA plan

Repo gates (AGENTS.md / Makefile):

1. `make lint` and `make format-check` (ruff).
2. `make typecheck` (pyright).
3. `make test` (unit tests, mock backend) — must pass; new tests run
   here, no Radicale needed.
4. `make test-integration` — run once before hand-off; it exercises
   real Radicale, which is where the `X-TAGS` filtering and the new
   `activity` collection MKCALENDAR behaviour get proven.
5. `make check` (Python gate + SPA gate: typecheck, build, lint,
   vitest).
6. Per `docs/webui-dev-workflow.md`: `make dev-up`, screenshot the
   task detail and project detail before and after, drive the
   backlog-state select and the event append in the browser,
   `make dev-reset`, `make dev-down`. Give the user the dev URL.

## Risks

- **Radicale property-filter behaviour on `X-TAGS` contains**: the
  push-then-verify design degrades gracefully (wrong push = extra
  client-side filtering, never wrong results), but the integration
  test must confirm the filter does not error on components lacking
  the property.
- **Event recording adds writes to the hot path**: every task create
  and status transition now does one extra PUT to a new collection.
  Best-effort policy (ADR-040 style) means a failing event never rolls
  back the write; the risk is a silently missing event, mitigated by
  the warning log.
- **Tag semantics are unenforced**: two writers can conflict; a state
  tag can exist without a backlog project. Accepted by design (the
  vocabulary belongs to the consumer); the UI narrows the options.
- **Legacy Streamlit records no events** (it calls caldav directly).
  Frozen surface; accepted, documented in the ADR.
- **Scope creep toward workflow orchestration**: resisted by keeping
  `BacklogSpec` a passive object with no transition rules and no
  server-side tag/state validation. Any future enforcement needs its
  own ADR.

## Constraint statement (explicit)

The data model stays general. Tags are free-form strings on both
entities with no vocabulary owned by the system. The activity log
records facts about any task or project, workflow or not. The backlog
designation is one optional field on a project that no other consumer
reads, and the only workflow-aware logic added anywhere is a select
box in the SPA that writes a tag. Nothing forces a project or task to
be a workflow item; with the new fields absent, the system behaves
exactly as before.