# Plan: t-nbyo4s - the configurable quick action list (the phone's quick add tray)

Status: implemented on `se/t-nbyo4s-configurable-quick-actions`. The
plan below is the one that was approved; the code follows it. The ADR is
`docs/adr/adr-055-the-quick-action-list-is-a-string-field.md`.

Branch: `se/t-nbyo4s-configurable-quick-actions` (worktree at
`/home/gentran/Documents/worktrees/t-nbyo4s-configurable-quick-actions/genesis-productivity`).
Sync done: `git fetch origin && git merge origin/master` said "Already up
to date". Origin master is `f518563`. No conflict.

Dependency: t-3t4t3r (configurable focus durations) was implemented on
`se/t-3t4t3r-configurable-focus-durations` (commit `8658aef`) and was
merged to master as `9aa58c9` before this work started, so this plan
builds on its shape:

- `webui/src/lib/focus-quick-starts.ts` exposes `focusDurations(fields)`
  and `quickStarts(durations)`, so the quick starts list is a function of
  the user's configuration document;
- the phone's tray already mounts `useUserConfig()` and reads the
  durations from it (that is t-3t4t3r's change to `MobileQuickAdd.tsx`);
- the settings page's Focus tab already carries a "Session durations"
  group.

## Goal

The list of pills in the phone's quick add tray becomes a per-account
setting.

| Today | After |
|---|---|
| Seven hard coded pills: "Add a task" plus the six quick starts | The pills the account chose, at most seven |
| No way to reach the journal or the custom session dialog from the tray | "New journal entry" and "Start custom session" are two of the choices |
| A running session swaps the start pills for one stop pill | The same rule, generalised: the session actions go, one stop pill comes, the other actions stay |

The setting lives at the backend, in the account's own `configs.yaml`,
and it is served by the existing user configuration document
(`GET /api/v1/user-config`). It is patched by the existing patch
convention (`PATCH /api/v1/user-config`, ADR-038 convention P). The
settings page gets a new tab for it. The tray renders its pills from it.

The three decisions the plan makes, in one line each:

1. **The representation**: one string field, `quick_actions.items`, whose
   value is a comma separated list of action ids. No new field type, no
   new wire shape, no change to the generic field renderer.
2. **The vocabulary**: the frontend owns the action ids (they name
   frontend behaviours). The backend stores opaque ids and validates the
   shape and the cap, not the names.
3. **The cap**: seven, the number of pills the tray shows today. The
   backend refuses a longer list, the settings tab refuses the eighth
   choice, and the tray truncates what it is given.

## What I found

### The tray, and its two modes

`webui/src/components/MobileQuickAdd.tsx` is the phone's tray
(ADR-052). The button is a plus that turns into an x, and the tray is a
column of pills above it, drawn bottom to top (`flex-col-reverse`), so
the first element of the array is the pill nearest the button.

The pills are built in one place, the `pills` array:

- no session running: `["Add a task", ...QUICK_STARTS.map(...)]`, so
  "Add a task", "Start work", "Start short break", "Start long break",
  "Start workout", "Start play", "Start sleep". Seven pills.
- a session running: `["Add a task", "Stop <label>"]`. The stop pill
  stops the most recent session (`POST
  /productivity/time_log/{uid}/stop` with the category), names the
  session it stops, and carries the count of the other running sessions
  as a "+1" badge.

The mode comes from `useRunningSession()`, the poll the shell already
runs. The tray joins that poll rather than running a second one.

Three things the tray already knows how to do, which are exactly the
new action types:

| The brief's action | What the tray does today | The mechanism |
|---|---|---|
| Create a new task | `navigate(newTaskHref(...))` | `/tasks/new?returnTo=...` (ADR-042) |
| Start a custom session | not in the tray | `/focus?start=1` opens the focus page's start dialog (ADR-052 section 4) |
| Start a quick session type | `start.mutateAsync(quickStartBody(quickStart))` then `navigate("/focus?fullscreen=1")` | the shared quick starts list |

The fourth action type, "Create a new journal entry", has no deep link
today. The journal page owns the create dialog as **local state**
(`const [creating, setCreating] = useState(...)` in
`webui/src/routes/journal.tsx`), and the router has no `/journal/new`
route. So this task has to add one piece of linkable state to the
journal page. The precedent is ADR-052's `?start=1`: the start dialog
became URL state precisely so that another surface could point at it.

The journal page's "New entry" menu offers five types (Note, Daily,
Weekly, Monthly, Yearly) and the periodic ones need the API's period
rule (`GET /productivity/journals/period`). The quick action wants one
plain entry, so the recommendation is the free form type: `?new=misc`,
which needs no period lookup and can never collide with an entry that
already owns the period.

### The settings page: the tabs and the groups

`webui/src/routes/settings.tsx` renders the document generically. Two
registries:

- `webui/src/lib/settings.ts`: `SETTINGS_TABS`, the tabs, each with the
  document sections it owns. The tab is URL state (`?tab=`), the first
  tab is the default, and a tab that is not in the registry falls back
  to the first one. `ownedSections()` is the list of the sections a tab
  owns, and a section no tab owns lands in the "Other settings" group
  of the General tab, so a new section is never unreachable (ADR-047).
- `GROUPS` in `webui/src/routes/settings.tsx`: how a tab's section is
  cut into cards. The `kind`s are `appearance`, `account`, `browser`,
  `setup`, `fields` and `other`. The `fields` kind is the generic one:
  it filters the document's fields by section, keys, excludeKeys and
  types, and hands them to `ConfigField`.

`ConfigField` (`webui/src/components/ConfigField.tsx`) renders one
descriptor. Its types are `string` (a text input), `integer` (a number
input), `boolean` (a checkbox), `background` and `music` (the two
pickers). It draws the four words of a setting (effective value, stored
value, layer, path) and owns the Save and Clear buttons.

The brief wants a **new tab**. A tab owns a section, so the new tab
owns a new section, and the group inside it is not a generic `fields`
group: a list of choices with a cap is not a row with a Save button.
So the page grows one new `kind` and one new component, the way the
"browser" and "setup" kinds are their own components today
(`NotificationPermissions`, the setup card).

### The user configuration mechanism, and whether a list fits in it

The mechanism is one thing, already built (ADR-035, ADR-037 section 3a):

| Piece | Where |
|---|---|
| The field registry (path, section, key, label, type, env var, clearable, help) | `src/genesis/settings/facade.py`, `_FIELD_SPECS` |
| The sections the patch accepts | `src/genesis/settings/facade.py`, `SECTIONS` |
| The layers (environment -> YAML -> built-in default) | the `_focus_*`, `_recurrence_count` resolvers |
| The document (one flat list of descriptors) | `src/genesis/settings/facade.py`, `SettingsFacade.user_config()` |
| The patch (absent / null / set, merged section by section) | `src/genesis/settings/facade.py`, `SettingsFacade.patch_config()` |
| The value validation | `src/genesis/settings/facade.py`, `SettingsFacade._validate_value()` |
| The storage | `configs.yaml`, one section per key, read and written by `read_config_yaml` / `write_config_yaml` in `src/genesis/configs.py` |
| The wire | `src/genesis/api/schemas.py`: `ConfigFieldOut`, `UserConfigOut`, `UserConfigPatch`; the router `src/genesis/api/routers/user_config.py` is generic |

**Is a list expressible today? No.** Every field is one scalar: a
string, an integer or a boolean (plus the two picker types, which are
strings with a catalogue). `UserConfigPatch` is
`{section: {key: value}}` with a scalar value, and `_validate_value()`
has a branch per type and returns a scalar. There is no list type, no
array value, and no field that holds several choices.

So the choice list needs a representation. Three were considered:

**A. One boolean field per action, plus an order.**
Nine actions today (add task, new journal, custom session, and the six
quick starts), so nine boolean fields. It uses the existing `boolean`
type exactly, each toggle's state is readable in `configs.yaml`, and the
generic renderer could draw each of them. But it has three problems:
the order is not expressed (the tray would have to rebuild it from a
canonical list), the cap cannot be checked by a field's own validator
(it is a constraint across nine fields, so it would have to be checked
after the merge, where ADR-038's "merge section by section" semantics
make a partial state legal), and the backend would have to know the nine
names. That last one is the real problem: the quick start ids belong to
the frontend's one list of quick starts (ADR-052), and a second copy of
that list in the backend is the drift ADR-052 exists to prevent.

**B. A new field type, "list".**
The document would grow a type: a new branch in `_validate_value()`, a
new value shape in the wire types (`webui/src/api/types.ts`,
`webui/src/lib/config.ts`), and a branch in the generic `ConfigField`
renderer, which today would draw a list as `String(value)` in a text
input and send it back as a string. The value could be a real YAML list
(`items: [add-task, work]`), which is the nicest storage, and the wire
would survive it (`ConfigFieldOut.value` is `Any | None`). But the
generic renderer still could not draw the cap, so the bespoke group is
needed anyway, and the mechanism grows a type for one field.

**C. One string field holding a comma separated list. (Chosen.)**
`quick_actions.items = "add-task,work"`. It is a `string` field, so
nothing in the mechanism changes: no new type, no new wire shape, no
change to the generic renderer, no change to the patch convention. The
patch is still one key and one value (`{"quick_actions": {"items":
"add-task,work"}}`), and an explicit `null` still clears the field.
The list is expressed as a list, order included, which is what the tray
needs. The backend validates the shape (tokens, no empty token, at most
seven) and does not need to know the names, so the vocabulary stays in
the frontend where the actions live.

The cost of C is that the stored value is opaque to a human reading
`configs.yaml`: `items: add-task,work` instead of a YAML list. The
settings tab is the only way the value is meant to be edited, and the
field's help line says what the value is. The cost of A and B is a
second copy of the action vocabulary, or a new type in the mechanism
for one field.

### How the actions are expressed, and where the cap lives

| Action id | The pill's label | What the pill does | Session action? |
|---|---|---|---|
| `add-task` | Add a task | `navigate(newTaskHref(...))` | no |
| `new-journal` | New journal entry | `navigate("/journal?new=misc")`, and the journal page opens its own create dialog | no |
| `custom-session` | Start custom session | `navigate("/focus?start=1")`, and the focus page opens its own start dialog | yes |
| the quick start ids (`work`, `short-break`, `long-break`, `workout`, `play`, `sleep`) | the quick start's `display_label` | the request the focus page's menu sends, then `navigate("/focus?fullscreen=1")` | yes |

"Session action" is the rule the brief gives: while a session is
running, every action that starts a session is hidden, and exactly one
stop pill is added. The two actions that are not session actions stay.

The default list is today's list, in today's order: `add-task`, then the
six quick starts. An account that has said nothing keeps the tray it has
today. The cap is the length of that default list: seven.

Three places hold the cap, and each one has a job:

- the settings tab: the eighth switch is disabled, and the count line
  says how many are chosen. The cap at selection time.
- the backend: a patch with more than seven items is a 422. The cap as
  an invariant of the stored value.
- the tray: the list it is given is truncated to the cap. The cap at
  render time, and the safety net for a hand edited `configs.yaml` and
  for a cap that changes later.

## The approach

### 1. The backend: one string field in a new section

`src/genesis/settings/facade.py` only, plus one line in the API
schemas.

New constants, beside the other key constants:

    QUICK_ACTIONS_SECTION = "quick_actions"
    QUICK_ACTIONS_ITEMS_KEY = "items"
    QUICK_ACTIONS_ITEMS_PATH = "quick_actions.items"
    MAX_QUICK_ACTION_ITEMS = 7

`SECTIONS` gains `"quick_actions"`, so the patch accepts the section.

One field spec, of type `string`, no environment variable (this is a
per account choice, not a deployment knob, the way `game.enabled` and
`focus.music_autoplay` have none):

    QUICK_ACTIONS_ITEMS_PATH: {
        "section": QUICK_ACTIONS_SECTION,
        "key": QUICK_ACTIONS_ITEMS_KEY,
        "label": "Quick action items",
        "type": "string",
        "env_var": None,
        "clearable": True,
        "help": "The actions the phone's quick add menu offers, in order, separated by commas. Unset means the app's own list.",
    }

One resolver, modelled on `_focus_music_track`: the stored value wins
when the key is in the section, otherwise the built-in default is
unset. One difference from the string fields' rule: an **empty** stored
value is not "unset" here, it is "no actions chosen". The key's
presence tells the two apart, the way the resolvers check
`if key in stored_focus`. So:

- the key is absent: the effective value is the empty string, the layer
  is the default, and the SPA shows the app's own list;
- the key is present with `""`: the effective value is the empty string,
  the layer is the YAML layer, and the SPA shows no actions.

One descriptor in `user_config()`, in the shape of the other string
fields.

One branch in `_validate_value()`, for that path, beside the `ntfy.url`
and the recurrence count's own checks:

- the value must be a string;
- it is split on commas, and every token is stripped;
- an empty token is refused (so `"a,,b"` and a trailing comma are
  refused);
- a token that is not `[a-z0-9_-]+` is refused (the shape of an id);
- more than `MAX_QUICK_ACTION_ITEMS` tokens is refused.

The backend does **not** check the names. The vocabulary is the
frontend's, and a name the frontend does not know is dropped by the
frontend, not refused by the API. This is the split the plan wants: the
backend owns the shape and the cap, the frontend owns the names.

`src/genesis/api/schemas.py`: `UserConfigPatch` gains one field,
`quick_actions: dict[str, Any] | None = None`. The model is
`extra="forbid"`, so without this line a patch of the new section is a
422. The router needs no change: it maps the facade's descriptors onto
the wire and does not know what a field is.

Nothing else on the backend changes. `configs.py` does not need to know
the section: `Configs` is `extra="ignore"`, so a new section in
`configs.yaml` is inert for the loader. The Streamlit surface is frozen
and is not touched.

### 2. The frontend: a leaf module with the vocabulary

New `webui/src/lib/quick-actions.ts`, a leaf module (no React, no
fetch), the way `lib/focus-quick-starts.ts` is:

- `QUICK_ACTIONS_PATH = "quick_actions.items"`, the path of the field
  in the document;
- the ids of the two actions that are not session actions
  (`add-task`, `new-journal`) and of the custom session action
  (`custom-session`);
- `quickActionCatalogue(durations)`: the actions the account can choose,
  in the order they are offered. The three fixed ones plus the six
  quick starts, built from `quickStarts(durations)`, so the catalogue
  follows the quick starts list and cannot drift from it;
- `defaultQuickActionIds()`: the app's own list, `add-task` plus the
  quick starts, in today's order;
- `quickActionIds(stored, catalogue)`: the chosen ids. `stored` is
  `null` (the field is unset) and the answer is the default list;
  otherwise the stored value is split, stripped, checked against the
  catalogue (an unknown id is dropped), de-duplicated, and truncated to
  the cap;
- `MAX_QUICK_ACTIONS`: the cap, the length of the default list, so it
  follows the list it caps;
- `isSessionAction(id)`: whether the action starts a session.

The module is pure, so it is unit tested without a browser, and it is
the one place that knows the vocabulary. The tray and the settings tab
both read it, so they cannot disagree.

### 3. The frontend: the tray renders from the configuration

`webui/src/components/MobileQuickAdd.tsx`:

- the tray already mounts `useUserConfig()` (t-3t4t3r's change), so
  the document is at hand. The field is read by its path, and the
  chosen ids come from `quickActionIds`;
- the pills are built from the chosen ids instead of from the hard
  coded list. Each id maps to one pill: the label and the icon from the
  catalogue and the surface that draws them, and the behaviour from the
  three cases in the table above;
- the running session keeps its rule, generalised: the session actions
  are filtered out, the other actions stay, and the stop pill is added.
  The stop pill keeps today's place, the top of the column. The column
  is drawn bottom to top, so the stop pill is the last element of the
  array, which is where it is today ("Add a task" is the first element
  and the pill nearest the button). The brief's "at the top" and
  today's rendering agree on the top of the column;
- the icons stay with the surface that draws them (ADR-052): the tray
  keeps its own icon map and gains one for the journal entry and one
  for the custom session.

The default is today's tray: an account that has said nothing sees the
same seven pills in the same order. The existing tests in
`MobileQuickAdd.test.tsx` assert exactly that list, so they stay green
and are the regression test for the default.

### 4. The frontend: the settings tab

`webui/src/lib/settings.ts`: a new tab in `SETTINGS_TABS`:

    { id: "quick-actions", label: "Quick actions", sections: ["quick_actions"] }

and the id in the `SettingsTabId` union. The tab is URL state like the
others, so `/settings?tab=quick-actions` is a link.

`webui/src/routes/settings.tsx`: a new `kind` in the `Group` union and
one entry in `GROUPS`:

    quickActions: [{ kind: "quick-actions", title: "Quick actions", description: "..." }]

The `kind` renders one new component, the way the "browser" kind renders
`NotificationPermissions`.

New `webui/src/components/settings/QuickActionsGroup.tsx`:

- it reads the document itself (the catalogue needs the durations, and
  the field needs its stored value), the way `NotificationPermissions`
  and `BackupPanel` do;
- it draws one row per action in the catalogue: a checkbox, the
  action's label, and a muted line saying whether the action starts a
  session;
- it owns a draft list, the way `ConfigField` owns a draft, and a Save
  button that patches `{"quick_actions": {"items": "<the draft>"}}`. A
  Reset button patches `null`, which is the field's Clear: the stored
  list goes and the app's own list comes back. The two buttons are
  named "Save" and "Reset to default", because "Clear" would read as
  "remove everything" here;
- the count line says "3 of 7 chosen". At the cap, the remaining
  checkboxes are disabled, and the line says why;
- the cap is the length of the default list, so it is 7 today.

The section is owned by the new tab, so the field never lands in the
"Other settings" group of the General tab.

### 5. The frontend: the journal page gets a deep link

`webui/src/routes/journal.tsx`: the create dialog's open state becomes
linkable, the way the focus page's start dialog is (ADR-052 section 4).

- `?new=<type>` (the API's type values: `misc`, `daily`, `weekly`,
  `monthly`, `yearly`) asks for a new entry of that type. The quick
  action uses `misc`;
- for `misc` the date is today (`todayIsoDate()`); for a periodic type
  the date is the one the period query answers, which the page already
  asks for;
- the dialog opens when the parameter is there, and the parameter is
  removed (with a replace) when the dialog closes, so the browser back
  button closes the dialog;
- the local `creating` state stays for the page's own menu and its
  empty state button. The two meet in one place: the dialog is open
  when either the local state or the parameter says so, and closing
  clears whichever opened it.

A new route (`/journal/new`) was considered and rejected: the editor,
the form and the period rule already exist, and a second page would
duplicate them.

The quick action's URL therefore is `/journal?new=misc`. The journal
page does not carry a `returnTo` today, so the way back from the saved
entry is the journal list. That is the page's own behaviour today, and
adding a `returnTo` to the journal page is out of scope.

### 6. The frontend: the tests

`webui/src/lib/quick-actions.test.ts` (new): the catalogue, the default
list, the parse (unknown ids dropped, duplicates dropped, empty value,
unset value), the cap, and the session partition.

`webui/src/components/MobileQuickAdd.test.tsx`: the tray renders the
chosen list; a running session hides the session actions and keeps the
others; the stop pill is still there and still stops the session; a
stored list with more than the cap is truncated.

`webui/src/components/settings/QuickActionsGroup.test.tsx` (new): the
group lists the actions, the switches edit the draft, Save patches the
list, the cap refuses the eighth choice, Reset patches `null`.

`webui/src/routes/settings.test.tsx`: the new tab shows the group, and
the group is not on the other tabs.

`webui/src/routes/journal.test.tsx`: `?new=misc` opens the create
dialog.

`webui/src/lib/settings.test.ts`: the tab list is seven now, not six.

## Files and areas touched

Backend:

| File | What |
|---|---|
| `src/genesis/settings/facade.py` | the section constant, the key constant, the field spec, the resolver, the descriptor, the validation branch, `SECTIONS` |
| `src/genesis/api/schemas.py` | `UserConfigPatch` gains the `quick_actions` section |
| `tests/test_user_config_unit.py` | the document's field list, the default, the layers, the patch, the refusals |
| `tests/test_api_session.py` | the wire: the document carries the field, a patch sets it, a too long list is a 422 |

Not touched on the backend: `src/genesis/api/routers/user_config.py`
(generic), `src/genesis/configs.py` (`extra="ignore"`), the core
facade, the focus scheduler, `src/genesis/ui/` (frozen).

Frontend:

| File | What |
|---|---|
| `webui/src/lib/quick-actions.ts` | new: the vocabulary, the default list, the parse, the cap, the partition |
| `webui/src/lib/quick-actions.test.ts` | new: the pure helpers |
| `webui/src/components/MobileQuickAdd.tsx` | the pills from the document; the session actions hidden while a session runs; the stop pill generalised |
| `webui/src/components/MobileQuickAdd.test.tsx` | the new behaviour (the default list assertions stay) |
| `webui/src/components/settings/QuickActionsGroup.tsx` | new: the tab's group |
| `webui/src/components/settings/QuickActionsGroup.test.tsx` | new: the group |
| `webui/src/routes/settings.tsx` | the new `kind`, the new group entry |
| `webui/src/routes/settings.test.tsx` | the new tab |
| `webui/src/lib/settings.ts` | the new tab and the section it owns |
| `webui/src/lib/settings.test.ts` | the tab list |
| `webui/src/routes/journal.tsx` | the `?new=` linkable state for the create dialog |
| `webui/src/routes/journal.test.tsx` | the new state |

Not touched on the frontend: `webui/src/api/types.ts` and
`webui/src/api/queries.ts` (the `string` type and the query hook
exist), `webui/src/api/mutations.ts` (the patch already replaces the
cached document), `webui/src/components/ConfigField.tsx` (the field is
never rendered generically), `webui/src/routes/focus.tsx` (the
`?start=1` deep link exists).

Optional, at the developer's wish: the plan file itself, committed as
`docs/plans/t-nbyo4s-configurable-quick-actions.md` (the `t-*`
convention), and the ADR.

## The tests

Backend, `tests/test_user_config_unit.py`:

- the document carries `quick_actions.items`, in the registry's order
  (the existing exact list test is updated);
- with nothing stored: the value is the empty string, `stored` is
  `None`, the layer is the default, the type is `string`, and the field
  is clearable;
- a stored list reports the YAML layer and the stored value;
- an environment value does not exist: the field has no environment
  override;
- a patch sets the value and the file holds it; an explicit `null`
  clears it and the value falls back to unset;
- a stored empty string is an empty selection, not unset: the layer is
  YAML and the value is the empty string;
- more than seven items is refused with `ConfigFieldError` and the file
  is unchanged;
- an empty token (`"a,,b"`), a trailing comma and a token with a space
  or a capital letter are refused;
- a non string is refused.

Backend, `tests/test_api_session.py`:

- the document reports the field with its type, value and layer;
- a patch of `{"quick_actions": {"items": "add-task,work"}}` sets it
  and the response carries the new value;
- a patch of eight items is a 422;
- a patch of an unknown section is still a 422 (the existing
  conventions test covers it).

Frontend, `webui/src/lib/quick-actions.test.ts`:

- the catalogue is the three fixed actions plus the six quick starts;
- the default list is `add-task` and the six quick starts, in order;
- an unset value gives the default list; a stored value gives the
  chosen ids; an unknown id is dropped; a duplicate is dropped;
- a list longer than the cap is truncated to the cap;
- the session actions are the custom session and the quick starts.

Frontend, `webui/src/components/MobileQuickAdd.test.tsx`:

- the default list is today's seven pills (the existing assertions);
- a stored list of two actions gives two pills;
- a running session hides the session actions and keeps the others;
- the stop pill is still one, still names the session, still stops it;
- a list longer than the cap is truncated.

Frontend, `webui/src/components/settings/QuickActionsGroup.test.tsx`:

- the group lists every action of the catalogue;
- a switch edits the draft and Save patches the list;
- at the cap the remaining switches are disabled;
- Reset patches `null`.

Frontend, `webui/src/routes/settings.test.tsx` and
`webui/src/routes/journal.test.tsx`:

- the new tab shows the group, and the group is not on the General
  tab;
- `?new=misc` opens the journal page's create dialog.

## QA plan

### The in-repo gates

Python:

    make test                      # uv run pytest -v -m "not integration"
    uv run pyright src/ tests/     # the same as `make typecheck`
    uv run ruff check src/ tests/  # read only: `make lint` runs ruff with --fix
    uv run ruff format --check src/ tests/

SPA:

    npm run typecheck              # tsc --noEmit
    npm run build                  # vite build into webui/dist
    npm run lint                   # eslint
    npm run test                   # vitest

Together: `make check` runs both gates. Use the read only ruff form, not
`make lint`: `make lint` rewrites files, and other agents work in this
repository.

The baseline was measured in this worktree on `se/t-nbyo4s-configurable-quick-actions`
at `f518563` (origin master), with `uv run --frozen pytest -q -m "not
integration"`:

    Python unit tests   1431 passed, 120 deselected
    pyright             0 errors
    ruff check          all checks passed
    ruff format         already formatted
    npm run typecheck   clean
    npm run lint        clean
    npm run test        86 files, 882 tests passed
    npm run build       built

The change must leave every gate green, and must not delete a test: the
rewritten `MobileQuickAdd.test.tsx` keeps its assertions and gains new
ones.

### The browser (per `docs/webui-dev-workflow.md`)

1. `make dev-up`, then `make dev-info` for the URL. Take the baseline
   picture before touching anything: `make webui-shot ROUTE=/settings
   WIDTHS=390,1440`, and the same for `/tasks`.
2. Drive it with `playwright-cli`: log in with `dev_user` /
   `dev_password`, open Settings, the new "Quick actions" tab.
3. The group lists every action. Untick two of them, press Save. The
   request body is `{"quick_actions": {"items": "..."}}`. The card shows
   the new list, the stored value and the layer `configs.yaml`.
4. Open the quick add tray at 390. The pills are the chosen ones.
   Assert the outcome, not the picture: the pill texts are the chosen
   labels.
5. Press "New journal entry": the journal page opens with its create
   dialog. Press "Start custom session": the focus page opens with its
   start dialog (`/focus?start=1`).
6. Start a session (the focus page's menu), then open the tray: the
   session actions are gone, the other actions are still there, and one
   stop pill is at the top of the column.
7. Tick seven actions and try an eighth: the eighth is disabled and the
   count line says why.
8. `make webui-shot ROUTE=/settings?tab=quick-actions WIDTHS=390,1440`
   for the result. The harness reports the console errors and the failed
   requests. The group must fit at 390.
9. `make webui-probe` (the committed probes).
10. `make dev-reset` (the patch wrote to the instance) and
    `make dev-down` when done. Leave no dev instance running.

### The API by hand

    curl -s http://127.0.0.1:8767/api/v1/user-config | jq '.fields[] | select(.path=="quick_actions.items")'

    curl -s -X PATCH http://127.0.0.1:8767/api/v1/user-config \
      -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:8767' \
      -d '{"quick_actions": {"items": "add-task,new-journal"}}' | jq '.fields[] | select(.path=="quick_actions.items")'

Eight items is a 422. An unknown section is still a 422.

## Risks and open decisions

1. **The dependency on t-3t4t3r.** The tray's `useUserConfig()` and
   `quickStarts(durations)` come from that branch. If it merges after
   this work starts, this branch has to be rebased onto it, and the
   tray's file will conflict. The plan assumes it merges first.

2. **The vocabulary lives in the frontend, so the backend cannot check
   the names.** A stored id the frontend does not know is dropped by
   the frontend, silently. The alternative (the backend owns the names)
   would put a second copy of the quick start ids in the backend, which
   is the drift ADR-052 exists to prevent. The plan accepts the
   frontend's drop, and the settings tab only ever writes names the
   frontend knows.

3. **Two copies of the cap.** The backend holds `7`; the frontend
   derives its cap from the length of the default list. They agree
   today. A new quick start type would make the default list eight
   long, and the backend's constant would have to follow. Named, like
   the two copies of the durations' defaults in t-3t4t3r.

4. **The stored value is opaque.** `configs.yaml` holds
   `items: add-task,work`, not a YAML list. A human editing the file
   has to know the ids. The help line and the settings tab are the
   supported way to change it.

5. **The stored representation is now on the record.** The value lives
   in the account's `configs.yaml`. Changing the encoding later (a real
   YAML list, say) means reading the old shape too. That is the
   argument for the ADR below.

6. **The document's exact field list is asserted.** The existing test
   `test_the_document_carries_every_field` asserts the whole list in
   order, so the new path goes in at the right place and any other
   branch that adds a field breaks that test. Existing friction of the
   pattern.

7. **The API's patch model must learn the section.**
   `UserConfigPatch` is `extra="forbid"`, so a patch of the new section
   is a 422 until the schema has the field. A forgotten line in
   `schemas.py` shows up as a 422 in the browser and nowhere else. The
   API test covers it.

8. **The journal page's create dialog becomes half linkable.** Its open
   state is the local `creating` state and the `?new=` parameter. A
   parameter that is not cleared when the dialog closes leaves the
   dialog open on the next visit. The journal test covers it, and the
   page's own first render effect (which writes the default sort and
   group into the URL) must not drop the parameter.

9. **The tray reads the document before it arrives.** Until the document
   lands, the tray shows the default list, which is today's tray. The
   window is the first moments after a page load, and it needs a tap
   inside it. The same window and the same accepted behaviour as the
   focus durations.

10. **The "effective value" of an unset field is the empty string.** The
    document reports "" for an account that has chosen nothing, because
    the app's own list is the frontend's to know. The focus background
    has the same shape (unset means the gradient, ADR-045). The
    settings group says what an empty value means, in its own words.

11. **A user who keeps only session actions gets a tray with one pill
    while a session runs.** That is the rule the brief gives, applied
    to a selection that has no non session action. Accepted.

12. **The stop pill's place.** The brief says the stop button is added
    "at the top" of the list. The tray draws its column bottom to top,
    so the top of the column is the last element of the array, which is
    where the stop pill is today ("Add a task" is the first element and
    the pill nearest the button). The plan keeps today's rendering, as
    "generalising what we already hard code right now" asks. The other
    reading (first in the array, so the stop pill nearest the button)
    is a one line change if the developer prefers it.

13. **The journal action creates a free form entry (`misc`).** A daily
    entry owns a period, and the entry for today may already exist, so
    a daily quick action would have to open the existing entry instead
    of creating one. The free form entry has no such rule. If the
    developer wants the daily entry instead, the journal page's period
    query answers the date and the parameter names the type.

14. **The legacy Streamlit surface is untouched.** It is frozen
    (AGENTS.md) and it has no quick add tray, so nothing changes there.
    Named, not hidden.

## The ADR: yes, one is warranted

The t-3t4t3r plan argued that adding three fields to an existing
section did not need an ADR, and that was right: three integers of an
existing type, served by an existing endpoint, rendered by an existing
generic page.

This change is different on three counts, and AGENTS.md's own test
("introduces a new pattern", "a commitment that is hard to reverse")
says so:

1. **It introduces a new pattern in the configuration document.** The
   document has never held a list. The plan puts a list in a scalar
   field, comma separated. That is a pattern the next list valued
   setting will follow, and it belongs on the record: how a list is
   expressed, who owns the vocabulary, and where the cap lives.
2. **It changes a decision ADR-052 recorded.** ADR-052 decided the
   tray's pills: a fixed table of seven, and a stop pill in the running
   mode. The tray's list becomes the account's, and the stop rule is
   generalised. AGENTS.md says not to edit an existing ADR, so the new
   ADR states the change and points at ADR-052, the way ADR-049 points
   at ADR-045.
3. **It is a commitment that is hard to reverse.** The encoding of the
   value lands in the account's `configs.yaml`, and the cap becomes an
   invariant of the stored value. Changing either later means reading
   the old shape.

The ADR to write: `docs/adr/adr-055-the-quick-action-list-is-a-string-field.md`
(the next free number, after ADR-054). It records:

- the tray's pills are the account's, and the stop pill's rule;
- the list is one string field, comma separated, and why (the mechanism
  has no list type, and the alternative representations were worse);
- the vocabulary is the frontend's, the shape and the cap are the
  backend's;
- the cap lives in three places and what each one is for;
- the reference to ADR-052, ADR-047 and ADR-038.

## What I did not do

- The Streamlit surface was not touched.
- The backend was not changed beyond the one field and the one patch
  section the plan names.
