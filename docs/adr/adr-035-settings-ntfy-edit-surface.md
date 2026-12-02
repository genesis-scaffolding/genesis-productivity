# 035. Editable ntfy server URL and topic from the Settings page

## Context

ADR-027 shipped the ntfy notification path: one stdlib `POST` per
notification, the URL and topic resolved from
`genesis.configs.NtfyConfig`. The Settings page shows both values,
but read-only. ADR-027 said so explicitly: "There is no edit surface
in the UI this round."

The topic default is `genesis-<hostname>-<user>`, where the hostname
comes from `socket.gethostname()` inside the process
(`_safe_hostname()` in `src/genesis/configs.py`). When
genesis-productivity runs as a container, that hostname is the
container ID, which changes on every restart. The topic registered on
the phone no longer matches what the server posts, and notifications
are silently missed. The user is expected to fix this by hand-editing
`configs.yaml` on a machine they may only reach through a container
shell.

Forces:

- The edit must survive a restart. It has to land in the per-user
  `configs.yaml` (`<xdg_config>/genesis/<user>/configs.yaml`), not in
  session state.
- The edit must reach the running instance. Today the notification
  path freezes the URL and topic when the `Facade` is built and
  caches the `NotifyFacade` on `Facade._notify`. ADR-027 already
  listed that staleness as a known negative ("the cached
  `NotifyFacade` will go stale until `clear_cached_facade` runs").
  The focus scheduler owns a *separate* `Facade` instance
  (`genesis.focus_scheduler.runtime`), and the API process runs one
  too, so an in-process cache invalidation cannot reach every
  notifier. The config file is the only thing all of them share.
- The user must be able to see which layer the current value came
  from. The precedence is env var -> YAML -> default
  (`_build_ntfy`), so an edit that appears to be ignored is the most
  likely first support question. The env var wins over YAML and
  YAML wins over the built-in default, and only the first two are
  editable from the UI.
- No new third-party deps. A comment-preserving YAML round trip
  (`ruamel.yaml`) is not in the dependency set, and adding a package
  needs developer approval (AGENTS.md).
- Validation must be done before anything is written. A malformed
  URL or an empty topic would break every notification, and the
  notification path swallows transport errors by design, so a broken
  value fails silently.

## Decision

### Module

New package `src/genesis/settings/`:

```
src/genesis/settings/
  __init__.py     re-export SettingsFacade, NtfySettings, the validators
  facade.py       SettingsFacade: ntfy_state(), set_ntfy_url(), set_ntfy_topic()
  validation.py   validate_ntfy_url(), validate_ntfy_topic()
```

Wired up on `Facade` as a lazy property `facade.settings`, parallel
to `facade.backup`, `facade.notify`, `facade.onboarding`. It takes
the parent `Facade` the way `BackupFacade` does, so it can reach the
config path and the user name.

Import direction: `genesis.settings` depends on `genesis.configs`
and, for typing only, on `genesis.core`. `genesis.core` imports
`genesis.settings` lazily inside the property, the same way it
imports the other sub-facades. Nothing imports back. This satisfies
the AGENTS.md one-way-import rule.

The Settings page is the only caller this round. The API and the CLI
are not extended.

### Where the edit lands

The edit lands at the YAML layer. `configs.yaml` is the only layer
the UI can write; the env var (`GENESIS__NTFY__URL` /
`GENESIS__NTFY__TOPIC`) stays the operator's escape hatch and keeps
winning over the file while it is set. The UI says so, in place,
next to the field it applies to.

The write is a whole-file rewrite of the user's `configs.yaml`:

- Read the file as a plain mapping (empty file -> empty mapping).
- Set `ntfy.url` or `ntfy.topic` under the existing `ntfy` mapping,
  leaving every other key in the file untouched, including keys the
  config model ignores.
- Write it back atomically: a temp file in the same directory,
  `os.replace` over the target, mode `0600`. This mirrors
  `genesis.users.store.UserStore._write`.

Comments in `configs.yaml` are not preserved (no `ruamel.yaml`, and
adding one needs developer approval). The file is machine-managed;
the data is preserved, the prose is not.

### Layer resolution lives in one place

`src/genesis/configs.py` grows the resolution rules so the loader
and the UI cannot drift:

- `ConfigSource` - an enum with `ENVIRONMENT`, `YAML`, `DEFAULT`.
- `resolve_ntfy_layers(raw)` - returns the effective `url` and
  `topic` plus the `ConfigSource` of each, applying exactly the
  precedence `_build_ntfy` applies today (env var -> YAML ->
  default; an empty env var counts as unset).
- `_build_ntfy` is refactored to call it, so there is one
  implementation of the precedence.
- `read_config_yaml(path)` and `write_config_yaml(path, data)` own
  the file format for `configs.yaml`. `Configs.__init__` uses the
  reader.
- `Configs.yaml_path` exposes the path the config was loaded from,
  so a writer does not have to re-derive it from the user name.
- The env var names become module constants
  (`NTFY_URL_ENV_VAR`, `NTFY_TOPIC_ENV_VAR`) used by the loader and
  by the Settings page.

### Freshness: resolve the notification target from the file

`Facade.notify` no longer caches a `NotifyFacade`. Each access
resolves the URL and topic from the current contents of
`configs.yaml` (env var -> YAML -> default, the same
`resolve_ntfy_layers`), and falls back to the in-memory snapshot
when the file cannot be read.

Rationale: a notification is rare (session start, every 30 minutes,
countdown auto-stop), so one small file read per notification is
free, and it makes the path correct for every notifier at once -
the UI's own facade, the focus scheduler's own facade in the UI
process, and the focus scheduler in the API process. It also means a
hand edit of `configs.yaml` is picked up by a running instance
without a restart, which is the behaviour ADR-027's "changes apply
on the next session" caption never had.

The alternative (reloading the config on every scheduler tick) was
rejected: it reads the file every five seconds forever, and it only
fixes the facades that remember to reload.

`Facade._notify` is removed with the cache. ADR-027's negative
consequence about the stale cached facade is resolved by this ADR.

### Validation

Validation happens in the settings package, before the file is
touched, and the message is shown verbatim in the UI. The
validators raise plain `ValueError`, the built-in exception
AGENTS.md asks for; there is no custom exception class.

- URL: must be non-empty, must parse with `urlparse`, must have
  scheme `http` or `https`, must have a non-empty netloc, must not
  contain whitespace. The trailing slash is stripped, matching what
  `_build_ntfy` does on load.
- Topic: must be non-empty after stripping, at most 64 characters,
  and must match `[-_A-Za-z0-9]`. That is ntfy's own rule
  ("Topic names may only contain letters, numbers, underscores and
  dashes, and may be up to 64 characters long",
  <https://docs.ntfy.sh/publish/>), and it also keeps the topic
  usable as a URL path segment, which is how `NotifyFacade` uses it
  (`{url}/{topic}`).

The topic is stored verbatim. Once `ntfy.topic` is set in YAML it
resolves verbatim and the runtime default `genesis-<host>-<user>` is
no longer consulted. The runtime default stays the fallback for a
user who never edits the topic.

The URL and the topic are written by two separate calls
(`set_ntfy_url`, `set_ntfy_topic`), so editing one never touches
the other and each write is validated on its own.

### UI

The "Notifications" expander on `src/genesis/ui/pages/settings.py`
becomes editable. It keeps the two read-only lines (URL, topic) and
adds, per field:

- the layer the current value came from: "environment variable
  `GENESIS__NTFY__URL`", "`configs.yaml` (`ntfy.url`)", or "built-in
  default";
- a `st.form` with one `st.text_input` and one
  `st.form_submit_button("Save ...")`, per the form conventions used
  by the journal and contacts pages;
- a warning on the field whose value is currently owned by an
  environment variable, naming the variable: the file edit is saved
  but the variable keeps winning until it is removed.

The topic input is pre-filled with the stored topic when there is
one, and with the resolved runtime default otherwise. The caption
says that saving stores the topic explicitly, so the runtime default
is replaced by a fixed value.

Validation failures render as `st.error` and nothing is written. A
successful save renders `st.toast("Saved")` and re-runs the script so
the read-only lines show the new values and their new layer.

### What this ADR does NOT do

- No API route and no CLI command. The Settings page is the only
  edit surface this round.
- No way to unset a topic back to the runtime default. The topic
  field rejects an empty value, so the only way back to the default
  is to edit `configs.yaml` by hand.
- No way to override an environment variable from the UI. The env
  var stays the operator's escape hatch; the UI reports that it is
  in the way.
- No new notification channels, no per-event priority or tag
  overrides. Those stay out of scope, as in ADR-027.
- No change to `genesis.notify`. The transport, the message
  builders and the error policy are untouched.
- No change to the recurrence section of the Settings page, and no
  generic save infrastructure for other config sections. The package
  is shaped so a later section can be added, but only ntfy is
  implemented.

### Tests

Add `tests/test_settings_unit.py`:

- `resolve_ntfy_layers` reports the source of each value: env var
  wins over YAML, YAML wins over the default, an empty env var
  counts as unset, an unset topic reports the default layer.
- `set_ntfy_url` / `set_ntfy_topic` write the value into
  `configs.yaml`, leave the other keys of the file untouched, create
  the file when it does not exist, and are atomic (the file is never
  observed half-written).
- An invalid URL (no scheme, `ftp://`, no host, whitespace) and an
  invalid topic (empty, whitespace only, too long, illegal
  character) are rejected and leave the file unchanged.
- The settings facade reports the effective values and their layers
  after a save.
- `Facade.notify` resolves the URL and topic from the file at
  access time: a change written to `configs.yaml` is picked up by an
  already-built `Facade` without rebuilding it.

Extend `tests/test_notify_unit.py` only if the `Facade.notify`
change needs a case the settings tests cannot cover.

## Status

Accepted. Approved by the developer on 2026-11-29 (round 1). The
two open points of the plan were settled: the topic follows ntfy's
own rule (`[-_A-Za-z0-9]`, at most 64 characters), and an
environment variable that is set does not block the save; the
value is written to the YAML layer and the page warns that the
variable keeps winning.

## Consequences

Positive:

- The container restart problem is fixed at the source: the topic is
  stored, so it stops tracking the container ID.
- The user can see, per field, which layer owns the value, so the
  "my edit did nothing" case is explainable from the screen.
- The edit reaches every notifier, including the focus scheduler in
  the API process, without a restart and without a cache
  invalidation dance.
- A hand edit of `configs.yaml` is now honoured by a running
  instance, which is what the old caption on the Settings page
  already implied.

Neutral:

- We add one package, `genesis.settings`, and a lazy
  `facade.settings` property. It crosses the module boundary
  (`genesis.settings` -> `genesis.configs`), which is why this ADR
  exists.
- `configs.yaml` becomes a file the application writes. The write
  path is atomic and preserves the data; it does not preserve
  comments.
- `Facade.notify` does one small file read per notification. The
  notifications are rare enough for this to be free.

Negative:

- The env var still wins over the file. A deployment that sets
  `GENESIS__NTFY__TOPIC` cannot be fixed from the Settings page;
  the UI says so, but the fix is still an operator action.
- Saving the topic form without editing it pins the currently
  resolved runtime default, which in a container contains the
  container ID. The caption warns, but the default is still the
  pre-filled value.
- There is no way back to the runtime default from the UI, because
  an empty topic is rejected.
- Comments in `configs.yaml` are lost on the first save. The data
  survives; the prose does not.
- `Facade.notify` now depends on the config file being readable. It
  falls back to the in-memory snapshot when it is not, so a
  permissions problem degrades to "the value this process started
  with" instead of raising.

## References

- ADR-001: layered configuration (env var -> YAML -> default).
- ADR-007: the pydantic settings refactor and the `_build_*`
  helper pattern this ADR follows.
- ADR-013: Streamlit UI conventions (the Settings page is the home
  of account-level surfaces).
- ADR-027: ntfy notifications; the read-only Settings expander, the
  `NotifyFacade` cache this ADR removes, and the "no runtime
  mutation" non-goal this ADR lifts.
- ADR-029: the focus scheduler, whose own `Facade` instance is the
  reason the notification target is resolved from the file.
- AGENTS.md: module boundaries, the facade pattern, the testing
  model.
