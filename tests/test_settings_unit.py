"""Unit tests for ``genesis.settings`` and the ntfy layer resolution.

Covers:

- ``resolve_ntfy_layers``: the layer of every value (environment
  variable over YAML over built-in default), an empty environment
  variable counting as unset, and an unset topic reporting the
  default layer.
- ``SettingsFacade.set_ntfy_url`` / ``set_ntfy_topic``: the value
  lands in ``configs.yaml``, the other keys of the file survive, the
  file is created when it is missing, and a failed write leaves the
  file untouched.
- The validation: an invalid URL or topic is rejected and the file
  is left alone.
- The state after a save: the new effective values and the YAML
  layer, including when an environment variable keeps winning.
- ``Facade.notify``: the notification target is resolved from the
  file on every access, so a change is picked up by a Facade that
  was built before the change.

ADR-035.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
import yaml

from genesis.configs import (
    DEFAULT_NTFY_URL,
    NTFY_TOPIC_ENV_VAR,
    NTFY_URL_ENV_VAR,
    ConfigSource,
    read_config_yaml,
    resolve_ntfy_layers,
)
from genesis.core.facade import Facade

# -----------------------------------------------------------------------------
# Fixtures
# -----------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _clear_ntfy_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep the developer's own environment out of the resolution."""
    monkeypatch.delenv(NTFY_URL_ENV_VAR, raising=False)
    monkeypatch.delenv(NTFY_TOPIC_ENV_VAR, raising=False)


@pytest.fixture
def config_path(tmp_path: Path) -> Path:
    """An empty per-user configs.yaml for the "alice" account."""
    path = tmp_path / "config" / "genesis" / "alice" / "configs.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")
    return path


def _read(path: Path) -> dict:
    """Return the parsed contents of a configs.yaml file."""
    return yaml.safe_load(path.read_text()) or {}


# -----------------------------------------------------------------------------
# resolve_ntfy_layers
# -----------------------------------------------------------------------------


class TestResolveNtfyLayers:
    def test_environment_variable_wins_over_yaml(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv(NTFY_URL_ENV_VAR, "http://env:8092")
        monkeypatch.setenv(NTFY_TOPIC_ENV_VAR, "env-topic")
        layers = resolve_ntfy_layers({"ntfy": {"url": "http://yaml:8092", "topic": "yaml-topic"}})
        assert layers.url == "http://env:8092"
        assert layers.url_source == ConfigSource.ENVIRONMENT
        assert layers.topic == "env-topic"
        assert layers.topic_source == ConfigSource.ENVIRONMENT

    def test_yaml_wins_over_the_default(self) -> None:
        layers = resolve_ntfy_layers({"ntfy": {"url": "http://yaml:8092", "topic": "yaml-topic"}})
        assert layers.url == "http://yaml:8092"
        assert layers.url_source == ConfigSource.YAML
        assert layers.topic == "yaml-topic"
        assert layers.topic_source == ConfigSource.YAML

    def test_default_when_nothing_is_set(self) -> None:
        layers = resolve_ntfy_layers({})
        assert layers.url == DEFAULT_NTFY_URL
        assert layers.url_source == ConfigSource.DEFAULT
        assert layers.topic == ""
        assert layers.topic_source == ConfigSource.DEFAULT

    def test_empty_environment_variable_counts_as_unset(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv(NTFY_URL_ENV_VAR, "")
        monkeypatch.setenv(NTFY_TOPIC_ENV_VAR, "")
        layers = resolve_ntfy_layers({"ntfy": {"url": "http://yaml:8092", "topic": "yaml-topic"}})
        assert layers.url == "http://yaml:8092"
        assert layers.url_source == ConfigSource.YAML
        assert layers.topic == "yaml-topic"
        assert layers.topic_source == ConfigSource.YAML

    def test_trailing_slash_is_stripped(self) -> None:
        layers = resolve_ntfy_layers({"ntfy": {"url": "http://yaml:8092/"}})
        assert layers.url == "http://yaml:8092"

    def test_empty_topic_falls_back_to_the_default_layer(self) -> None:
        layers = resolve_ntfy_layers({"ntfy": {"url": "http://yaml:8092", "topic": ""}})
        assert layers.topic == ""
        assert layers.topic_source == ConfigSource.DEFAULT


# -----------------------------------------------------------------------------
# read_config_yaml
# -----------------------------------------------------------------------------


class TestReadConfigYaml:
    def test_a_missing_file_reads_as_an_empty_mapping(self, tmp_path: Path) -> None:
        assert read_config_yaml(tmp_path / "configs.yaml") == {}

    def test_a_malformed_file_raises(self, tmp_path: Path) -> None:
        path = tmp_path / "configs.yaml"
        path.write_text("ntfy: [unclosed\n")
        with pytest.raises(ValueError):
            read_config_yaml(path)

    def test_a_file_that_is_not_a_mapping_raises(self, tmp_path: Path) -> None:
        path = tmp_path / "configs.yaml"
        path.write_text("- one\n- two\n")
        with pytest.raises(ValueError):
            read_config_yaml(path)


# -----------------------------------------------------------------------------
# SettingsFacade: reading and writing
# -----------------------------------------------------------------------------


class TestSettingsFacade:
    def test_state_reports_the_default_layer(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        state = facade.settings.ntfy_state()
        assert state.url == DEFAULT_NTFY_URL
        assert state.url_source == ConfigSource.DEFAULT
        assert state.topic == state.default_topic
        assert state.topic_source == ConfigSource.DEFAULT
        assert state.stored_topic == ""
        assert state.config_path == config_path

    def test_set_url_writes_the_value_to_the_file(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        state = facade.settings.set_ntfy_url("http://ntfy.local:8092")
        assert state.url == "http://ntfy.local:8092"
        assert state.url_source == ConfigSource.YAML
        assert _read(config_path)["ntfy"]["url"] == "http://ntfy.local:8092"

    def test_set_topic_writes_the_value_to_the_file(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        state = facade.settings.set_ntfy_topic("pinned-topic")
        assert state.topic == "pinned-topic"
        assert state.topic_source == ConfigSource.YAML
        assert state.stored_topic == "pinned-topic"
        assert _read(config_path)["ntfy"]["topic"] == "pinned-topic"

    def test_other_keys_of_the_file_survive(self, config_path: Path) -> None:
        config_path.write_text(yaml.safe_dump({"dav": {"host": "dav.local"}, "unknown": {"a": 1}}))
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("pinned-topic")
        raw = _read(config_path)
        assert raw["dav"] == {"host": "dav.local"}
        assert raw["unknown"] == {"a": 1}
        assert raw["ntfy"] == {"topic": "pinned-topic"}

    def test_setting_the_url_leaves_the_topic_alone(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("pinned-topic")
        facade.settings.set_ntfy_url("http://ntfy.local:8092")
        assert _read(config_path)["ntfy"] == {
            "topic": "pinned-topic",
            "url": "http://ntfy.local:8092",
        }

    def test_setting_the_topic_leaves_the_url_alone(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_url("http://ntfy.local:8092")
        facade.settings.set_ntfy_topic("pinned-topic")
        assert _read(config_path)["ntfy"] == {
            "url": "http://ntfy.local:8092",
            "topic": "pinned-topic",
        }

    def test_the_file_is_created_when_it_is_missing(self, tmp_path: Path) -> None:
        path = tmp_path / "config" / "genesis" / "alice" / "configs.yaml"
        facade = Facade(path, ensure_server=False)
        facade.settings.set_ntfy_topic("pinned-topic")
        assert path.exists()
        assert _read(path)["ntfy"]["topic"] == "pinned-topic"

    def test_a_failed_write_leaves_the_file_untouched(self, config_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("first-topic")
        original = config_path.read_text()

        def _boom(src: str, dst: str) -> None:
            raise OSError("disk full")

        monkeypatch.setattr(os, "replace", _boom)
        with pytest.raises(OSError):
            facade.settings.set_ntfy_topic("second-topic")

        assert config_path.read_text() == original
        # The temp file of the failed write is cleaned up.
        assert [entry.name for entry in config_path.parent.iterdir()] == ["configs.yaml"]


# -----------------------------------------------------------------------------
# Validation
# -----------------------------------------------------------------------------


class TestValidation:
    @pytest.mark.parametrize(
        "url",
        [
            "",
            "   ",
            "p3:8092",
            "ftp://ntfy.local",
            "not a url",
            "http://",
            "http://ntfy.local:not-a-port",
        ],
    )
    def test_invalid_url_is_rejected(self, config_path: Path, url: str) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_url("http://old:8092")
        before = config_path.read_text()
        with pytest.raises(ValueError):
            facade.settings.set_ntfy_url(url)
        assert config_path.read_text() == before

    @pytest.mark.parametrize(
        "topic",
        [
            "",
            "   ",
            "a b",
            "a/b",
            "topic!",
            "x" * 65,
        ],
    )
    def test_invalid_topic_is_rejected(self, config_path: Path, topic: str) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("old-topic")
        before = config_path.read_text()
        with pytest.raises(ValueError):
            facade.settings.set_ntfy_topic(topic)
        assert config_path.read_text() == before

    def test_a_topic_of_the_maximum_length_is_accepted(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        topic = "x" * 64
        assert facade.settings.set_ntfy_topic(topic).topic == topic

    def test_a_url_with_a_trailing_slash_is_normalised(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        assert facade.settings.set_ntfy_url("http://ntfy.local:8092/").url == "http://ntfy.local:8092"


# -----------------------------------------------------------------------------
# The environment variable still wins
# -----------------------------------------------------------------------------


class TestEnvironmentVariableWins:
    def test_the_env_var_masks_the_stored_topic(self, config_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("pinned-topic")
        monkeypatch.setenv(NTFY_TOPIC_ENV_VAR, "from-env")
        state = facade.settings.ntfy_state()
        assert state.topic == "from-env"
        assert state.topic_source == ConfigSource.ENVIRONMENT
        assert state.stored_topic == "pinned-topic"

    def test_the_save_writes_the_file_even_when_the_env_var_wins(
        self, config_path: Path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        facade = Facade(config_path, ensure_server=False)
        monkeypatch.setenv(NTFY_TOPIC_ENV_VAR, "from-env")
        state = facade.settings.set_ntfy_topic("pinned-topic")
        assert state.topic == "from-env"
        assert state.topic_source == ConfigSource.ENVIRONMENT
        assert _read(config_path)["ntfy"]["topic"] == "pinned-topic"


# -----------------------------------------------------------------------------
# Facade.notify resolves the target from the file
# -----------------------------------------------------------------------------


class TestNotifyResolvesFromFile:
    def test_a_change_is_picked_up_by_an_existing_facade(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        before = facade.notify
        assert before.topic != "pinned-topic"

        facade.settings.set_ntfy_topic("pinned-topic")
        facade.settings.set_ntfy_url("http://ntfy.local:8092")

        after = facade.notify
        assert after.topic == "pinned-topic"
        assert after.url == "http://ntfy.local:8092"

    def test_the_env_var_wins_over_the_file(self, config_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        facade = Facade(config_path, ensure_server=False)
        facade.settings.set_ntfy_topic("pinned-topic")
        monkeypatch.setenv(NTFY_TOPIC_ENV_VAR, "from-env")
        assert facade.notify.topic == "from-env"

    def test_the_in_memory_config_is_used_when_the_file_cannot_be_read(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        # Replace the file with a directory: reading it now fails.
        config_path.unlink()
        config_path.mkdir()
        notifier = facade.notify
        assert notifier.url == DEFAULT_NTFY_URL
        assert notifier.topic.startswith("genesis-")

    def test_the_in_memory_config_is_used_when_the_file_is_malformed(self, config_path: Path) -> None:
        facade = Facade(config_path, ensure_server=False)
        config_path.write_text("ntfy: [unclosed\n")
        notifier = facade.notify
        assert notifier.url == DEFAULT_NTFY_URL
        assert notifier.topic.startswith("genesis-")
