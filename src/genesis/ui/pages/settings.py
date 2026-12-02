"""Settings page: backup and restore for the signed in user's data.

Four expanders:

- "Download backup" runs ``export_to_bytes`` on demand and offers the
  result as ``st.download_button``.
- "Restore from backup" accepts a zip via ``st.file_uploader``,
  validates it, requires the user to acknowledge the destructive
  intent, then runs ``import_from_bytes``.
- "Notifications (ntfy)" shows the resolved ntfy URL and topic and
  lets the user edit both.
- "Setup" reports the onboarding state and offers one button,
  "Run setup again", which hands the session back to the wizard
  (ADR-032).

Validation, destructive confirmation, and the resulting counts are
all rendered in place so the user has enough information to make
the call before clicking. ADR-024.
"""

from __future__ import annotations

from datetime import UTC, datetime

import streamlit as st

from genesis.backup import ArchiveError, ValidationReport
from genesis.configs import ConfigSource
from genesis.onboarding import STEP_ORDER, OnboardingStatus
from genesis.settings import NtfySettings, SettingsFacade
from genesis.ui._state import get_facade

facade = get_facade()
backup = facade.backup

st.title("Settings")
st.caption("Account and data management.")

# Default file name for downloads. The user can override through the
# widget; rendering the suggested name in the caption keeps it visible
# without occupying form real estate.
_default_filename = f"genesis-backup-{facade.configs.user}-" + datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ") + ".zip"


def _render_validation(report: ValidationReport) -> None:
    """Render the manifest and any issues found during validation."""
    if report.manifest is not None:
        m = report.manifest
        st.markdown(
            f"**Schema version:** `{m.schema_version}`  \n"
            f"**Generator:** `{m.generator}`  \n"
            f"**Username:** `{m.username}`  \n"
            f"**Created at:** `{m.created_at.isoformat()}`  \n"
            f"**Sections present:** {sorted(report.present_sections) or 'none'}"
        )
        counts = m.counts
        st.markdown(
            "**Counts (from manifest):** "
            f"projects `{counts.projects}`, tasks `{counts.tasks}`, "
            f"events `{counts.events}`, time_log `{counts.time_log}`, "
            f"journal `{counts.journal}`, "
            f"profile `{counts.profile}`, contacts `{counts.contacts}`, "
            f"recurrences `{counts.recurrences}`"
        )

    if report.issues:
        for issue in report.issues:
            st.error(issue)
    elif report.ok:
        st.success("Archive passed structural validation.")


# -----------------------------------------------------------------------------
# Download backup
# -----------------------------------------------------------------------------


with st.expander("Download backup", expanded=False):
    st.write(
        "Build a zip archive of every task, project, calendar event, "
        "time log entry, journal entry, contact, and your profile and "
        "life story on your account. Save the file somewhere safe."
    )
    filename = st.text_input(
        "File name",
        value=_default_filename,
        key="settings_backup_filename",
        help="The file will be offered for download with this name.",
    )

    build_clicked = st.button(
        "Prepare backup",
        key="settings_backup_prepare",
        type="secondary",
    )

    if build_clicked or "settings_backup_bytes" in st.session_state:
        if build_clicked:
            with st.spinner("Building backup archive..."):
                st.session_state["settings_backup_bytes"] = backup.export_to_bytes()
        st.download_button(
            "Download backup archive",
            data=st.session_state["settings_backup_bytes"],
            file_name=filename or _default_filename,
            mime="application/zip",
            key="settings_backup_download",
            type="primary",
        )

# -----------------------------------------------------------------------------
# Restore from backup
# -----------------------------------------------------------------------------


with st.expander("Restore from backup", expanded=False):
    st.warning(
        "Restoring from a backup **overwrites** every task, project, "
        "calendar event, time log entry, journal entry, contact, and "
        "your profile and life story (including their edit history) "
        "currently on your account. A snapshot of your current data is "
        "saved automatically before the overwrite, so you can recover "
        "if the archive turns out to be wrong."
    )
    st.write(
        "We strongly recommend downloading the current state from the Download backup section above before restoring."
    )

    uploaded = st.file_uploader(
        "Choose a backup zip",
        type=["zip"],
        key="settings_restore_upload",
    )

    validation_holder = st.empty()
    action_holder = st.empty()

    if uploaded is not None:
        uploaded_bytes = uploaded.getvalue()
        with st.spinner("Validating archive..."):
            validation = backup.validate_archive(uploaded_bytes)

        with validation_holder.container():
            _render_validation(validation)

        if not validation.ok:
            st.error(
                "Restore is disabled until the issues above are "
                "resolved. Pick a different archive or fix the problem "
                "before continuing."
            )
        else:
            with action_holder.container():
                confirmed = st.checkbox(
                    "I understand this will overwrite my current data.",
                    key="settings_restore_confirm",
                )
                restore_clicked = st.button(
                    "Restore from this archive",
                    key="settings_restore_button",
                    type="primary",
                    disabled=not confirmed,
                )
                if restore_clicked:
                    placeholder = st.empty()
                    placeholder.info("Restoring. This can take a few seconds.")
                    try:
                        report = backup.import_from_bytes(uploaded_bytes)
                    except ArchiveError as exc:
                        placeholder.error(f"Restore aborted: {exc}")
                    except Exception as exc:  # surface unexpected failures
                        placeholder.error(
                            f"Restore failed with an unexpected error. Your pre-restore snapshot is intact: {exc}"
                        )
                    else:
                        placeholder.empty()
                        st.success("Restore complete.")
                        st.markdown(
                            "**Restored counts:** "
                            f"projects `{report.projects}`, "
                            f"tasks `{report.tasks}`, "
                            f"events `{report.events}`, "
                            f"time_log `{report.time_log}`, "
                            f"journal `{report.journal}`, "
                            f"contacts `{report.contacts}`"
                        )
                        if report.safety_backup is not None:
                            st.markdown(
                                f"**Pre-restore snapshot saved to:** "
                                f"`{report.safety_backup}` "
                                "— keep it until you are confident "
                                "the restore is what you wanted."
                            )
                        # Drop the cached bytes so a rerun does not
                        # redownload the previous build right under
                        # the new restore report.
                        st.session_state.pop("settings_backup_bytes", None)


# -----------------------------------------------------------------------------
# Notifications (ntfy)
# -----------------------------------------------------------------------------


def _layer_label(source: ConfigSource, env_var: str, key: str) -> str:
    """Return the human label of the layer a value came from."""
    if source == ConfigSource.ENVIRONMENT:
        return f"environment variable `{env_var}`"
    if source == ConfigSource.YAML:
        return f"`configs.yaml` (`{key}`)"
    return "built-in default"


def _render_ntfy_settings(settings: SettingsFacade, state: NtfySettings) -> None:
    """Render the effective ntfy values, their layer, and the edit forms.

    Every field shows which layer owns the value right now, so the
    user can tell what an edit overrides and what still wins after a
    restart. ADR-035.
    """
    st.markdown(f"**Server URL:** `{state.url}`")
    st.caption(f"Value from: {_layer_label(state.url_source, state.url_env_var, 'ntfy.url')}")
    if state.url_source == ConfigSource.ENVIRONMENT:
        st.warning(
            f"`{state.url_env_var}` is set in the environment and wins over "
            "`configs.yaml`. The value you save here is still stored, but it "
            "stays masked until the variable is removed from the environment."
        )

    with st.form("settings_ntfy_url_form"):
        url_value = st.text_input(
            "Server URL",
            value=state.url,
            key="settings_ntfy_url",
            help="The ntfy server base URL. It has to start with http:// or https://.",
        )
        st.caption("Saved as `ntfy.url` in `configs.yaml`.")
        url_submitted = st.form_submit_button(
            "Save URL",
            type="primary",
            icon=":material/save:",
        )
        if url_submitted:
            try:
                settings.set_ntfy_url(url_value)
            except ValueError as exc:
                st.error(str(exc))
            else:
                st.toast("Saved")
                st.rerun()

    st.markdown(f"**Topic:** `{state.topic}`")
    st.caption(f"Value from: {_layer_label(state.topic_source, state.topic_env_var, 'ntfy.topic')}")
    if state.topic_source == ConfigSource.ENVIRONMENT:
        st.warning(
            f"`{state.topic_env_var}` is set in the environment and wins over "
            "`configs.yaml`. The value you save here is still stored, but it "
            "stays masked until the variable is removed from the environment."
        )

    with st.form("settings_ntfy_topic_form"):
        topic_value = st.text_input(
            "Topic",
            value=state.stored_topic or state.default_topic,
            key="settings_ntfy_topic",
            help="The ntfy topic the notifications are posted to. "
            "Letters, numbers, underscores and dashes, up to 64 characters.",
        )
        st.caption(
            "Saved as `ntfy.topic` in `configs.yaml`. Saving stores the topic "
            "explicitly, so the runtime default "
            f"`{state.default_topic}` is replaced by a fixed name. Use a fixed "
            "name: the default follows the hostname of this machine, which is a "
            "container id when the app runs in a container."
        )
        topic_submitted = st.form_submit_button(
            "Save topic",
            type="primary",
            icon=":material/save:",
        )
        if topic_submitted:
            try:
                settings.set_ntfy_topic(topic_value)
            except ValueError as exc:
                st.error(str(exc))
            else:
                st.toast("Saved")
                st.rerun()

    st.caption(
        "Both values are stored in `configs.yaml` under the `ntfy:` key and "
        "take effect on the next notification, without a restart. The "
        "environment variables `GENESIS__NTFY__URL` and `GENESIS__NTFY__TOPIC` "
        "override the file while they are set."
    )


with st.expander("Notifications", expanded=False):
    """Show and edit the ntfy server URL and topic. ADR-027, ADR-035.

    The focus page POSTs to ``{url.rstrip('/')}/{topic}`` when a
    session starts, every 30 minutes, and when a countdown
    auto-stops. The URL and topic are configured in
    ``configs.yaml`` under the ``ntfy:`` key, and can be edited
    here; the change is stored in that file and applies to the
    next notification, without a restart.

    An edit lands at the YAML layer. An environment variable of the
    same name keeps winning while it is set, and the field says so.
    """
    settings = facade.settings
    try:
        ntfy_state = settings.ntfy_state()
    except Exception as exc:  # surface an unreadable or malformed config file
        st.error(f"Could not read the ntfy settings: {exc}")
    else:
        _render_ntfy_settings(settings, ntfy_state)


# -----------------------------------------------------------------------------
# Recurring tasks
# -----------------------------------------------------------------------------


with st.expander("Recurring tasks", expanded=False):
    """Show the global default for materialized future occurrences.

    Read-only this round, consistent with the ntfy section. The value
    applies to series created from now on; a running series keeps the
    count it was created with and can be resized from the task dialog
    or the API (ADR-033).
    """
    recurrence_cfg = facade.configs.recurrence
    st.markdown(f"**Default future occurrences kept ready:** `{recurrence_cfg.default_materialized_future_count}`")
    st.caption(
        "Edit `recurrence.default_materialized_future_count` in `configs.yaml` under the "
        "`recurrence:` key, or override with "
        "`GENESIS__RECURRENCE__DEFAULT_MATERIALIZED_FUTURE_COUNT`. Changes apply on the "
        "next session and affect new series only; existing series keep their own count."
    )


# -----------------------------------------------------------------------------
# Setup (onboarding wizard)
# -----------------------------------------------------------------------------


def _onboarding_summary() -> str:
    """Return a one-line report of the onboarding state."""
    state = facade.onboarding.state()
    if state.never_run:
        return "Not run for this account."
    if state.status is OnboardingStatus.NOT_STARTED:
        return "Not started."
    if state.status is OnboardingStatus.IN_PROGRESS:
        step = state.current_step
        try:
            number = STEP_ORDER.index(step) + 1 if step else 1
        except ValueError:
            number = 1
        return f"In progress (step {number} of {len(STEP_ORDER)})."
    if state.status is OnboardingStatus.COMPLETED and state.completed_at is not None:
        return f"Completed on {state.completed_at:%Y-%m-%d %H:%M} UTC."
    if state.status is OnboardingStatus.SKIPPED and state.skipped_at is not None:
        return f"Skipped on {state.skipped_at:%Y-%m-%d %H:%M} UTC."
    return "Not run for this account."


def _clear_wizard_session_state() -> None:
    """Drop the wizard's widget state.

    The restart resets the onboarding state; the session state of
    the widgets the wizard owns has to go with it, or the first
    render would show the values from the previous run instead of
    the ones the state file holds.
    """
    for key in [k for k in st.session_state.keys() if str(k).startswith("ob_")]:
        st.session_state.pop(key, None)


with st.expander("Setup", expanded=False):
    st.write(_onboarding_summary())
    if st.button(
        "Run setup again",
        key="settings_onboarding_restart",
        disabled=facade.onboarding.is_pending(),
    ):
        facade.onboarding.restart()
        _clear_wizard_session_state()
        st.switch_page("pages/onboarding.py")
    st.caption(
        "This starts the setup wizard again. It does not change your data: "
        "your profile, projects, tasks, journal entries and contacts stay as "
        "they are."
    )
