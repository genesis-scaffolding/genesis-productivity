# Plan for adr-035

## Steps

1. **`src/genesis/configs.py`**
   - Add the `NTFY_URL_ENV_VAR` and `NTFY_TOPIC_ENV_VAR` constants
     and use them in the loader.
   - Add `ConfigSource` (environment / YAML / default), the
     `NtfyLayers` result, and `resolve_ntfy_layers()`, which
     implements the precedence in one place.
   - Add `default_ntfy_topic()`, the runtime default
     `genesis-<safe-host>-<user>`, and use it from
     `NtfyConfig.resolved_topic`.
   - Refactor `_build_ntfy()` to call `resolve_ntfy_layers()`; the
     resolved config does not change.
   - Add `read_config_yaml()` and `write_config_yaml()`. The write
     is atomic (temp file in the same directory, `os.replace`, mode
     `0600`), the same pattern as `genesis.users.store`.
   - Load through `read_config_yaml()` in `Configs.__init__` and
     expose the path the config was loaded from as
     `Configs.yaml_path`.

2. **`src/genesis/settings/` (new package)**
   - `validation.py`: `validate_ntfy_url()` and
     `validate_ntfy_topic()`. They raise `ValueError` with a message
     that can be shown to the user verbatim.
   - `facade.py`: `SettingsFacade` with `ntfy_state()`,
     `set_ntfy_url()` and `set_ntfy_topic()`, plus the `NtfySettings`
     result (effective values, stored values, the layer of each, the
     env var names, the config path).
   - `__init__.py`: re-export the facade, the state, and the
     validators.

3. **`src/genesis/core/facade.py`**
   - Add the lazy `settings` property.
   - Drop the `Facade._notify` cache. `Facade.notify` resolves the
     URL and the topic from the current contents of `configs.yaml`
     on every access (env var -> YAML -> default) and falls back to
     the in-memory snapshot when the file cannot be read. One read
     per notification reaches the UI facade, the scheduler's facade,
     and the API process's scheduler at once.

4. **`src/genesis/ui/pages/settings.py`**
   - Replace the read-only Notifications expander with the editable
     one: the read-only lines, the layer of each value, the
     env-var warning, and one `st.form` per field.
   - The topic input is pre-filled with the stored topic when there
     is one and with the runtime default otherwise; the caption
     says that saving pins the topic.
   - A failed validation renders `st.error` and writes nothing; a
     successful save renders `st.toast("Saved")` and re-runs.

5. **`tests/test_settings_unit.py` (new)**
   - `resolve_ntfy_layers`: the layer of every value, an empty env
     var counting as unset, an unset topic reporting the default
     layer.
   - `set_ntfy_url()` / `set_ntfy_topic()`: the value lands in
     `configs.yaml`, the other keys survive, the file is created
     when missing, and a failed write leaves the file untouched.
   - The invalid URL and topic cases: rejected, file untouched.
   - The state after a save: the new effective values and the YAML
     layer, including when an env var keeps winning.
   - `Facade.notify`: the target is resolved from the file at
     access time, so a change is picked up by an existing Facade.

6. **Docs**
   - `README.md`: the ntfy server URL and topic are editable from
     Settings -> Notifications, the edit is stored in
     `configs.yaml`, and an environment variable of the same name
     still wins.
   - `docs/adr/adr-035-settings-ntfy-edit-surface.md`: the
     decision behind this plan.
