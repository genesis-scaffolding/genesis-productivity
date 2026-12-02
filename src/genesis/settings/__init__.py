"""Editable settings for a running instance.

Exposes :class:`SettingsFacade` and the state it reports, plus the
validation helpers it uses. Reached via ``Facade.settings`` on the
parent :class:`genesis.core.facade.Facade`. See ADR-035.
"""

from __future__ import annotations

from .facade import NtfySettings, SettingsFacade
from .validation import validate_ntfy_topic, validate_ntfy_url

__all__ = [
    "NtfySettings",
    "SettingsFacade",
    "validate_ntfy_topic",
    "validate_ntfy_url",
]
