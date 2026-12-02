"""Settings facade: read and edit the per-user configuration.

The facade is the only writer of ``configs.yaml`` in the
application. It reads the current state, resolves the layers
(environment variable -> YAML -> built-in default), validates an
edit, writes the file atomically, and reports the new state.

An edit lands at the YAML layer. An environment variable of the
same name keeps winning while it is set; the caller is told which
layer owns every value, so the user knows what an edit overrides
and what still wins after a restart.

Reached via ``Facade.settings`` on the parent
:class:`genesis.core.facade.Facade`. See ADR-035.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from ..configs import (
    NTFY_TOPIC_ENV_VAR,
    NTFY_URL_ENV_VAR,
    ConfigSource,
    default_ntfy_topic,
    read_config_yaml,
    resolve_ntfy_layers,
    write_config_yaml,
)
from .validation import validate_ntfy_topic, validate_ntfy_url

if TYPE_CHECKING:
    from ..core.facade import Facade


@dataclass(frozen=True)
class NtfySettings:
    """The effective ntfy settings and where each value came from.

    ``url`` and ``topic`` are the effective values: what the
    notification path uses right now. ``stored_url`` and
    ``stored_topic`` are the values in ``configs.yaml``, empty when
    the file does not set them. The ``*_source`` fields name the
    layer the effective value came from.

    ``default_topic`` is the runtime default
    (``genesis-<safe-host>-<user>``), the fallback used while no
    layer sets a topic.
    """

    url: str
    url_source: ConfigSource
    topic: str
    topic_source: ConfigSource
    stored_url: str
    stored_topic: str
    default_topic: str
    url_env_var: str
    topic_env_var: str
    config_path: Path


class SettingsFacade:
    """Read and edit the settings the Settings page exposes.

    Args:
        facade: The parent facade. It owns the configuration, and
            with it the path of the ``configs.yaml`` file this
            facade reads and writes.
    """

    def __init__(self, facade: Facade) -> None:
        self._facade = facade

    @property
    def config_path(self) -> Path:
        """The configs.yaml file this facade edits."""
        return self._facade.configs.yaml_path

    def ntfy_state(self) -> NtfySettings:
        """Return the effective ntfy settings and their layers.

        Raises:
            OSError: When the config file cannot be read.
            ValueError: When the config file does not hold a
                mapping.
        """
        raw = read_config_yaml(self.config_path)
        layers = resolve_ntfy_layers(raw)
        stored = raw.get("ntfy") or {}
        if not isinstance(stored, dict):
            stored = {}
        default_topic = default_ntfy_topic(self._facade.configs.user)
        return NtfySettings(
            url=layers.url,
            url_source=layers.url_source,
            topic=layers.topic or default_topic,
            topic_source=layers.topic_source,
            stored_url=str(stored.get("url") or ""),
            stored_topic=str(stored.get("topic") or ""),
            default_topic=default_topic,
            url_env_var=NTFY_URL_ENV_VAR,
            topic_env_var=NTFY_TOPIC_ENV_VAR,
            config_path=self.config_path,
        )

    def set_ntfy_url(self, url: str) -> NtfySettings:
        """Validate and store the ntfy server URL.

        The value lands in the ``ntfy`` mapping of ``configs.yaml``;
        every other key of the file is left alone. An environment
        variable of the same name keeps winning until it is
        removed from the environment.

        Args:
            url: The URL the user typed.

        Returns:
            The state after the save.

        Raises:
            ValueError: When the URL is not a valid http(s) URL.
                Nothing is written in that case.
        """
        value = validate_ntfy_url(url)
        self._write_ntfy({"url": value})
        return self.ntfy_state()

    def set_ntfy_topic(self, topic: str) -> NtfySettings:
        """Validate and store the ntfy topic.

        The topic is stored verbatim. Once it is set, it resolves
        verbatim and the runtime default is no longer consulted, so
        a restart on another host keeps posting to the same topic.

        Args:
            topic: The topic the user typed.

        Returns:
            The state after the save.

        Raises:
            ValueError: When the topic is not a valid ntfy topic.
                Nothing is written in that case.
        """
        value = validate_ntfy_topic(topic)
        self._write_ntfy({"topic": value})
        return self.ntfy_state()

    def _write_ntfy(self, values: dict[str, str]) -> None:
        """Merge ``values`` into the ``ntfy`` mapping and write the file.

        Only the ``ntfy`` mapping is touched. Every other key of
        the file survives, including keys the config model
        ignores.
        """
        path = self.config_path
        raw = read_config_yaml(path)
        ntfy = raw.get("ntfy")
        if not isinstance(ntfy, dict):
            ntfy = {}
        raw["ntfy"] = {**ntfy, **values}
        write_config_yaml(path, raw)
