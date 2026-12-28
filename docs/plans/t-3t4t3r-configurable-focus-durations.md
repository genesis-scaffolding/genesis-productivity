# Plan: t-3t4t3r - configurable default focus durations (pomodoro, short break, long break)

Status: implemented on the branch `se/t-3t4t3r-configurable-focus-durations`,
with the two human decisions folded in: the environment overrides are
kept (risk 1 below), and the optional extra of section 4 is done (the
custom session dialog opens on the configured pomodoro length). The
browser QA pass of the plan has not been run; the unit tests are the
gate. The text below is the plan as it was written at planning time,
before the work: it describes the state of the repository then, and its
"What I did not do" section is a record of that moment, not of the state
now.

Branch: `se/t-3t4t3r-configurable-focus-durations` (worktree at
`/home/gentran/Documents/worktrees/t-3t4t3r-configurable-focus-durations/genesis-productivity`).
Sync done: `git fetch origin && git merge origin/master` said "Already up to date".
No conflict.

## Goal

The length of the three focus session types becomes a per-account
setting:

| Session type | Default |
|---|---|
| pomodoro (the work session) | 25 minutes |
| short break | 5 minutes |
| long break | 15 minutes |

The setting lives at the backend, in the account's own
`configs.yaml`, and it is served by the existing user configuration
document (`GET /api/v1/user-config`). The web frontend is the only
consumer. The backend does not start sessions on its own, so nothing
in the backend changes behaviour: it stores the values and serves
them.

On the frontend the three values surface in the Focus tab of the
settings page, as the top-most group, above the background and the
music groups. The quick starts (the focus page's "Start session"
menu and the phone's quick add tray) read the values instead of the
constants they use today.

## What I found

### The backend config mechanism, the pattern to follow

Per-account user configuration is one mechanism, and it is already
built. The pieces:

| Piece | Where |
|---|---|
| The field registry (every field of the document, its type, its label, its help) | `src/genesis/settings/facade.py`, `_FIELD_SPECS` (line 239) |
| The layer resolution (environment -> YAML -> built-in default) | `src/genesis/settings/facade.py`, the `_focus_*` and `_recurrence_count` resolvers (lines 843-955) |
| The document (one flat list of descriptors) | `src/genesis/settings/facade.py`, `SettingsFacade.user_config()` (line 593) |
| The patch (ADR-038 convention P) | `src/genesis/settings/facade.py`, `SettingsFacade.patch_config()` (line 964) |
| The value validation | `src/genesis/settings/facade.py`, `SettingsFacade._validate_value()` (line 1022) |
| The storage | `configs.yaml`, the `focus` section, read and written by `read_config_yaml` / `write_config_yaml` in `src/genesis/configs.py` |
| The API | `src/genesis/api/routers/user_config.py` (`GET` and `PATCH /api/v1/user-config`), the wire shapes in `src/genesis/api/schemas.py` (`ConfigFieldOut`, `UserConfigOut`, `UserConfigPatch`) |

The `focus` section already carries `focus.background_url`,
`focus.music_track`, `focus.music_autoplay` and one background and
one music field per session category. The three new fields are three
more entries in the same section, and they are read by nobody in
Python: the SPA reads them out of the document, the way it reads the
background and the music.

**The API needs no change at all.** `ConfigFieldOut.value` is
`Any | None`, and `UserConfigPatch.focus` is `dict[str, Any]`, so an
integer field rides the existing wire. The router is generic: it maps
the facade's descriptors onto the wire shape and does not know what a
field is. The field registry in the facade is the only place a field
has to be declared.

### How the webui reads configs today

- `useUserConfig()` in `webui/src/api/queries.ts` (line 78) fetches
  `GET /api/v1/user-config` into one react-query key
  (`queryKeys.config.all`).
- The settings page renders the document generically: the groups in
  `webui/src/routes/settings.tsx` (the `GROUPS` registry, line 100)
  cut the `focus` section into four cards, and `ConfigField`
  (`webui/src/components/ConfigField.tsx`) renders one descriptor.
  The `integer` type is already handled: a number input, `Number()`
  parsing, and the API's 422 message shown under the field.
- The focus page (`webui/src/routes/focus.tsx`) already reads the
  document for the overlay's background and music, through the pure
  helpers `focusBackgroundUrl`, `focusMusicTrack` and
  `focusMusicAutoplay` in `webui/src/lib/focus.ts`. The chain is
  resolved by the API, and the SPA walks it again as the safety net
  (ADR-045, ADR-049).
- The Focus tab of the settings page is the one the brief means:
  `webui/src/lib/settings.ts` maps the `focus` section to the "Focus"
  tab, and the tab holds the four groups "Default background",
  "Category backgrounds", "Music" and "Music by category". The new
  group goes first, above them.

### Where the quick-creation constant lives

`webui/src/lib/focus-quick-starts.ts`:

- `POMODORO_DURATION = 25` (line 31), `SHORT_BREAK_MINUTES = 5`
  (line 19), `LONG_BREAK_MINUTES = 15` (line 22).
- `QUICK_STARTS` (line 63) is the one list of quick starts, built
  from those three constants. Its own docstring says why it lives in
  the leaf layer: two surfaces read it, the focus page's "Start
  session" menu (`webui/src/routes/focus.tsx`, line 217) and the
  phone's quick add tray (`webui/src/components/MobileQuickAdd.tsx`,
  line 240). One list, so the two surfaces cannot drift (ADR-052).
- `quickStartBody(start)` (line 135) builds the request body.

So the constants are in one module, and the two surfaces that use
them are known. That is where the configuration values wire in.

There is a second `DEFAULT_DURATION = 25` in
`webui/src/components/FocusStartDialog.tsx` (line 47): the custom
session dialog's own default length, not a quick start. And a third
in `webui/src/components/LogSessionDialog.tsx` (line 35): the
retrospective "log a session that already happened" dialog. See
"Optional" below.

### Does the backend ever start a session with a default duration? Verified: no.

- `Facade.start_session()` (`src/genesis/core/facade.py`, line 743)
  raises `ValueError("duration_minutes is required for countdown
  mode")` when the duration is missing. There is no default.
- The API's `duration_minutes` is `Field(None, ge=1)` for a
  countdown and required for one (`src/genesis/api/schemas.py`,
  line 967). There is no default.
- The focus scheduler (`src/genesis/focus_scheduler/scheduler.py`)
  only stops sessions whose `due` has passed and fires the 30-minute
  milestone notifications. It never starts one.
- The only "25" in the backend is the legacy Streamlit surface's own
  number input (`src/genesis/ui/_render.py`, lines 1221 and 1563).
  That surface is frozen and deprecated (AGENTS.md: "nothing is to be
  added to it"), so it keeps its own 25 and is out of scope. The
  consequence is named under Risks.

The user's belief is confirmed: the backend never starts a session on
its own, so there is no backend behaviour to change.

### The gates are green on master today (the baseline for the QA plan)

Measured in this worktree on `se/t-3t4t3r-configurable-focus-durations`
at `f518563` (origin/master):

    uv run pytest -q -m "not integration"   1431 passed, 120 deselected
    uv run pyright src/ tests/              0 errors
    uv run ruff check src/ tests/           All checks passed
    uv run ruff format --check src/ tests/  208 files already formatted
    npm run typecheck                       clean
    npm run lint                            clean
    npm run test                            86 files, 882 tests passed
    npm run build                           built (683ms)

`make check` is green. The change must leave it green.

## The approach

### 1. Backend: three integer fields in the `focus` section

`src/genesis/settings/facade.py` only. No new module, no new router,
no schema change.

New constants, beside the other focus key constants (lines 60-80):

    FOCUS_POMODORO_MINUTES_KEY = "pomodoro_minutes"
    FOCUS_SHORT_BREAK_MINUTES_KEY = "short_break_minutes"
    FOCUS_LONG_BREAK_MINUTES_KEY = "long_break_minutes"

    DEFAULT_POMODORO_MINUTES = 25
    DEFAULT_SHORT_BREAK_MINUTES = 5
    DEFAULT_LONG_BREAK_MINUTES = 15

    MIN_FOCUS_DURATION_MINUTES = 1
    MAX_FOCUS_DURATION_MINUTES = 240

    FOCUS_POMODORO_MINUTES_ENV_VAR = "GENESIS__FOCUS__POMODORO_MINUTES"
    FOCUS_SHORT_BREAK_MINUTES_ENV_VAR = "GENESIS__FOCUS__SHORT_BREAK_MINUTES"
    FOCUS_LONG_BREAK_MINUTES_ENV_VAR = "GENESIS__FOCUS__LONG_BREAK_MINUTES"

Three entries in `_FIELD_SPECS`, in the focus block, before
`focus.background_url` so the document's order matches the tab's
order. The shape is the shape of `focus.music_autoplay`:

    "focus.pomodoro_minutes": {
        "section": "focus",
        "key": FOCUS_POMODORO_MINUTES_KEY,
        "label": "Pomodoro",
        "type": "integer",
        "env_var": FOCUS_POMODORO_MINUTES_ENV_VAR,
        "clearable": True,
        "help": "The length of the work session the quick start begins. The default is 25 minutes.",
    },

and the same for `focus.short_break_minutes` ("Short break", 5
minutes) and `focus.long_break_minutes` ("Long break", 15 minutes).

One resolver for the three, modelled on `_recurrence_count` (line
947): environment -> YAML -> built-in default. A value that is not an
integer in 1..240 counts as unset, so the chain walks on, the same
rule the string fields of the section follow (an empty value in a
layer is unset).

Three descriptors in `user_config()` (line 593), beside the other
focus descriptors: the effective value, the stored value, the layer,
the env var, `clearable=True`, the help line.

One range check in `_validate_value()` (line 1046), in the `integer`
branch, beside the recurrence count's own check: a value outside
1..240 is a `ConfigFieldError`, so the API answers 422 and nothing is
written.

The environment override is a decision point (see Risks): the two
other "default" fields of the `focus` section have one
(`GENESIS__FOCUS__BACKGROUND_URL`, `GENESIS__FOCUS__MUSIC_TRACK`),
the per-category ones do not, and neither does
`focus.music_autoplay`. The plan recommends giving the three durations
one each, for uniformity with the section they sit in. Dropping them
is a one-line change per field and costs nothing else.

### 2. Frontend: the durations are read from the document

`webui/src/lib/focus-quick-starts.ts` stays the one module that
decides "what a short break is". It gains:

- the three paths, spelled the way the SPA spells the paths today
  (`focus.music_fieldPath` in `lib/focus.ts` does the same for the
  music): `focus.pomodoro_minutes`, `focus.short_break_minutes`,
  `focus.long_break_minutes`;
- `FocusDurations` (the three numbers), `DEFAULT_FOCUS_DURATIONS`
  (25, 5, 15), and `focusDurations(fields)`, which reads the
  document's fields and returns the three effective values, falling
  back to the defaults when a value is missing or is not a positive
  integer. The fallback is the safety net, the way
  `focusBackgroundUrl` falls back to the gradient;
- `quickStarts(durations)`: the list, built from the durations. The
  module-level `QUICK_STARTS` constant goes away, and with it
  `POMODORO_DURATION`, `SHORT_BREAK_MINUTES` and
  `LONG_BREAK_MINUTES` (their values live on as
  `DEFAULT_FOCUS_DURATIONS`). One list still decides the two
  surfaces' behaviour, and it is now a function of the account's
  configuration.

`quickStartBody(start)` does not change.

The two surfaces:

- `webui/src/routes/focus.tsx`: it already calls `useUserConfig()`
  (line 72). Two lines more: `const durations = focusDurations(config.data?.fields ?? [])`,
  and `quickStarts(durations)` instead of `QUICK_STARTS` in the menu
  items (line 217).
- `webui/src/components/MobileQuickAdd.tsx`: it does not read the
  document today. It gains `useUserConfig()` and the same two lines.
  The query key is the same one the focus page and the settings page
  use, so there is one request stream and the two surfaces cannot
  disagree.

### 3. Frontend: the settings page

`webui/src/routes/settings.tsx`, the `GROUPS.focus` list: one new
group, first, so it is the top-most card of the Focus tab:

    {
      kind: "fields",
      title: "Session durations",
      description: "The length of the work session and of the two breaks. The quick starts use them.",
      section: "focus",
      keys: ["pomodoro_minutes", "short_break_minutes", "long_break_minutes"],
    },

The group filter (`keys`) keeps the three fields out of the other
groups, and the other groups keep the three out of themselves: the
background groups filter on `types: ["background"]`, the music groups
on `types: ["music"]`, and the two "own" groups filter on their own
keys. No other group changes.

The rendering is `ConfigField`, which already draws an integer field
as a number input with a Save and a Clear button. No new frontend
code on the page beyond the group.

### 4. Optional: the custom session dialog's default

`webui/src/components/FocusStartDialog.tsx` holds its own
`DEFAULT_DURATION = 25` (line 47) for the "Start custom session"
dialog. The plan recommends wiring it to the configured pomodoro
length, so the custom dialog opens on the length the account
configured. It is a separate code path from the quick creation the
brief names, so it is called out as optional and can be left alone.

The wrinkle: the dialog's draft is a `useState` initialiser (line
106), and the component is mounted before the document has arrived.
The draft has to follow the document when it arrives, the way
`ConfigField` does with its `synced` check. That is a small piece of
work, and it is the reason this is optional rather than part of the
core.

`LogSessionDialog`'s `DEFAULT_DURATION` is not a focus session
type's default: it is the length of a session that already happened,
and it stays as it is.

## Files and areas touched

Backend:

| File | What |
|---|---|
| `src/genesis/settings/facade.py` | the three field specs, the key and default constants, the resolver, the three descriptors, the range check |
| `tests/test_user_config_unit.py` | the document's field list, the defaults, the layers, the patch, the refusals |
| `tests/test_api_session.py` | one wire test: the document carries the three fields and a patch sets one |

Not touched on the backend: `src/genesis/api/routers/user_config.py`,
`src/genesis/api/schemas.py`, `src/genesis/configs.py`,
`src/genesis/core/facade.py`, `src/genesis/focus_scheduler/`,
`src/genesis/ui/` (frozen).

Frontend:

| File | What |
|---|---|
| `webui/src/lib/focus-quick-starts.ts` | the paths, `FocusDurations`, the defaults, `focusDurations()`, `quickStarts()`; `QUICK_STARTS` and the three constants go |
| `webui/src/lib/focus-quick-starts.test.ts` | rewritten for the new API |
| `webui/src/routes/focus.tsx` | the durations from the document, `quickStarts(durations)` |
| `webui/src/routes/focus.test.tsx` | the quick start sends the configured length |
| `webui/src/components/MobileQuickAdd.tsx` | `useUserConfig()`, the durations, `quickStarts(durations)` |
| `webui/src/components/MobileQuickAdd.test.tsx` | the tray sends the configured length |
| `webui/src/routes/settings.tsx` | the new "Session durations" group, first in the Focus tab |
| `webui/src/routes/settings.test.tsx` | the group shows and saves |
| `webui/src/components/FocusStartDialog.tsx` (+ its test) | optional: the default length from the configuration |

Not touched on the frontend: `webui/src/api/types.ts` and
`webui/src/api/queries.ts` (the `integer` type and the query hook
exist), `webui/src/api/mutations.ts` (the patch already replaces the
cached document), `webui/src/components/ConfigField.tsx` (it already
renders an integer field), `webui/src/lib/settings.ts` (the Focus tab
already owns the `focus` section).

Optional: the plan file itself, committed as
`docs/plans/t-3t4t3r-configurable-focus-durations.md` (the `t-*`
convention, like `docs/plans/t-ownv0r-focus-stats-strip.md`), when
the work starts.

## The tests

Backend, `tests/test_user_config_unit.py`:

- the document carries `focus.pomodoro_minutes`,
  `focus.short_break_minutes` and `focus.long_break_minutes`, in the
  focus block (the existing exact-list test is updated);
- with nothing stored and no environment value: 25, 5 and 15, the
  `stored` value is `None`, the layer is the default, the field is
  clearable, and the type is `integer`;
- a stored value reports the YAML layer, and the value is the stored
  one;
- the environment override wins and reports the environment layer;
- a patch sets the value and the file holds it; an explicit `null`
  clears it and the value falls back to the default;
- a value outside 1..240 is refused with `ConfigFieldError` and the
  file is unchanged; a non-integer is refused;
- a stored value that is not a usable number (0, -5, "twenty")
  counts as unset: the effective value is the default.

Backend, `tests/test_api_session.py`:

- the document reports the three fields with the right type, value
  and layer;
- a patch of `focus.pomodoro_minutes` sets it and the response
  carries the new value;
- a patch outside the range is a 422.

Frontend, `webui/src/lib/focus-quick-starts.test.ts`:

- `quickStarts(DEFAULT_FOCUS_DURATIONS)` is the six quick starts, in
  the order the menu lists them, with the durations 25, 5 and 15;
- `quickStarts` with other durations carries them;
- `focusDurations([])` is the defaults;
- `focusDurations` with a configured field gives the configured value
  and the defaults for the rest;
- a missing, null, zero or non-numeric value falls back to the
  default;
- `quickStartBody` still sends the body the API takes.

Frontend, `webui/src/routes/focus.test.tsx` and
`webui/src/components/MobileQuickAdd.test.tsx`:

- with the document reporting a 40 minute pomodoro, "Start work"
  sends `duration_minutes: 40` (the focus menu and the tray);
- with the document empty, the quick start still sends 25.

Frontend, `webui/src/routes/settings.test.tsx`:

- the Focus tab shows the "Session durations" group with the three
  fields, and it is the first group;
- saving one patches `focus` with that key and value.

## QA plan

### The in-repo gates

Python:

    make test                      # uv run pytest -v -m "not integration"
    uv run pyright src/ tests/     # the same as `make typecheck`
    uv run ruff check src/ tests/  # read-only: `make lint` runs ruff with --fix
    uv run ruff format --check src/ tests/

SPA:

    npm run typecheck              # tsc --noEmit
    npm run build                  # vite build into webui/dist
    npm run lint                   # eslint
    npm run test                   # vitest

Together: `make check` runs both gates.

Use the read-only ruff form, not `make lint`: `make lint` runs ruff
with `--fix` and would rewrite files that belong to other work
(AGENTS.md, parallel agent rules).

The baseline is the one measured above (1431 Python tests, 882 SPA
tests, all gates green). The change must leave every gate green and
must not delete a test: the rewritten
`webui/src/lib/focus-quick-starts.test.ts` keeps the same
assertions, plus the new ones.

### The browser (per `docs/webui-dev-workflow.md`)

1. `make dev-up`, then `make dev-info` for the URL. Take the
   baseline picture before touching anything:
   `make webui-shot ROUTE="/settings?tab=focus" WIDTHS=390,1440`.
2. Drive it with `playwright-cli`: log in with `dev_user` /
   `dev_password`, open Settings, the Focus tab. The new "Session
   durations" card is the top-most one, above the backgrounds.
3. Change the pomodoro to 40, press Save. The card shows the
   effective value 40, the stored value 40 and the layer
   `configs.yaml`. The Clear button puts it back to 25.
4. Go to `/focus`, open the "Start session" menu, press "Start
   work". Assert the outcome: the request body carries
   `duration_minutes: 40` (read it from the network panel, not from
   the clock). Repeat for the short break (5) and the long break
   (15).
5. At 390, open the quick add tray and press "Start work": the
   request carries 40 as well. The tray and the menu are the same
   list, so they cannot disagree.
6. `make webui-shot ROUTE="/settings?tab=focus" WIDTHS=390,1440`
   for the result, and the same for `/focus`. The harness reports
   the console errors and the failed requests: a page that reported
   problems is not a clean page. The number inputs must fit their
   row at 390.
7. `make webui-probe` (the committed probes).
8. `make dev-reset` (the settings patch wrote to the instance) and
   `make dev-down` when done. Leave no dev instance running.

### The API by hand

    curl -s http://127.0.0.1:8767/api/v1/user-config | jq '.fields[] | select(.path | startswith("focus.")) | {path, value, source}'

The three new fields are there with the default layer and the values
25, 5 and 15, and a `PATCH` of `{"focus": {"pomodoro_minutes": 40}}`
returns the whole document with 40.

## Risks and open decisions

1. **The environment override: yes or no.** The plan recommends
   `GENESIS__FOCUS__POMODORO_MINUTES` and its two siblings, for
   uniformity with the two other "default" fields of the `focus`
   section. If the developer prefers the leaner surface (like
   `focus.music_autoplay`, which has none), drop the three
   `env_var` entries and the environment branch of the resolver.
   Decision needed before the code is written; it does not change
   anything else.

2. **Two copies of the defaults.** The backend holds the built-in
   default (25, 5, 15) and the SPA holds the fallback (25, 5, 15).
   They must agree. The API is the authority; the SPA's copy is the
   safety net for the case the document does not answer. The same
   duplication already exists for the background and the music
   (ADR-045, ADR-049), so the pattern is the repository's. A drift
   would show only while the document is missing.

3. **A quick start tapped before the document arrives** sends the
   default length instead of the configured one. The window is the
   first moments after a page load, and it needs a tap inside it. The
   background and the music have the same window and the same
   accepted behaviour (the overlay can paint the gradient on the
   first paint). Mitigation if the developer wants it: build the
   quick starts at click time from the query cache instead of at
   render time. The plan accepts the window.

4. **The number input can send a zero.** `ConfigField` parses the
   draft with `Number(draft)`, and an emptied input is 0, which the
   API refuses with a 422 whose message the field shows. The help
   line states the range. A local range check in `ConfigField` would
   be nicer, but that component is generic and knows nothing about
   this field's bounds; the fix would be to carry a minimum and a
   maximum on the descriptor, which is a wire change. Not worth it
   for this task: the API's message is shown as it is.

5. **The legacy Streamlit surface keeps its own 25.** It is frozen
   (AGENTS.md), it lives in another repository's deployment, and the
   backend never starts a session on its own, so an account that
   configures 40 and starts a session from Streamlit gets 25. This
   is a real inconsistency between the two surfaces and it is not
   fixed here. It is named, not hidden.

6. **The document's exact field list is asserted.** The existing
   test `test_the_document_carries_every_field` asserts the whole
   list, in order, so the three new paths go in at the right place
   and any other branch that adds a field breaks that test. This is
   the existing friction of the pattern, not something this change
   introduces.

7. **The mobile tray gains a query.** `MobileQuickAdd` now mounts
   `useUserConfig()`. The key is the one the focus page and the
   settings page already use, so react-query serves it from the
   cache; on a page that mounts neither, it is one extra request.

8. **The order of the fields in the document** is the order of
   `_FIELD_SPECS`, which is the order the tab shows them in. The
   three durations go first in the focus block, so the document, the
   tab and the group agree.

## The ADR: not needed

I do not think this change warrants an ADR. It adds three fields to
an existing section of an existing document, served by an existing
endpoint, rendered by an existing generic page, and read by an
existing pure helper. It changes no module boundary, introduces no
new pattern and no new tool, and makes no commitment that is hard
to reverse. AGENTS.md says exactly this: "Trivial changes - a new
field, a renamed function, a moved file - do not need an ADR."

The one thing that might deserve a written decision is the rule the
brief states: "the durations are a frontend concern; the backend
never starts a session on its own". That rule is already true of the
codebase (ADR-029 gives the scheduler one job, stopping sessions and
firing milestones), it is asserted in the facade's and the plan's
comments, and it is not changed by this work. If the developer wants
it on the record anyway, the place is a short ADR-055 next to
ADR-045 and ADR-049, and the plan would carry a step to write it.

## What I did not do

- Nothing was implemented. No file in the repository was changed, no
  commit was made, no branch was pushed.
- The dev instance was not started; the browser QA above is the plan
  for the implementer, not a record of a run.
- The Streamlit surface was not touched.
- The backend was not changed beyond reading it.
