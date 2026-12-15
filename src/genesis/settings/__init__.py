"""Editable settings for a running instance.

Exposes :class:`SettingsFacade` and the state it reports, plus the
user configuration document and the validation helpers it uses.
Reached via ``Facade.settings`` on the parent
:class:`genesis.core.facade.Facade`. See ADR-035.
"""

from __future__ import annotations

from .facade import (
    BACKGROUND_OPTIONS,
    ConfigField,
    ConfigFieldError,
    ConfigOption,
    NtfySettings,
    SettingsFacade,
    UserConfig,
)
from .validation import validate_focus_background_url, validate_ntfy_topic, validate_ntfy_url

__all__ = [
    "BACKGROUND_OPTIONS",
    "ConfigField",
    "ConfigFieldError",
    "ConfigOption",
    "NtfySettings",
    "SettingsFacade",
    "UserConfig",
    "validate_focus_background_url",
    "validate_ntfy_topic",
    "validate_ntfy_url",
]
