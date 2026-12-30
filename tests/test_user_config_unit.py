"""Unit tests for the user configuration document and its patch.

The document is what ``GET /api/v1/user-config`` returns and what
``PATCH /api/v1/user-config`` patches (ADR-037 section 3a). The
patch follows ADR-038's convention P: absent is not patched, an
explicit ``null`` clears, a value sets, an unknown key is a 422.

The tests run against the settings facade, which is the
configuration file's only writer.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest
import yaml

from genesis.configs import Configs, ConfigSource
from genesis.settings.facade import (
    ConfigFieldError,
    SettingsFacade,
)


@pytest.fixture
def config_path(tmp_path: Path) -> Path:
    """A configuration file for one account."""
    path = tmp_path / "genesis" / "alice" / "configs.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")
    return path


@pytest.fixture
def facade(config_path: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> SettingsFacade:
    """The settings facade of one account."""
    monkeypatch.delenv("GENESIS__NTFY__URL", raising=False)
    monkeypatch.delenv("GENESIS__NTFY__TOPIC", raising=False)
    monkeypatch.delenv("GENESIS__RECURRENCE__DEFAULT_MATERIALIZED_FUTURE_COUNT", raising=False)
    monkeypatch.delenv("GENESIS__FOCUS__BACKGROUND_URL", raising=False)
    monkeypatch.delenv("GENESIS__FOCUS__MUSIC_TRACK", raising=False)
    monkeypatch.delenv("GENESIS__FOCUS__POMODORO_MINUTES", raising=False)
    monkeypatch.delenv("GENESIS__FOCUS__SHORT_BREAK_MINUTES", raising=False)
    monkeypatch.delenv("GENESIS__FOCUS__LONG_BREAK_MINUTES", raising=False)
    # The legacy onboarding state file lives under the state home.
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))
    return SettingsFacade(Configs(yaml_path=config_path))


def _raw(config_path: Path) -> dict:
    return yaml.safe_load(config_path.read_text()) or {}


# ---------------------------------------------------------------------------
# The document
# ---------------------------------------------------------------------------


def test_the_document_carries_every_field(facade: SettingsFacade) -> None:
    paths = [field.path for field in facade.user_config().fields]
    assert paths == [
        "ntfy.url",
        "ntfy.topic",
        "recurrence.default_materialized_future_count",
        "game.enabled",
        "onboarding.completed",
        "onboarding.skipped",
        "onboarding.started_at",
        "onboarding.completed_at",
        "onboarding.current_step",
        "onboarding.attempts",
        "focus.pomodoro_minutes",
        "focus.short_break_minutes",
        "focus.long_break_minutes",
        "focus.background_url",
        "focus.music_track",
        "focus.music_autoplay",
        "focus.background_work",
        "focus.music_work",
        "focus.background_learning",
        "focus.music_learning",
        "focus.background_workout",
        "focus.music_workout",
        "focus.background_family",
        "focus.music_family",
        "focus.background_personal",
        "focus.music_personal",
        "focus.background_housework",
        "focus.music_housework",
        "focus.background_break",
        "focus.music_break",
        "focus.background_sleep",
        "focus.music_sleep",
        "focus.background_play",
        "focus.music_play",
        "focus.background_other",
        "focus.music_other",
        "quick_actions.items",
        "session_types.items",
    ]


def test_the_document_carries_every_key_of_the_onboarding_section(
    facade: SettingsFacade,
    config_path: Path,
) -> None:
    """The document and the configuration file agree.

    The onboarding section holds the wizard's own state, and every
    key of it is a field of the document: a key the document does not
    carry is a key the settings page cannot show, and a key the
    document carries that the file does not hold is a key the file
    cannot be patched on.
    """
    config_path.write_text(
        yaml.safe_dump(
            {
                "onboarding": {
                    "completed": False,
                    "skipped": False,
                    "started_at": None,
                    "completed_at": None,
                    "current_step": "tasks",
                    "attempts": 2,
                }
            }
        )
    )

    document = facade.user_config()
    stored = {field.path: field.stored for field in document.fields}

    assert stored["onboarding.current_step"] == "tasks"
    assert stored["onboarding.attempts"] == 2

    step = document.field("onboarding.current_step")
    assert step is not None
    assert step.value == "tasks"
    assert step.source is ConfigSource.YAML
    assert step.clearable is False
    assert step.readonly is True

    attempts = document.field("onboarding.attempts")
    assert attempts is not None
    assert attempts.value == 2
    assert attempts.readonly is True


def test_a_read_only_field_cannot_be_patched(facade: SettingsFacade, config_path: Path) -> None:
    """The wizard's own state is the application's, not the user's."""
    with pytest.raises(ConfigFieldError, match="read-only"):
        facade.patch_config({"onboarding": {"current_step": "tasks"}})
    with pytest.raises(ConfigFieldError, match="read-only"):
        facade.patch_config({"onboarding": {"attempts": 3}})
    assert "onboarding" not in _raw(config_path)


def test_a_default_field_reports_the_default_layer(facade: SettingsFacade) -> None:
    field = facade.user_config().field("recurrence.default_materialized_future_count")
    assert field is not None
    assert field.value == 1
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT


def test_a_stored_field_reports_the_yaml_layer(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"game": {"enabled": False}}))
    field = facade.user_config().field("game.enabled")
    assert field is not None
    assert field.value is False
    assert field.stored is False
    assert field.source is ConfigSource.YAML


def test_the_environment_wins_over_the_file(
    facade: SettingsFacade, config_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config_path.write_text(yaml.safe_dump({"ntfy": {"url": "http://from-file:8092"}}))
    monkeypatch.setenv("GENESIS__NTFY__URL", "http://from-env:8092")
    field = facade.user_config().field("ntfy.url")
    assert field is not None
    assert field.value == "http://from-env:8092"
    assert field.stored == "http://from-file:8092"
    assert field.source is ConfigSource.ENVIRONMENT


def test_the_topic_falls_back_to_the_runtime_default(facade: SettingsFacade) -> None:
    field = facade.user_config().field("ntfy.topic")
    assert field is not None
    assert field.value.startswith("genesis-")
    assert field.source is ConfigSource.DEFAULT


def test_the_onboarding_decision_is_a_field(facade: SettingsFacade) -> None:
    field = facade.user_config().field("onboarding.completed")
    assert field is not None
    assert field.type == "boolean"
    # An account without a decision section predates the wizard and is
    # never interrupted, so the decision counts as made.
    assert field.value is True
    assert field.clearable is False


# ---------------------------------------------------------------------------
# The patch
# ---------------------------------------------------------------------------


def test_a_patch_sets_a_value(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"game": {"enabled": False}})
    assert _raw(config_path)["game"]["enabled"] is False


def test_a_patch_returns_the_new_document(facade: SettingsFacade) -> None:
    document = facade.patch_config({"game": {"enabled": False}})
    field = document.field("game.enabled")
    assert field is not None
    assert field.value is False


def test_an_absent_section_is_untouched(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"ntfy": {"url": "http://p3:8092"}}))
    facade.patch_config({"game": {"enabled": False}})
    assert _raw(config_path)["ntfy"] == {"url": "http://p3:8092"}


def test_a_section_is_merged_not_replaced(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"ntfy": {"url": "http://p3:8092", "topic": "keep"}}))
    facade.patch_config({"ntfy": {"topic": "other"}})
    assert _raw(config_path)["ntfy"] == {"url": "http://p3:8092", "topic": "other"}


def test_an_explicit_null_clears_a_clearable_field(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"ntfy": {"url": "http://p3:8092"}}))
    facade.patch_config({"ntfy": {"url": None}})
    assert "url" not in _raw(config_path)["ntfy"]


def test_a_cleared_field_falls_back_to_the_default(facade: SettingsFacade) -> None:
    facade.patch_config({"game": {"enabled": False}})
    document = facade.patch_config({"game": {"enabled": None}})
    field = document.field("game.enabled")
    assert field is not None
    assert field.value is True
    assert field.source is ConfigSource.DEFAULT


def test_a_null_for_a_field_that_cannot_be_empty_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="cannot be empty"):
        facade.patch_config({"onboarding": {"completed": None}})


def test_an_unknown_section_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="unknown section"):
        facade.patch_config({"nope": {"a": 1}})


def test_an_unknown_key_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="unknown field"):
        facade.patch_config({"ntfy": {"nope": "x"}})


def test_a_wrong_type_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="must be a boolean"):
        facade.patch_config({"game": {"enabled": "yes"}})


def test_an_invalid_ntfy_url_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ValueError):
        facade.patch_config({"ntfy": {"url": "not a url"}})
    assert "ntfy" not in _raw(config_path)


def test_a_rejected_patch_writes_nothing(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ConfigFieldError):
        facade.patch_config({"game": {"enabled": False}, "ntfy": {"nope": 1}})
    assert _raw(config_path) == {}


def test_an_out_of_range_count_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="between 1 and 100"):
        facade.patch_config({"recurrence": {"default_materialized_future_count": 0}})


def test_the_onboarding_decision_can_be_set(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"onboarding": {"completed": True}})
    assert _raw(config_path)["onboarding"]["completed"] is True


def test_the_focus_background_url_defaults_to_no_background(facade: SettingsFacade) -> None:
    """There is no built-in default image: an unset default is the gradient."""
    field = facade.user_config().field("focus.background_url")
    assert field is not None
    assert field.value == ""
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT
    assert field.env_var == "GENESIS__FOCUS__BACKGROUND_URL"
    assert field.clearable is True


def test_the_focus_background_field_offers_the_built_in_images(facade: SettingsFacade) -> None:
    """A background field is a choice: the catalogue travels with it."""
    field = facade.user_config().field("focus.background_url")
    assert field is not None
    assert field.type == "background"
    assert [option.value for option in field.options] == [
        "/backgrounds/default.gif",
        "/backgrounds/deep-work.gif",
        "/backgrounds/reading.gif",
        "/backgrounds/nature.gif",
        "/backgrounds/break.gif",
        "/backgrounds/workout.gif",
        "/backgrounds/night.gif",
        "/backgrounds/housework.gif",
    ]
    assert field.options[0].label == "Default"


def test_a_category_with_an_association_gets_the_apps_own_image(facade: SettingsFacade) -> None:
    """A category the catalogue names uses that image out of the box."""
    field = facade.user_config().field("focus.background_work")
    assert field is not None
    assert field.value == "/backgrounds/deep-work.gif"
    assert field.stored is None
    # The association is the app's own layer.
    assert field.source is ConfigSource.DEFAULT


def test_the_associations_are_the_declared_ones(facade: SettingsFacade) -> None:
    """Every category the catalogue names gets the image it declares."""
    expected = {
        "focus.background_work": "/backgrounds/deep-work.gif",
        "focus.background_learning": "/backgrounds/reading.gif",
        "focus.background_workout": "/backgrounds/workout.gif",
        "focus.background_family": "/backgrounds/break.gif",
        "focus.background_housework": "/backgrounds/housework.gif",
        "focus.background_break": "/backgrounds/break.gif",
        "focus.background_sleep": "/backgrounds/night.gif",
        "focus.background_play": "/backgrounds/nature.gif",
        # Personal and other have no association.
        "focus.background_personal": "",
        "focus.background_other": "",
    }
    document = facade.user_config()
    for path, value in expected.items():
        field = document.field(path)
        assert field is not None
        assert field.value == value, path


def test_a_category_without_an_association_walks_the_chain_to_the_default(facade: SettingsFacade) -> None:
    """A category the catalogue does not name uses the default."""
    facade.patch_config({"focus": {"background_url": "/backgrounds/default.gif"}})

    field = facade.user_config().field("focus.background_personal")
    assert field is not None
    assert field.value == "/backgrounds/default.gif"
    assert field.stored is None
    # The layer is the layer the default's value came from.
    assert field.source is ConfigSource.YAML


def test_an_association_wins_over_the_default(facade: SettingsFacade) -> None:
    """The association sits above the default in the chain."""
    facade.patch_config({"focus": {"background_url": "/backgrounds/default.gif"}})

    field = facade.user_config().field("focus.background_work")
    assert field is not None
    assert field.value == "/backgrounds/deep-work.gif"
    assert field.source is ConfigSource.DEFAULT


def test_a_category_background_of_its_own_wins(facade: SettingsFacade, config_path: Path) -> None:
    """A stored value beats the category's association."""
    facade.patch_config(
        {
            "focus": {
                "background_url": "/backgrounds/default.gif",
                "background_work": "/backgrounds/night.gif",
            }
        }
    )

    field = facade.user_config().field("focus.background_work")
    assert field is not None
    assert field.value == "/backgrounds/night.gif"
    assert field.stored == "/backgrounds/night.gif"
    assert field.source is ConfigSource.YAML
    assert _raw(config_path)["focus"]["background_work"] == "/backgrounds/night.gif"


def test_an_empty_category_background_counts_as_unset(facade: SettingsFacade, config_path: Path) -> None:
    """An empty value in a layer is unset, so the chain walks on."""
    config_path.write_text(
        yaml.safe_dump(
            {
                "focus": {
                    "background_url": "/backgrounds/default.gif",
                    "background_work": "",
                }
            }
        )
    )

    field = facade.user_config().field("focus.background_work")
    assert field is not None
    # The chain walks on to the association.
    assert field.value == "/backgrounds/deep-work.gif"
    assert field.stored == ""
    assert field.source is ConfigSource.DEFAULT


def test_the_focus_background_url_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"focus": {"background_url": "https://picsum.photos/2560/1440"}})
    assert _raw(config_path)["focus"]["background_url"] == "https://picsum.photos/2560/1440"

    document = facade.patch_config({"focus": {"background_url": None}})
    assert "background_url" not in _raw(config_path)["focus"]
    field = document.field("focus.background_url")
    assert field is not None
    # Clearing drops back to no background at all: the gradient.
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_the_focus_background_url_environment_override(
    facade: SettingsFacade, config_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config_path.write_text(yaml.safe_dump({"focus": {"background_url": "https://from-file.example/wall.gif"}}))
    monkeypatch.setenv("GENESIS__FOCUS__BACKGROUND_URL", "https://from-env.example/wall.gif")
    field = facade.user_config().field("focus.background_url")
    assert field is not None
    assert field.value == "https://from-env.example/wall.gif"
    assert field.stored == "https://from-file.example/wall.gif"
    assert field.source is ConfigSource.ENVIRONMENT


def test_an_empty_environment_override_counts_as_unset(
    facade: SettingsFacade, config_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An empty value in a layer is unset, so the chain walks on.

    The operator who writes ``GENESIS__FOCUS__BACKGROUND_URL=`` in a
    compose file wants no override, not an empty image.
    """
    config_path.write_text(yaml.safe_dump({"focus": {"background_url": "/backgrounds/default.gif"}}))
    monkeypatch.setenv("GENESIS__FOCUS__BACKGROUND_URL", "")

    field = facade.user_config().field("focus.background_url")
    assert field is not None
    assert field.value == "/backgrounds/default.gif"
    assert field.source is ConfigSource.YAML


def test_the_environment_override_reaches_a_category_without_an_association(
    facade: SettingsFacade, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The category falls back to the default, and reports its layer."""
    monkeypatch.setenv("GENESIS__FOCUS__BACKGROUND_URL", "https://from-env.example/wall.gif")

    field = facade.user_config().field("focus.background_personal")
    assert field is not None
    assert field.value == "https://from-env.example/wall.gif"
    assert field.source is ConfigSource.ENVIRONMENT


def test_an_association_wins_over_the_environment_override(
    facade: SettingsFacade, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The association sits above the default, the environment included."""
    monkeypatch.setenv("GENESIS__FOCUS__BACKGROUND_URL", "https://from-env.example/wall.gif")

    field = facade.user_config().field("focus.background_work")
    assert field is not None
    assert field.value == "/backgrounds/deep-work.gif"
    assert field.source is ConfigSource.DEFAULT


def test_an_app_relative_background_is_accepted(facade: SettingsFacade, config_path: Path) -> None:
    """One of the app's own images is a value like any other."""
    facade.patch_config({"focus": {"background_work": "/backgrounds/deep-work.gif"}})

    assert _raw(config_path)["focus"]["background_work"] == "/backgrounds/deep-work.gif"
    field = facade.user_config().field("focus.background_work")
    assert field is not None
    assert field.value == "/backgrounds/deep-work.gif"


def test_an_invalid_focus_background_url_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    for bad in (
        "not a url",
        "ftp://p3/wall.gif",
        "https://no-whitespace.example/a b.gif",
        "//elsewhere.example/wall.gif",
        "/backgrounds/../../etc/passwd",
    ):
        with pytest.raises(ConfigFieldError):
            facade.patch_config({"focus": {"background_url": bad}})
    assert "focus" not in _raw(config_path)


def test_an_invalid_category_background_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ConfigFieldError):
        facade.patch_config({"focus": {"background_work": "not a url"}})
    assert "focus" not in _raw(config_path)


# ---------------------------------------------------------------------------
# The focus music (ADR-049)
# ---------------------------------------------------------------------------


def test_the_focus_music_track_defaults_to_silence(facade: SettingsFacade) -> None:
    """There is no built-in default track: an unset track is silence."""
    field = facade.user_config().field("focus.music_track")
    assert field is not None
    assert field.type == "music"
    assert field.value == ""
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT
    assert field.env_var == "GENESIS__FOCUS__MUSIC_TRACK"
    assert field.clearable is True


def test_the_focus_music_field_offers_the_built_in_tracks(facade: SettingsFacade) -> None:
    """A music field is a choice: the catalogue travels with it."""
    field = facade.user_config().field("focus.music_track")
    assert field is not None
    assert [option.value for option in field.options] == [
        "/music/focus-flow.mp3",
        "/music/deep-rain.mp3",
        "/music/night-hum.mp3",
        "",
    ]
    assert [option.label for option in field.options] == [
        "Focus Flow",
        "Deep Rain",
        "Night Hum",
        "None (silent)",
    ]


def test_the_focus_music_track_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"focus": {"music_track": "/music/night-hum.mp3"}})
    assert _raw(config_path)["focus"]["music_track"] == "/music/night-hum.mp3"

    document = facade.patch_config({"focus": {"music_track": None}})
    assert "music_track" not in _raw(config_path)["focus"]
    field = document.field("focus.music_track")
    assert field is not None
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_a_stored_focus_music_track_reports_the_yaml_layer(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"focus": {"music_track": "/music/deep-rain.mp3"}}))

    field = facade.user_config().field("focus.music_track")
    assert field is not None
    assert field.value == "/music/deep-rain.mp3"
    assert field.stored == "/music/deep-rain.mp3"
    assert field.source is ConfigSource.YAML


def test_an_empty_focus_music_track_counts_as_unset(facade: SettingsFacade, config_path: Path) -> None:
    """An empty value in a layer is unset: the account has no track."""
    config_path.write_text(yaml.safe_dump({"focus": {"music_track": ""}}))

    field = facade.user_config().field("focus.music_track")
    assert field is not None
    assert field.value == ""
    assert field.stored == ""
    assert field.source is ConfigSource.DEFAULT


def test_the_focus_music_track_environment_override(
    facade: SettingsFacade, config_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config_path.write_text(yaml.safe_dump({"focus": {"music_track": "/music/deep-rain.mp3"}}))
    monkeypatch.setenv("GENESIS__FOCUS__MUSIC_TRACK", "/music/focus-flow.mp3")

    field = facade.user_config().field("focus.music_track")
    assert field is not None
    assert field.value == "/music/focus-flow.mp3"
    assert field.stored == "/music/deep-rain.mp3"
    assert field.source is ConfigSource.ENVIRONMENT


def test_a_remote_focus_music_track_is_accepted(facade: SettingsFacade, config_path: Path) -> None:
    """The value shape accepts a URL, so a later source needs no new shape."""
    facade.patch_config({"focus": {"music_track": "https://example.com/night-hum.mp3"}})

    assert _raw(config_path)["focus"]["music_track"] == "https://example.com/night-hum.mp3"


def test_an_invalid_focus_music_track_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    for bad in (
        "not a url",
        "ftp://p3/track.mp3",
        "https://no-whitespace.example/a b.mp3",
        "//elsewhere.example/track.mp3",
        "/music/../../etc/passwd",
    ):
        with pytest.raises(ConfigFieldError):
            facade.patch_config({"focus": {"music_track": bad}})
    assert "focus" not in _raw(config_path)


def test_a_category_music_track_defaults_to_the_default_track(facade: SettingsFacade) -> None:
    """A category with no track of its own plays the default one."""
    facade.patch_config({"focus": {"music_track": "/music/night-hum.mp3"}})

    field = facade.user_config().field("focus.music_work")
    assert field is not None
    assert field.type == "music"
    assert field.value == "/music/night-hum.mp3"
    assert field.stored is None
    # The layer is the layer the default's value came from.
    assert field.source is ConfigSource.YAML


def test_a_category_music_track_wins_over_the_default(facade: SettingsFacade) -> None:
    """A category's own track sits above the default in the chain."""
    facade.patch_config(
        {
            "focus": {
                "music_track": "/music/night-hum.mp3",
                "music_work": "/music/deep-rain.mp3",
            }
        }
    )

    field = facade.user_config().field("focus.music_work")
    assert field is not None
    assert field.value == "/music/deep-rain.mp3"
    assert field.stored == "/music/deep-rain.mp3"
    assert field.source is ConfigSource.YAML
    assert _raw(facade.config_path)["focus"]["music_work"] == "/music/deep-rain.mp3"


def test_a_category_music_track_is_silent_without_a_default(facade: SettingsFacade) -> None:
    """No track of its own and no default: the overlay is silent."""
    field = facade.user_config().field("focus.music_work")
    assert field is not None
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_an_empty_category_music_track_counts_as_unset(facade: SettingsFacade, config_path: Path) -> None:
    """An empty value in a layer is unset, so the chain walks on."""
    config_path.write_text(
        yaml.safe_dump(
            {
                "focus": {
                    "music_track": "/music/night-hum.mp3",
                    "music_work": "",
                }
            }
        )
    )

    field = facade.user_config().field("focus.music_work")
    assert field is not None
    assert field.value == "/music/night-hum.mp3"
    assert field.stored == ""
    assert field.source is ConfigSource.YAML


def test_a_category_music_field_offers_the_default_track(facade: SettingsFacade) -> None:
    """The unset choice of a category's own track is the default one."""
    field = facade.user_config().field("focus.music_work")
    assert field is not None
    assert [option.value for option in field.options] == [
        "/music/focus-flow.mp3",
        "/music/deep-rain.mp3",
        "/music/night-hum.mp3",
        "",
    ]
    assert field.options[-1].label == "Use the default track"


def test_a_category_music_track_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"focus": {"music_work": "/music/focus-flow.mp3"}})
    assert _raw(config_path)["focus"]["music_work"] == "/music/focus-flow.mp3"

    document = facade.patch_config({"focus": {"music_work": None}})
    assert "music_work" not in _raw(config_path)["focus"]
    field = document.field("focus.music_work")
    assert field is not None
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_an_invalid_category_music_track_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ConfigFieldError):
        facade.patch_config({"focus": {"music_work": "not a url"}})
    assert "focus" not in _raw(config_path)


def test_the_music_autoplay_is_on_by_default(facade: SettingsFacade) -> None:
    """The music starts by itself: an account that has said nothing has it on."""
    field = facade.user_config().field("focus.music_autoplay")
    assert field is not None
    assert field.type == "boolean"
    assert field.value is True
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT
    assert field.clearable is True


def test_the_music_autoplay_is_turned_off(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"focus": {"music_autoplay": False}})

    field = facade.user_config().field("focus.music_autoplay")
    assert field is not None
    assert field.value is False
    assert field.stored is False
    assert field.source is ConfigSource.YAML
    assert _raw(config_path)["focus"]["music_autoplay"] is False


def test_a_cleared_music_autoplay_falls_back_to_on(facade: SettingsFacade) -> None:
    facade.patch_config({"focus": {"music_autoplay": False}})
    document = facade.patch_config({"focus": {"music_autoplay": None}})

    field = document.field("focus.music_autoplay")
    assert field is not None
    assert field.value is True
    assert field.source is ConfigSource.DEFAULT


def test_a_wrong_music_autoplay_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ConfigFieldError, match="must be a boolean"):
        facade.patch_config({"focus": {"music_autoplay": "yes"}})
    assert "focus" not in _raw(config_path)


# ---------------------------------------------------------------------------
# The focus durations
# ---------------------------------------------------------------------------


def test_the_focus_durations_default_to_the_built_in_lengths(facade: SettingsFacade) -> None:
    """The app ships with a pomodoro, a short break and a long break."""
    document = facade.user_config()
    for path, value in (
        ("focus.pomodoro_minutes", 25),
        ("focus.short_break_minutes", 5),
        ("focus.long_break_minutes", 15),
    ):
        field = document.field(path)
        assert field is not None
        assert field.type == "integer"
        assert field.value == value
        assert field.stored is None
        assert field.source is ConfigSource.DEFAULT
        assert field.clearable is True


def test_the_focus_durations_carry_their_environment_variable(facade: SettingsFacade) -> None:
    """Each duration has an override of its own, the way the section does."""
    document = facade.user_config()
    pomodoro = document.field("focus.pomodoro_minutes")
    short_break = document.field("focus.short_break_minutes")
    long_break = document.field("focus.long_break_minutes")
    assert pomodoro is not None
    assert short_break is not None
    assert long_break is not None
    assert pomodoro.env_var == "GENESIS__FOCUS__POMODORO_MINUTES"
    assert short_break.env_var == "GENESIS__FOCUS__SHORT_BREAK_MINUTES"
    assert long_break.env_var == "GENESIS__FOCUS__LONG_BREAK_MINUTES"


def test_a_stored_focus_duration_reports_the_yaml_layer(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"focus": {"pomodoro_minutes": 40}}))

    field = facade.user_config().field("focus.pomodoro_minutes")
    assert field is not None
    assert field.value == 40
    assert field.stored == 40
    assert field.source is ConfigSource.YAML


def test_the_environment_wins_over_the_file_for_a_focus_duration(
    facade: SettingsFacade, config_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    config_path.write_text(yaml.safe_dump({"focus": {"pomodoro_minutes": 40}}))
    monkeypatch.setenv("GENESIS__FOCUS__POMODORO_MINUTES", "50")

    field = facade.user_config().field("focus.pomodoro_minutes")
    assert field is not None
    assert field.value == 50
    assert field.stored == 40
    assert field.source is ConfigSource.ENVIRONMENT


def test_a_focus_duration_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"focus": {"pomodoro_minutes": 40}})
    assert _raw(config_path)["focus"]["pomodoro_minutes"] == 40

    document = facade.patch_config({"focus": {"pomodoro_minutes": None}})
    assert "pomodoro_minutes" not in _raw(config_path)["focus"]
    field = document.field("focus.pomodoro_minutes")
    assert field is not None
    # The cleared value falls back to the built-in length.
    assert field.value == 25
    assert field.source is ConfigSource.DEFAULT


def test_an_out_of_range_focus_duration_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    for bad in (0, -5, 241):
        with pytest.raises(ConfigFieldError, match="between 1 and 240"):
            facade.patch_config({"focus": {"pomodoro_minutes": bad}})
    assert "focus" not in _raw(config_path)


def test_a_non_integer_focus_duration_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="must be an integer"):
        facade.patch_config({"focus": {"short_break_minutes": "twenty"}})


def test_a_stored_focus_duration_that_is_not_a_length_counts_as_unset(
    facade: SettingsFacade, config_path: Path
) -> None:
    """A value a session cannot have is unset, so the chain walks on."""
    config_path.write_text(yaml.safe_dump({"focus": {"pomodoro_minutes": 0, "long_break_minutes": "twenty"}}))

    document = facade.user_config()
    pomodoro = document.field("focus.pomodoro_minutes")
    assert pomodoro is not None
    assert pomodoro.value == 25
    assert pomodoro.source is ConfigSource.DEFAULT
    long_break = document.field("focus.long_break_minutes")
    assert long_break is not None
    assert long_break.value == 15
    assert long_break.source is ConfigSource.DEFAULT


# ---------------------------------------------------------------------------
# The quick action list
# ---------------------------------------------------------------------------


def test_the_quick_action_list_defaults_to_the_apps_own_list(facade: SettingsFacade) -> None:
    """An account that has said nothing keeps the app's own list."""
    field = facade.user_config().field("quick_actions.items")
    assert field is not None
    assert field.type == "string"
    assert field.value == ""
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT
    assert field.env_var is None
    assert field.clearable is True


def test_a_stored_quick_action_list_reports_the_yaml_layer(facade: SettingsFacade, config_path: Path) -> None:
    config_path.write_text(yaml.safe_dump({"quick_actions": {"items": "add-task,work"}}))

    field = facade.user_config().field("quick_actions.items")
    assert field is not None
    assert field.value == "add-task,work"
    assert field.stored == "add-task,work"
    assert field.source is ConfigSource.YAML


def test_a_quick_action_list_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    facade.patch_config({"quick_actions": {"items": "add-task,new-journal"}})
    assert _raw(config_path)["quick_actions"]["items"] == "add-task,new-journal"

    document = facade.patch_config({"quick_actions": {"items": None}})
    assert "items" not in _raw(config_path)["quick_actions"]
    field = document.field("quick_actions.items")
    assert field is not None
    # The cleared list falls back to the app's own list.
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_an_empty_quick_action_list_is_an_empty_selection(facade: SettingsFacade, config_path: Path) -> None:
    """An empty list is a choice: no actions at all."""
    document = facade.patch_config({"quick_actions": {"items": ""}})

    field = document.field("quick_actions.items")
    assert field is not None
    assert field.value == ""
    assert field.stored == ""
    assert field.source is ConfigSource.YAML


def test_a_quick_action_list_that_is_too_long_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    too_long = ",".join(f"item-{index}" for index in range(8))
    with pytest.raises(ConfigFieldError, match="at most 7 items"):
        facade.patch_config({"quick_actions": {"items": too_long}})
    assert "quick_actions" not in _raw(config_path)


def test_a_quick_action_list_with_a_bad_item_is_rejected(facade: SettingsFacade) -> None:
    for bad in ("add-task,,work", "add-task,work,", "add task", "Add-Task", "add.task", "session:work session:play"):
        with pytest.raises(ConfigFieldError):
            facade.patch_config({"quick_actions": {"items": bad}})


def test_a_quick_action_token_with_a_colon_is_accepted(facade: SettingsFacade, config_path: Path) -> None:
    """The token grammar: kind or kind:ref (ADR-057).

    The colon is the one character the pattern widened by: the
    backend checks the shape of the token, not its meaning.
    """
    facade.patch_config({"quick_actions": {"items": "task,journal:daily,session:work,session:custom-reading-books"}})
    assert _raw(config_path)["quick_actions"]["items"] == (
        "task,journal:daily,session:work,session:custom-reading-books"
    )


def test_a_quick_action_list_that_is_not_a_string_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="must be a string"):
        facade.patch_config({"quick_actions": {"items": ["add-task"]}})


# ---------------------------------------------------------------------------
# The session types (ADR-056)
# ---------------------------------------------------------------------------


def test_the_session_types_field_defaults_to_unset(facade: SettingsFacade) -> None:
    """An account that has said nothing holds no types of its own."""
    field = facade.user_config().field("session_types.items")
    assert field is not None
    assert field.type == "string"
    assert field.value == ""
    assert field.stored is None
    assert field.source is ConfigSource.DEFAULT
    assert field.env_var is None
    assert field.clearable is True


def test_a_valid_session_types_blob_is_stored_and_read_back(facade: SettingsFacade, config_path: Path) -> None:
    item = {
        "id": "custom-reading-books",
        "label": "Reading books",
        "mode": "countdown",
        "duration_minutes": 30,
        "category": "learning",
        "icon": "book-open",
    }
    # The blob arrives with the spacing json.dumps uses; the file
    # holds the canonical (compact) form.
    blob = json.dumps([item])
    canonical = json.dumps([item], separators=(",", ":"))
    document = facade.patch_config({"session_types": {"items": blob}})

    assert _raw(config_path)["session_types"]["items"] == canonical
    field = document.field("session_types.items")
    assert field is not None
    assert json.loads(str(field.value)) == [item]
    assert field.source is ConfigSource.YAML


def test_an_empty_session_types_list_is_valid(facade: SettingsFacade) -> None:
    """An empty list is a choice: no types of the account's own yet."""
    document = facade.patch_config({"session_types": {"items": "[]"}})

    field = document.field("session_types.items")
    assert field is not None
    assert field.value == "[]"
    assert field.stored == "[]"
    assert field.source is ConfigSource.YAML


def test_a_session_types_blob_that_is_not_json_is_rejected(facade: SettingsFacade, config_path: Path) -> None:
    with pytest.raises(ConfigFieldError, match="JSON array"):
        facade.patch_config({"session_types": {"items": "not json"}})
    assert "session_types" not in _raw(config_path)


def test_a_session_types_blob_that_is_not_a_list_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="JSON array"):
        facade.patch_config({"session_types": {"items": '{"id": "custom-reading"}'}})


def test_a_session_type_with_a_bad_shape_is_rejected(facade: SettingsFacade) -> None:
    """Every refusal the validator owns, one item at a time."""
    base = {
        "id": "custom-reading-books",
        "label": "Reading books",
        "mode": "countdown",
        "duration_minutes": 30,
        "category": "learning",
        "icon": "book-open",
    }
    bad_items = [
        # A missing required field.
        {key: value for key, value in base.items() if key != "label"},
        # A key outside the six.
        {**base, "open_ended": False},
        # A bad mode.
        {**base, "mode": "timer"},
        # A count-up carries no duration.
        {**base, "mode": "countup"},
        # A duration that is not a positive whole number of minutes.
        {**base, "duration_minutes": 0},
        {**base, "duration_minutes": 241},
        {**base, "duration_minutes": "30"},
        {**base, "duration_minutes": None},
        # An unknown category.
        {**base, "category": "cooking"},
        # An id outside the shape.
        {**base, "id": "Reading Books"},
        # An id that is not the account's own.
        {**base, "id": "work"},
        # An icon name outside the shape.
        {**base, "icon": "Book Open"},
        # An empty label.
        {**base, "label": "   "},
        # A label that is too long.
        {**base, "label": "x" * 65},
        # An item that is not an object.
        "custom-reading-books",
    ]
    for item in bad_items:
        blob = json.dumps([item])
        with pytest.raises(ConfigFieldError):
            facade.patch_config({"session_types": {"items": blob}})


def test_session_types_with_duplicate_ids_are_rejected(facade: SettingsFacade) -> None:
    item = {
        "id": "custom-reading-books",
        "label": "Reading books",
        "mode": "countdown",
        "duration_minutes": 30,
        "category": "learning",
        "icon": "book-open",
    }
    blob = json.dumps([item, item])
    with pytest.raises(ConfigFieldError, match="duplicate ids"):
        facade.patch_config({"session_types": {"items": blob}})


def test_more_than_twenty_session_types_are_rejected(facade: SettingsFacade, config_path: Path) -> None:
    items = [
        {
            "id": f"custom-type-{index}",
            "label": f"Type {index}",
            "mode": "countdown",
            "duration_minutes": 10,
            "category": "personal",
            "icon": "timer",
        }
        for index in range(21)
    ]
    with pytest.raises(ConfigFieldError, match="at most 20 types"):
        facade.patch_config({"session_types": {"items": json.dumps(items)}})
    assert "session_types" not in _raw(config_path)


def test_a_session_types_field_is_set_and_cleared(facade: SettingsFacade, config_path: Path) -> None:
    item = {
        "id": "custom-speaking",
        "label": "Speaking",
        "mode": "countup",
        "duration_minutes": None,
        "category": "personal",
        "icon": "mic",
    }
    canonical = json.dumps([item], separators=(",", ":"))
    facade.patch_config({"session_types": {"items": json.dumps([item])}})
    assert _raw(config_path)["session_types"]["items"] == canonical

    document = facade.patch_config({"session_types": {"items": None}})
    assert "items" not in _raw(config_path)["session_types"]
    field = document.field("session_types.items")
    assert field is not None
    assert field.value == ""
    assert field.source is ConfigSource.DEFAULT


def test_a_session_types_field_that_is_not_a_string_is_rejected(facade: SettingsFacade) -> None:
    with pytest.raises(ConfigFieldError, match="must be a string"):
        facade.patch_config({"session_types": {"items": [{"id": "custom-reading"}]}})


# ---------------------------------------------------------------------------
# The onboarding seeding
# ---------------------------------------------------------------------------


def test_a_pending_legacy_state_file_seeds_the_configuration(
    facade: SettingsFacade, config_path: Path, tmp_path: Path
) -> None:
    """A legacy wizard in progress seeds the configuration once."""
    from genesis.onboarding import (
        STATE_FILENAME,
        OnboardingState,
        OnboardingStatus,
        write_state,
    )

    state_path = tmp_path / "state" / "genesis" / "alice" / STATE_FILENAME
    write_state(state_path, OnboardingState(status=OnboardingStatus.NOT_STARTED))

    document = facade.user_config()
    field = document.field("onboarding.completed")
    assert field is not None
    assert field.value is False
    assert "onboarding" in _raw(config_path)


def test_an_account_without_a_section_is_never_interrupted(facade: SettingsFacade, config_path: Path) -> None:
    document = facade.user_config()
    field = document.field("onboarding.completed")
    assert field is not None
    assert field.value is True
    # Nothing was written: the account keeps its file untouched.
    assert "onboarding" not in _raw(config_path)


def test_the_environment_override_of_the_session_settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """``GENESIS__SESSION__SECURE_COOKIE`` turns the Secure flag on."""
    from genesis.configs import load_session_config

    assert load_session_config().secure_cookie is False

    monkeypatch.setenv("GENESIS__SESSION__SECURE_COOKIE", "true")
    assert load_session_config().secure_cookie is True

    monkeypatch.setenv("GENESIS__SESSION__ALLOWED_ORIGINS", "http://a.example, http://b.example")
    origins = load_session_config().allowed_origins
    assert origins == ["http://a.example", "http://b.example"]


def test_the_session_settings_come_from_the_file_too(tmp_path: Path) -> None:
    from genesis.configs import load_session_config

    path = tmp_path / "configs.yaml"
    path.write_text(yaml.safe_dump({"session": {"secure_cookie": True}}))
    assert load_session_config(path).secure_cookie is True


def test_the_configuration_is_loaded_without_the_environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The session settings are a deployment setting, not a per-user one."""
    monkeypatch.delenv("GENESIS__SESSION__SECURE_COOKIE", raising=False)
    monkeypatch.delenv("GENESIS__SESSION__ALLOWED_ORIGINS", raising=False)
    path = tmp_path / "configs.yaml"
    path.write_text(yaml.safe_dump({"session": {"secure_cookie": True}}))
    configs = Configs(yaml_path=path)
    assert configs.session.secure_cookie is True
    assert configs.session.allowed_origins == []


def test_the_config_loader_keeps_the_environment_out_of_the_file(tmp_path: Path) -> None:
    """The environment override never lands in the configuration file."""
    path = tmp_path / "configs.yaml"
    path.write_text("")
    os.environ["GENESIS__SESSION__SECURE_COOKIE"] = "true"
    try:
        configs = Configs(yaml_path=path)
        assert configs.session.secure_cookie is True
    finally:
        del os.environ["GENESIS__SESSION__SECURE_COOKIE"]
    assert "session" not in _raw(path)
