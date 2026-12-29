"""Settings facade: read and edit the per-user configuration.

The facade is the only writer of ``configs.yaml`` in the
application. It reads the current state, resolves the layers
(environment variable -> YAML -> built-in default), validates an
edit, writes the file atomically, and reports the new state.

An edit lands at the YAML layer. An environment variable of the
same name keeps winning while it is set; the caller is told which
layer owns every value, so the user knows what an edit overrides
and what still wins after a restart.

The facade also owns the **user configuration document**: the flat
list of field descriptors that ``GET /api/v1/user-config`` returns
and that ``PATCH /api/v1/user-config`` patches (ADR-037 section 3a,
ADR-038 convention P). Every field of the user's configuration is
one descriptor, so the settings page can render itself generically
and a new field needs no new frontend code.

Reached via ``Facade.settings`` on the parent
:class:`genesis.core.facade.Facade`. See ADR-035.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..assets import BUILTIN_BACKGROUNDS, BUILTIN_CATEGORY_BACKGROUNDS, BUILTIN_MUSIC
from ..category.enums import TimeLogCategory
from ..configs import (
    DEFAULT_MATERIALIZED_FUTURE_COUNT,
    NTFY_TOPIC_ENV_VAR,
    NTFY_URL_ENV_VAR,
    Configs,
    ConfigSource,
    default_ntfy_topic,
    read_config_yaml,
    resolve_ntfy_layers,
    write_config_yaml,
)
from ..onboarding.state import (
    STATE_FILENAME,
    OnboardingDecision,
    read_state,
    resolve_decision,
    section_from_decision,
)
from .validation import (
    validate_focus_background_url,
    validate_focus_music_track,
    validate_ntfy_topic,
    validate_ntfy_url,
)

RECURRENCE_COUNT_ENV_VAR = "GENESIS__RECURRENCE__DEFAULT_MATERIALIZED_FUTURE_COUNT"

FOCUS_BACKGROUND_URL_ENV_VAR = "GENESIS__FOCUS__BACKGROUND_URL"

FOCUS_MUSIC_TRACK_ENV_VAR = "GENESIS__FOCUS__MUSIC_TRACK"

FOCUS_MUSIC_TRACK_KEY = "music_track"
"""The key of the default music track in the ``focus`` section."""

FOCUS_MUSIC_AUTOPLAY_KEY = "music_autoplay"
"""The key of the autoplay switch in the ``focus`` section."""

FOCUS_BACKGROUND_KEY = "background_url"
"""The key of the default background in the ``focus`` section."""

FOCUS_CATEGORY_BACKGROUND_PREFIX = "background_"
"""The prefix of a category's own background key in the ``focus`` section."""

FOCUS_CATEGORY_MUSIC_PREFIX = "music_"
"""The prefix of a category's own music key in the ``focus`` section.

The default track's own key is ``music_track`` and the autoplay
switch's is ``music_autoplay``, so a category whose value is one of
those two names would collide with them. No category is named that
today; the field specs skip the collision when a category is added.
"""

FOCUS_POMODORO_MINUTES_KEY = "pomodoro_minutes"
"""The key of the work session's length in the ``focus`` section."""

FOCUS_SHORT_BREAK_MINUTES_KEY = "short_break_minutes"
"""The key of the short break's length in the ``focus`` section."""

FOCUS_LONG_BREAK_MINUTES_KEY = "long_break_minutes"
"""The key of the long break's length in the ``focus`` section."""

FOCUS_POMODORO_MINUTES_ENV_VAR = "GENESIS__FOCUS__POMODORO_MINUTES"

FOCUS_SHORT_BREAK_MINUTES_ENV_VAR = "GENESIS__FOCUS__SHORT_BREAK_MINUTES"

FOCUS_LONG_BREAK_MINUTES_ENV_VAR = "GENESIS__FOCUS__LONG_BREAK_MINUTES"

DEFAULT_POMODORO_MINUTES = 25
"""The built-in length of the work session, in minutes."""

DEFAULT_SHORT_BREAK_MINUTES = 5
"""The built-in length of the short break, in minutes."""

DEFAULT_LONG_BREAK_MINUTES = 15
"""The built-in length of the long break, in minutes."""

MIN_FOCUS_DURATION_MINUTES = 1
"""The shortest length a focus session may have, in minutes."""

MAX_FOCUS_DURATION_MINUTES = 240
"""The longest length a focus session may have, in minutes."""

FOCUS_DURATION_KEYS: tuple[str, str, str] = (
    FOCUS_POMODORO_MINUTES_KEY,
    FOCUS_SHORT_BREAK_MINUTES_KEY,
    FOCUS_LONG_BREAK_MINUTES_KEY,
)
"""The keys of the three focus durations in the ``focus`` section."""

FOCUS_DURATION_PATHS: frozenset[str] = frozenset(f"focus.{key}" for key in FOCUS_DURATION_KEYS)
"""The paths of the three focus durations in the document."""

QUICK_ACTIONS_SECTION = "quick_actions"
"""The section of the quick action list in the configuration file."""

QUICK_ACTIONS_ITEMS_KEY = "items"
"""The key of the quick action list in the ``quick_actions`` section."""

QUICK_ACTIONS_ITEMS_PATH = "quick_actions.items"
"""The path of the quick action list in the document."""

MAX_QUICK_ACTION_ITEMS = 7
"""How many quick actions the tray may hold at once.

The tray holds seven pills today, so seven is the cap: the menu
does not look crowded (ADR-055).
"""

QUICK_ACTION_TOKEN_PATTERN = re.compile(r"^[a-z0-9_:-]+$")
"""The shape of one quick action token.

A token is ``kind`` or ``kind:ref`` (ADR-057). The backend checks
the shape of a token, not its meaning: the vocabulary is the
frontend's (ADR-055).
"""

SESSION_TYPES_SECTION = "session_types"
"""The section of the session types in the configuration file."""

SESSION_TYPES_ITEMS_KEY = "items"
"""The key of the session types list in the ``session_types`` section."""

SESSION_TYPES_ITEMS_PATH = "session_types.items"
"""The path of the session types list in the document."""

MAX_SESSION_TYPES = 20
"""How many session types an account may hold.

The cap is the number of definitions an account holds, not the
number of pills the tray shows: the quick action list keeps its own
cap of seven (ADR-055, ADR-056).
"""

SESSION_TYPE_ID_PREFIX = "custom-"
"""The prefix of the id of a session type the account defined.

The built-in types keep their own ids; the account's own are names
under this prefix, so the two namespaces cannot collide (ADR-056).
"""

SESSION_TYPE_ID_PATTERN = re.compile(r"^[a-z0-9_-]+$")
"""The shape of one session type id.

The same pattern the quick action ids use: the backend checks the
shape of an id, not its meaning (ADR-056).
"""

SESSION_TYPE_ICON_PATTERN = re.compile(r"^[a-z0-9-]+$")
"""The shape of one session type icon name.

The icon is a name in the frontend's declared catalogue; the backend
checks only its shape.
"""

SESSION_TYPE_KEYS: frozenset[str] = frozenset({"id", "label", "mode", "duration_minutes", "category", "icon"})
"""The keys one session type holds, exactly.

An item with a key outside this set, or missing one of them, is
refused: the shape is closed, so the file holds one shape for the
same list.
"""

SESSION_TYPE_MODES: frozenset[str] = frozenset({"countdown", "countup"})
"""The modes a session type may have.

The same two the session request takes: a countdown carries a
length, a count-up carries none.
"""

SESSION_TYPE_LABEL_MAX_LENGTH = 64
"""The longest label a session type may carry."""


class ConfigFieldError(ValueError):
    """Raised when a patch names an unknown field or an invalid value.

    The API turns it into a 422.
    """


def _validate_quick_action_items(path: str, value: str) -> str:
    """Return the quick action list, or refuse it.

    The list is one string: the tokens of the actions, separated by
    commas (ADR-055, ADR-057). The backend owns the shape of the
    list and its cap; the meaning of the tokens is the frontend's,
    so a token the frontend does not know is dropped there, not
    refused here.

    An empty value is a valid list: it is the selection of nothing.
    An empty item inside the list is a mistake and is refused.
    """
    items = [token.strip() for token in value.split(",")] if value else []
    if any(token == "" for token in items):
        raise ConfigFieldError(f"{path} must not hold an empty item")
    for token in items:
        if not QUICK_ACTION_TOKEN_PATTERN.match(token):
            raise ConfigFieldError(f"{path} holds tokens of lower case names only (letters, digits, _, - and :)")
    if len(items) > MAX_QUICK_ACTION_ITEMS:
        raise ConfigFieldError(f"{path} holds at most {MAX_QUICK_ACTION_ITEMS} items")
    return ",".join(items)


def _validate_session_type(path: str, index: int, item: Any) -> dict[str, Any]:
    """Return one session type in its canonical shape, or refuse it.

    The item is one object of the JSON array. It holds exactly the
    six keys of the model (ADR-056): an item with a key outside the
    set, or missing one of them, is refused.
    """
    if not isinstance(item, dict):
        raise ConfigFieldError(f"{path}[{index}] must be an object")
    if set(item.keys()) != set(SESSION_TYPE_KEYS):
        raise ConfigFieldError(
            f"{path}[{index}] holds exactly the keys id, label, mode, duration_minutes, category, icon"
        )

    type_id = item["id"]
    if not isinstance(type_id, str) or not SESSION_TYPE_ID_PATTERN.match(type_id):
        raise ConfigFieldError(f"{path}[{index}] holds an id of lower case names only (letters, digits, - and _)")
    if not type_id.startswith(SESSION_TYPE_ID_PREFIX):
        raise ConfigFieldError(
            f"{path}[{index}] holds an id of the account's own types only (the prefix {SESSION_TYPE_ID_PREFIX!r})"
        )

    label = item["label"]
    if not isinstance(label, str) or not label.strip() or len(label) > SESSION_TYPE_LABEL_MAX_LENGTH:
        raise ConfigFieldError(
            f"{path}[{index}] holds a label that is a non-empty string of at most "
            f"{SESSION_TYPE_LABEL_MAX_LENGTH} characters"
        )

    mode = item["mode"]
    if not isinstance(mode, str) or mode not in SESSION_TYPE_MODES:
        raise ConfigFieldError(f"{path}[{index}] holds a mode of countdown or countup only")

    duration = item["duration_minutes"]
    if mode == "countup":
        if duration is not None:
            raise ConfigFieldError(f"{path}[{index}] holds a count-up, which carries no duration")
    else:
        if (
            isinstance(duration, bool)
            or not isinstance(duration, int)
            or not (MIN_FOCUS_DURATION_MINUTES <= duration <= MAX_FOCUS_DURATION_MINUTES)
        ):
            raise ConfigFieldError(
                f"{path}[{index}] holds a countdown, whose duration is a whole number of minutes between "
                f"{MIN_FOCUS_DURATION_MINUTES} and {MAX_FOCUS_DURATION_MINUTES}"
            )

    category = item["category"]
    if not isinstance(category, str) or category not in {entry.value for entry in TimeLogCategory}:
        raise ConfigFieldError(f"{path}[{index}] holds a category outside the session categories")

    icon = item["icon"]
    if not isinstance(icon, str) or not SESSION_TYPE_ICON_PATTERN.match(icon):
        raise ConfigFieldError(f"{path}[{index}] holds an icon name of lower case letters, digits and - only")

    return {
        "id": type_id,
        "label": label.strip(),
        "mode": mode,
        "duration_minutes": duration,
        "category": category,
        "icon": icon,
    }


def _validate_session_types_items(path: str, value: str) -> str:
    """Return the session types list, or refuse it.

    The list is one string holding a JSON array, one object per type
    (ADR-056). The backend owns the shape of the items and the cap;
    the icon catalogue is the frontend's, so an icon the frontend
    does not know is not refused here, only its shape.

    An empty value is a valid list: it is the account with no types
    of its own yet.
    """
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as error:
        raise ConfigFieldError(f"{path} must be a JSON array of session types") from error
    if not isinstance(parsed, list):
        raise ConfigFieldError(f"{path} must be a JSON array of session types")
    if len(parsed) > MAX_SESSION_TYPES:
        raise ConfigFieldError(f"{path} holds at most {MAX_SESSION_TYPES} types")
    items = [_validate_session_type(path, index, item) for index, item in enumerate(parsed)]
    ids = [item["id"] for item in items]
    if len(set(ids)) != len(ids):
        raise ConfigFieldError(f"{path} holds duplicate ids")
    # The canonical JSON is written back: the file holds one shape
    # for the same list, whatever order or spacing it arrived in.
    return json.dumps(items, separators=(",", ":"))


def _validated(validator: Callable[[str], str], value: str) -> str:
    """Return the validated value, or refuse it with a field error.

    The field's own validator raises :class:`ValueError` with a
    message meant for the user. The patch applier turns it into a
    :class:`ConfigFieldError`, so the API answers a 422 instead of a
    500 (ADR-037 section 3a).
    """
    try:
        return validator(value)
    except ValueError as exc:
        raise ConfigFieldError(str(exc)) from exc


def _focus_minutes(value: Any) -> int | None:
    """Return the value as a number of minutes, or ``None``.

    ``None`` means the value is not a length a focus session can
    have: not a number, not a whole number of minutes, or outside
    the range the field allows. A value like that counts as unset, so
    the chain walks on to the next layer, the rule every other field
    of the document follows.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        minutes = value
    elif isinstance(value, str):
        try:
            minutes = int(value.strip())
        except ValueError:
            return None
    else:
        return None
    if not (MIN_FOCUS_DURATION_MINUTES <= minutes <= MAX_FOCUS_DURATION_MINUTES):
        return None
    return minutes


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


@dataclass(frozen=True)
class ConfigOption:
    """One choice of a field.

    Attributes:
        value: What the field stores when the choice is picked.
        label: What the choice is called in the picker.
    """

    value: str
    label: str


BACKGROUND_OPTIONS: tuple[ConfigOption, ...] = tuple(
    ConfigOption(value=option.value, label=option.label) for option in BUILTIN_BACKGROUNDS
)
"""The choices a background field offers: the app's own images."""

MUSIC_OPTIONS: tuple[ConfigOption, ...] = tuple(
    ConfigOption(value=option.value, label=option.label) for option in BUILTIN_MUSIC
)
"""The choices a music field offers: the app's own tracks (ADR-049)."""

DEFAULT_MUSIC_OPTIONS: tuple[ConfigOption, ...] = MUSIC_OPTIONS + (ConfigOption(value="", label="None (silent)"),)
"""The choices of the default track: the tracks, and the silence.

The unset choice is one of the choices, and it carries an empty
value: an unset default track means the overlay is silent.
"""

CATEGORY_MUSIC_OPTIONS: tuple[ConfigOption, ...] = MUSIC_OPTIONS + (
    ConfigOption(value="", label="Use the default track"),
)
"""The choices of a category's own track: the tracks, and the default.

The unset choice is one of the choices, and it carries an empty
value: a category with no track of its own plays the default track.
"""


@dataclass(frozen=True)
class ConfigField:
    """One field of the user's configuration.

    Attributes:
        path: The dotted path of the field, e.g. ``ntfy.url``.
        section: The section the field belongs to, e.g. ``ntfy``.
        key: The key inside the section, e.g. ``url``.
        label: The human-readable name of the field.
        type: ``string``, ``integer``, ``boolean``, ``background``
            or ``music``.
        value: The effective value: what the app uses right now,
            after the layers are resolved.
        stored: The value in the user's configuration file, or
            ``None`` when the file does not set it.
        source: The layer the effective value came from.
        env_var: The environment variable that overrides the field,
            or ``None``.
        clearable: Whether an explicit ``null`` in a patch clears
            the field (ADR-038 convention P).
        readonly: Whether the field is a state field that the
            application writes and the user cannot patch.
        help: One line of help for the field, rendered under it by
            the settings page's generic field. Empty when the field
            needs no help.
        options: The choices the field offers, for a field of type
            ``background`` or ``music``. Empty for every other field.
    """

    path: str
    section: str
    key: str
    label: str
    type: str
    value: Any
    stored: Any
    source: ConfigSource
    env_var: str | None
    clearable: bool
    readonly: bool = False
    help: str = ""
    options: tuple[ConfigOption, ...] = ()


@dataclass(frozen=True)
class UserConfig:
    """The user's configuration document.

    One flat list of field descriptors. The settings page renders
    itself from it.
    """

    fields: tuple[ConfigField, ...]

    def field(self, path: str) -> ConfigField | None:
        """Return the descriptor of a field, or ``None``."""
        for entry in self.fields:
            if entry.path == path:
                return entry
        return None


# The fields the configuration document carries, and the rules the
# patch applier enforces for them.
_FIELD_SPECS: dict[str, dict[str, Any]] = {
    "ntfy.url": {
        "section": "ntfy",
        "key": "url",
        "label": "ntfy server URL",
        "type": "string",
        "env_var": NTFY_URL_ENV_VAR,
        "clearable": True,
    },
    "ntfy.topic": {
        "section": "ntfy",
        "key": "topic",
        "label": "ntfy topic",
        "type": "string",
        "env_var": NTFY_TOPIC_ENV_VAR,
        "clearable": True,
    },
    "recurrence.default_materialized_future_count": {
        "section": "recurrence",
        "key": "default_materialized_future_count",
        "label": "Future occurrences kept per series",
        "type": "integer",
        "env_var": RECURRENCE_COUNT_ENV_VAR,
        "clearable": True,
    },
    "game.enabled": {
        "section": "game",
        "key": "enabled",
        "label": "Game layer",
        "type": "boolean",
        "env_var": None,
        "clearable": True,
    },
    "onboarding.completed": {
        "section": "onboarding",
        "key": "completed",
        "label": "Onboarding completed",
        "type": "boolean",
        "env_var": None,
        # The decision is not a setting: it is set, never cleared.
        "clearable": False,
    },
    "onboarding.skipped": {
        "section": "onboarding",
        "key": "skipped",
        "label": "Onboarding skipped",
        "type": "boolean",
        "env_var": None,
        "clearable": False,
    },
    "onboarding.started_at": {
        "section": "onboarding",
        "key": "started_at",
        "label": "Onboarding started at",
        "type": "string",
        "env_var": None,
        "clearable": True,
    },
    "onboarding.completed_at": {
        "section": "onboarding",
        "key": "completed_at",
        "label": "Onboarding completed at",
        "type": "string",
        "env_var": None,
        "clearable": True,
    },
    # The wizard's own state. The application writes it; the user
    # cannot patch it: the wizard's progress is the wizard's, and the
    # document reports it so the settings page can show it.
    "onboarding.current_step": {
        "section": "onboarding",
        "key": "current_step",
        "label": "Onboarding current step",
        "type": "string",
        "env_var": None,
        "clearable": False,
        "readonly": True,
    },
    "onboarding.attempts": {
        "section": "onboarding",
        "key": "attempts",
        "label": "Onboarding attempts",
        "type": "integer",
        "env_var": None,
        "clearable": False,
        "readonly": True,
    },
    # The lengths of the three focus session types. The SPA reads
    # them and starts a session of that length; no Python code
    # consumes them, because the backend never starts a session on
    # its own. They come first in the focus block, so the document
    # and the settings tab show them in the same order.
    "focus.pomodoro_minutes": {
        "section": "focus",
        "key": FOCUS_POMODORO_MINUTES_KEY,
        "label": "Pomodoro",
        "type": "integer",
        "env_var": FOCUS_POMODORO_MINUTES_ENV_VAR,
        "clearable": True,
        "help": (
            f"The length of the work session the quick start begins. The default is {DEFAULT_POMODORO_MINUTES} minutes."
        ),
    },
    "focus.short_break_minutes": {
        "section": "focus",
        "key": FOCUS_SHORT_BREAK_MINUTES_KEY,
        "label": "Short break",
        "type": "integer",
        "env_var": FOCUS_SHORT_BREAK_MINUTES_ENV_VAR,
        "clearable": True,
        "help": (
            "The length of the short break the quick start begins. "
            f"The default is {DEFAULT_SHORT_BREAK_MINUTES} minutes."
        ),
    },
    "focus.long_break_minutes": {
        "section": "focus",
        "key": FOCUS_LONG_BREAK_MINUTES_KEY,
        "label": "Long break",
        "type": "integer",
        "env_var": FOCUS_LONG_BREAK_MINUTES_ENV_VAR,
        "clearable": True,
        "help": (
            f"The length of the long break the quick start begins. The default is {DEFAULT_LONG_BREAK_MINUTES} minutes."
        ),
    },
    # The default background of the fullscreen focus overlay: the
    # first field the SPA reads and no Python code consumes
    # (ADR-044). There is no built-in default image (ADR-045): an
    # unset default means no background, and the overlay paints its
    # gradient. The constant that used to name a remote wallpaper is
    # gone. The help is the one line under the field: what the
    # default is for, and the size a custom image should be.
    "focus.background_url": {
        "section": "focus",
        "key": "background_url",
        "label": "Background: Default",
        "type": "background",
        "env_var": FOCUS_BACKGROUND_URL_ENV_VAR,
        "clearable": True,
        "help": (
            "The background of the focus overlay when a category has none of its own. "
            "Leave it unset for the gradient. A custom image is best about 2560px wide, "
            "roughly 2x the screen."
        ),
    },
    # The music the fullscreen focus overlay loops while it is up
    # (ADR-049). There is no built-in default track: an unset track
    # means silence, and the account opts in.
    "focus.music_track": {
        "section": "focus",
        "key": FOCUS_MUSIC_TRACK_KEY,
        "label": "Music: Default",
        "type": "music",
        "env_var": FOCUS_MUSIC_TRACK_ENV_VAR,
        "clearable": True,
        "help": (
            "The music the fullscreen focus overlay loops while it is up, for a session "
            "category that has no track of its own. None means silence."
        ),
    },
    # Whether the music starts by itself when the overlay opens. The
    # music starts by itself (ADR-049); an account that wants the
    # button to start it says so here.
    "focus.music_autoplay": {
        "section": "focus",
        "key": FOCUS_MUSIC_AUTOPLAY_KEY,
        "label": "Music: Autoplay",
        "type": "boolean",
        "env_var": None,
        "clearable": True,
        "help": (
            "Whether the music starts by itself when the fullscreen focus overlay opens. "
            "When it is off, the music starts with the music button."
        ),
    },
}


def _focus_field_specs() -> dict[str, dict[str, Any]]:
    """The field specs of the focus section.

    The default background is declared; the background of every
    category is generated from the enum of categories, so a new
    category is a new field and the settings page needs no change.
    The music is the same shape: the default track is declared, and
    every category gets a track of its own (ADR-049).
    """
    specs: dict[str, dict[str, Any]] = {}
    for category in TimeLogCategory:
        label = _category_label(category)
        key = f"{FOCUS_CATEGORY_BACKGROUND_PREFIX}{category.value}"
        association = BUILTIN_CATEGORY_BACKGROUNDS.get(category)
        unset = (
            f"Unset means the app's own {association.label} image."
            if association is not None
            else "Unset means the default background."
        )
        specs[f"focus.{key}"] = {
            "section": "focus",
            "key": key,
            "label": f"Background: {label}",
            "type": "background",
            "env_var": None,
            "clearable": True,
            "help": f"The background of {label} sessions. {unset}",
        }
        # The category's own track. The key is prefixed with
        # ``music_``, and a category whose name would collide with
        # the default track's key or the autoplay switch's key gets
        # no track of its own.
        music_key = f"{FOCUS_CATEGORY_MUSIC_PREFIX}{category.value}"
        if f"focus.{music_key}" in _FIELD_SPECS:
            continue
        specs[f"focus.{music_key}"] = {
            "section": "focus",
            "key": music_key,
            "label": f"Music: {label}",
            "type": "music",
            "env_var": None,
            "clearable": True,
            "help": f"The music of {label} sessions. Unset means the default track.",
        }
    return specs


def _category_label(category: TimeLogCategory) -> str:
    """The human label of a category.

    The SPA mirrors the enum with its own labels
    (``webui/src/lib/focus.ts``); the same words are derived here, so
    the settings page and the focus page name a category the same
    way.
    """
    return category.value.capitalize()


_FIELD_SPECS.update(_focus_field_specs())

# The quick action list of the phone's quick add tray (ADR-055,
# ADR-057). The list is one string: the tokens of the actions,
# separated by commas. The meaning of the tokens is the frontend's,
# so the backend holds no copy of the vocabulary; it checks the
# shape of the list and its cap.
_FIELD_SPECS[QUICK_ACTIONS_ITEMS_PATH] = {
    "section": QUICK_ACTIONS_SECTION,
    "key": QUICK_ACTIONS_ITEMS_KEY,
    "label": "Quick action items",
    "type": "string",
    "env_var": None,
    "clearable": True,
    "help": (
        "The actions the phone's quick add menu offers, in order, separated by commas. "
        "One token is a kind or a kind and a reference, like task or session:work. "
        "Unset means the app's own list."
    ),
}

# The session types the account defined itself (ADR-056). The list is
# one string holding a JSON array, one object per type. The icon
# catalogue is the frontend's, so the backend holds no copy of it;
# it checks the shape of the items and the cap.
_FIELD_SPECS[SESSION_TYPES_ITEMS_PATH] = {
    "section": SESSION_TYPES_SECTION,
    "key": SESSION_TYPES_ITEMS_KEY,
    "label": "Session types",
    "type": "string",
    "env_var": None,
    "clearable": True,
    "help": (
        "The session types the account defined itself, as a JSON array. Unset means the "
        "account has no types of its own yet."
    ),
}

SECTIONS: tuple[str, ...] = (
    "ntfy",
    "recurrence",
    "game",
    "onboarding",
    "focus",
    QUICK_ACTIONS_SECTION,
    SESSION_TYPES_SECTION,
)
"""The sections the configuration document carries."""


class SettingsFacade:
    """Read and edit the settings the Settings page exposes.

    Args:
        configs: The configuration of the account. It owns the path of
            the ``configs.yaml`` file this facade reads and writes,
            the user name, and the state directory that holds the
            legacy onboarding state file.
    """

    def __init__(self, configs: Configs) -> None:
        self._configs = configs

    @property
    def configs(self) -> Configs:
        """The configuration this facade edits."""
        return self._configs

    @property
    def config_path(self) -> Path:
        """The configs.yaml file this facade edits."""
        return self._configs.yaml_path

    @property
    def user(self) -> str:
        """The account this configuration belongs to."""
        return self._configs.user

    # ----- The ntfy settings (ADR-035) -----------------------------------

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
        default_topic = default_ntfy_topic(self._configs.user)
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

    # ----- The user configuration document (ADR-037) ---------------------

    def _legacy_onboarding_state(self):
        """Return the legacy onboarding state file's contents."""
        return read_state(self._configs.paths.state / STATE_FILENAME)

    def onboarding_decision(self) -> OnboardingDecision:
        """Return the onboarding decision, seeding the configuration once.

        The configuration's ``onboarding`` section is the source of
        truth. When it is missing, the legacy state file is read
        **once**: a pending legacy wizard seeds the configuration,
        and an account without either predates the wizard and is
        never interrupted.
        """
        raw = read_config_yaml(self.config_path)
        section = raw.get("onboarding")
        if not isinstance(section, Mapping):
            section = None
        decision, needs_seed = resolve_decision(section, self._legacy_onboarding_state())
        if needs_seed:
            self.write_onboarding_section(section_from_decision(decision))
        return decision

    def write_onboarding_section(self, section: Mapping[str, Any]) -> None:
        """Write the ``onboarding`` section into the configuration file.

        The section is replaced, not merged: it is the whole
        decision.
        """
        path = self.config_path
        raw = read_config_yaml(path)
        raw["onboarding"] = dict(section)
        write_config_yaml(path, raw)

    def user_config(self) -> UserConfig:
        """Return the user's configuration document.

        Every field of the configuration is one descriptor, with its
        effective value, its stored value and the layer it came
        from.
        """
        raw = read_config_yaml(self.config_path)
        layers = resolve_ntfy_layers(raw)
        stored_ntfy = raw.get("ntfy") or {}
        if not isinstance(stored_ntfy, dict):
            stored_ntfy = {}
        stored_recurrence = raw.get("recurrence") or {}
        if not isinstance(stored_recurrence, dict):
            stored_recurrence = {}
        stored_game = raw.get("game") or {}
        if not isinstance(stored_game, dict):
            stored_game = {}
        stored_focus = raw.get("focus") or {}
        if not isinstance(stored_focus, dict):
            stored_focus = {}
        stored_quick_actions = raw.get(QUICK_ACTIONS_SECTION) or {}
        if not isinstance(stored_quick_actions, dict):
            stored_quick_actions = {}
        stored_session_types = raw.get(SESSION_TYPES_SECTION) or {}
        if not isinstance(stored_session_types, dict):
            stored_session_types = {}

        decision = self.onboarding_decision()
        stored_onboarding = raw.get("onboarding") or {}
        if not isinstance(stored_onboarding, dict):
            stored_onboarding = {}

        default_topic = default_ntfy_topic(self.user)
        count_value, count_source = self._recurrence_count(stored_recurrence)
        background_url, background_source = self._focus_background(stored_focus)
        music_track, music_source = self._focus_music_track(stored_focus)
        autoplay, autoplay_source = self._focus_music_autoplay(stored_focus)
        pomodoro, pomodoro_source = self._focus_duration(
            stored_focus,
            FOCUS_POMODORO_MINUTES_KEY,
            FOCUS_POMODORO_MINUTES_ENV_VAR,
            DEFAULT_POMODORO_MINUTES,
        )
        short_break, short_break_source = self._focus_duration(
            stored_focus,
            FOCUS_SHORT_BREAK_MINUTES_KEY,
            FOCUS_SHORT_BREAK_MINUTES_ENV_VAR,
            DEFAULT_SHORT_BREAK_MINUTES,
        )
        long_break, long_break_source = self._focus_duration(
            stored_focus,
            FOCUS_LONG_BREAK_MINUTES_KEY,
            FOCUS_LONG_BREAK_MINUTES_ENV_VAR,
            DEFAULT_LONG_BREAK_MINUTES,
        )
        quick_action_items, quick_action_items_source = self._quick_action_items(stored_quick_actions)
        session_type_items, session_type_items_source = self._session_types_items(stored_session_types)

        values: dict[str, ConfigField] = {
            "focus.pomodoro_minutes": ConfigField(
                path="focus.pomodoro_minutes",
                section="focus",
                key=FOCUS_POMODORO_MINUTES_KEY,
                label="Pomodoro",
                type="integer",
                value=pomodoro,
                stored=stored_focus.get(FOCUS_POMODORO_MINUTES_KEY),
                source=pomodoro_source,
                env_var=FOCUS_POMODORO_MINUTES_ENV_VAR,
                clearable=True,
                help=str(_FIELD_SPECS["focus.pomodoro_minutes"]["help"]),
            ),
            "focus.short_break_minutes": ConfigField(
                path="focus.short_break_minutes",
                section="focus",
                key=FOCUS_SHORT_BREAK_MINUTES_KEY,
                label="Short break",
                type="integer",
                value=short_break,
                stored=stored_focus.get(FOCUS_SHORT_BREAK_MINUTES_KEY),
                source=short_break_source,
                env_var=FOCUS_SHORT_BREAK_MINUTES_ENV_VAR,
                clearable=True,
                help=str(_FIELD_SPECS["focus.short_break_minutes"]["help"]),
            ),
            "focus.long_break_minutes": ConfigField(
                path="focus.long_break_minutes",
                section="focus",
                key=FOCUS_LONG_BREAK_MINUTES_KEY,
                label="Long break",
                type="integer",
                value=long_break,
                stored=stored_focus.get(FOCUS_LONG_BREAK_MINUTES_KEY),
                source=long_break_source,
                env_var=FOCUS_LONG_BREAK_MINUTES_ENV_VAR,
                clearable=True,
                help=str(_FIELD_SPECS["focus.long_break_minutes"]["help"]),
            ),
            "ntfy.url": ConfigField(
                path="ntfy.url",
                section="ntfy",
                key="url",
                label="ntfy server URL",
                type="string",
                value=layers.url,
                stored=stored_ntfy.get("url"),
                source=layers.url_source,
                env_var=NTFY_URL_ENV_VAR,
                clearable=True,
            ),
            "ntfy.topic": ConfigField(
                path="ntfy.topic",
                section="ntfy",
                key="topic",
                label="ntfy topic",
                type="string",
                value=layers.topic or default_topic,
                stored=stored_ntfy.get("topic"),
                source=layers.topic_source,
                env_var=NTFY_TOPIC_ENV_VAR,
                clearable=True,
            ),
            "recurrence.default_materialized_future_count": ConfigField(
                path="recurrence.default_materialized_future_count",
                section="recurrence",
                key="default_materialized_future_count",
                label="Future occurrences kept per series",
                type="integer",
                value=count_value,
                stored=stored_recurrence.get("default_materialized_future_count"),
                source=count_source,
                env_var=RECURRENCE_COUNT_ENV_VAR,
                clearable=True,
            ),
            "game.enabled": ConfigField(
                path="game.enabled",
                section="game",
                key="enabled",
                label="Game layer",
                type="boolean",
                value=bool(stored_game.get("enabled", True)),
                stored=stored_game.get("enabled"),
                source=ConfigSource.YAML if "enabled" in stored_game else ConfigSource.DEFAULT,
                env_var=None,
                clearable=True,
            ),
            "onboarding.completed": ConfigField(
                path="onboarding.completed",
                section="onboarding",
                key="completed",
                label="Onboarding completed",
                type="boolean",
                value=decision.completed,
                stored=stored_onboarding.get("completed"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=False,
            ),
            "onboarding.skipped": ConfigField(
                path="onboarding.skipped",
                section="onboarding",
                key="skipped",
                label="Onboarding skipped",
                type="boolean",
                value=decision.skipped,
                stored=stored_onboarding.get("skipped"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=False,
            ),
            "onboarding.started_at": ConfigField(
                path="onboarding.started_at",
                section="onboarding",
                key="started_at",
                label="Onboarding started at",
                type="string",
                value=decision.started_at.isoformat() if decision.started_at else None,
                stored=stored_onboarding.get("started_at"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=True,
            ),
            "onboarding.completed_at": ConfigField(
                path="onboarding.completed_at",
                section="onboarding",
                key="completed_at",
                label="Onboarding completed at",
                type="string",
                value=decision.completed_at.isoformat() if decision.completed_at else None,
                stored=stored_onboarding.get("completed_at"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=True,
            ),
            "onboarding.current_step": ConfigField(
                path="onboarding.current_step",
                section="onboarding",
                key="current_step",
                label="Onboarding current step",
                type="string",
                value=decision.current_step,
                stored=stored_onboarding.get("current_step"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=False,
                readonly=True,
            ),
            "onboarding.attempts": ConfigField(
                path="onboarding.attempts",
                section="onboarding",
                key="attempts",
                label="Onboarding attempts",
                type="integer",
                value=decision.attempts,
                stored=stored_onboarding.get("attempts"),
                source=self._onboarding_source(stored_onboarding),
                env_var=None,
                clearable=False,
                readonly=True,
            ),
            "focus.background_url": ConfigField(
                path="focus.background_url",
                section="focus",
                key=FOCUS_BACKGROUND_KEY,
                label="Background: Default",
                type="background",
                value=background_url,
                stored=stored_focus.get(FOCUS_BACKGROUND_KEY),
                source=background_source,
                env_var=FOCUS_BACKGROUND_URL_ENV_VAR,
                clearable=True,
                help=str(_FIELD_SPECS["focus.background_url"]["help"]),
                options=BACKGROUND_OPTIONS,
            ),
            "focus.music_track": ConfigField(
                path="focus.music_track",
                section="focus",
                key=FOCUS_MUSIC_TRACK_KEY,
                label="Music: Default",
                type="music",
                value=music_track,
                stored=stored_focus.get(FOCUS_MUSIC_TRACK_KEY),
                source=music_source,
                env_var=FOCUS_MUSIC_TRACK_ENV_VAR,
                clearable=True,
                help=str(_FIELD_SPECS["focus.music_track"]["help"]),
                options=DEFAULT_MUSIC_OPTIONS,
            ),
            "focus.music_autoplay": ConfigField(
                path="focus.music_autoplay",
                section="focus",
                key=FOCUS_MUSIC_AUTOPLAY_KEY,
                label="Music: Autoplay",
                type="boolean",
                value=autoplay,
                stored=stored_focus.get(FOCUS_MUSIC_AUTOPLAY_KEY),
                source=autoplay_source,
                env_var=None,
                clearable=True,
                help=str(_FIELD_SPECS["focus.music_autoplay"]["help"]),
            ),
            "quick_actions.items": ConfigField(
                path=QUICK_ACTIONS_ITEMS_PATH,
                section=QUICK_ACTIONS_SECTION,
                key=QUICK_ACTIONS_ITEMS_KEY,
                label="Quick action items",
                type="string",
                value=quick_action_items,
                stored=stored_quick_actions.get(QUICK_ACTIONS_ITEMS_KEY),
                source=quick_action_items_source,
                env_var=None,
                clearable=True,
                help=str(_FIELD_SPECS[QUICK_ACTIONS_ITEMS_PATH]["help"]),
            ),
            "session_types.items": ConfigField(
                path=SESSION_TYPES_ITEMS_PATH,
                section=SESSION_TYPES_SECTION,
                key=SESSION_TYPES_ITEMS_KEY,
                label="Session types",
                type="string",
                value=session_type_items,
                stored=stored_session_types.get(SESSION_TYPES_ITEMS_KEY),
                source=session_type_items_source,
                env_var=None,
                clearable=True,
                help=str(_FIELD_SPECS[SESSION_TYPES_ITEMS_PATH]["help"]),
            ),
        }
        # The category backgrounds and the category tracks, one field
        # each, generated from the enum of categories (ADR-045,
        # ADR-049).
        for category in TimeLogCategory:
            path = f"focus.{FOCUS_CATEGORY_BACKGROUND_PREFIX}{category.value}"
            spec = _FIELD_SPECS[path]
            key = str(spec["key"])
            value, source = self._focus_category_background(
                stored_focus, key, category, background_url, background_source
            )
            values[path] = ConfigField(
                path=path,
                section="focus",
                key=key,
                label=str(spec["label"]),
                type="background",
                value=value,
                stored=stored_focus.get(key),
                source=source,
                env_var=None,
                clearable=True,
                help=str(spec["help"]),
                options=BACKGROUND_OPTIONS,
            )
            music_path = f"focus.{FOCUS_CATEGORY_MUSIC_PREFIX}{category.value}"
            music_spec = _FIELD_SPECS.get(music_path)
            if music_spec is None:
                continue
            music_key = str(music_spec["key"])
            track, track_source = self._focus_category_music(stored_focus, music_key, music_track, music_source)
            values[music_path] = ConfigField(
                path=music_path,
                section="focus",
                key=music_key,
                label=str(music_spec["label"]),
                type="music",
                value=track,
                stored=stored_focus.get(music_key),
                source=track_source,
                env_var=None,
                clearable=True,
                help=str(music_spec["help"]),
                options=CATEGORY_MUSIC_OPTIONS,
            )
        return UserConfig(fields=tuple(values[path] for path in _FIELD_SPECS))

    @staticmethod
    def _onboarding_source(stored_onboarding: Mapping[str, Any]) -> ConfigSource:
        """The layer the onboarding decision came from."""
        return ConfigSource.YAML if stored_onboarding else ConfigSource.DEFAULT

    @staticmethod
    def _focus_background(stored_focus: Mapping[str, Any]) -> tuple[str, ConfigSource]:
        """Return the default background image and the layer it came from.

        The layers are environment -> YAML -> nothing. There is no
        built-in default image: an unset default means "no
        background", and the overlay paints its gradient (ADR-045).
        An empty value in a layer counts as unset, the way the other
        string fields read a blank entry as absent, so the chain
        walks on.
        """
        env_url = os.environ.get(FOCUS_BACKGROUND_URL_ENV_VAR)
        if env_url is not None and env_url != "":
            return env_url, ConfigSource.ENVIRONMENT
        if FOCUS_BACKGROUND_KEY in stored_focus:
            url = stored_focus[FOCUS_BACKGROUND_KEY]
            if isinstance(url, str) and url != "":
                return url, ConfigSource.YAML
        return "", ConfigSource.DEFAULT

    @staticmethod
    def _focus_music_track(stored_focus: Mapping[str, Any]) -> tuple[str, ConfigSource]:
        """Return the default music track and the layer it came from.

        The layers are environment -> YAML -> nothing (ADR-049).
        There is no built-in default track: an unset track means
        silence, and the account opts in. An empty value in a layer
        counts as unset, the rule every other field of the document
        follows.
        """
        env_track = os.environ.get(FOCUS_MUSIC_TRACK_ENV_VAR)
        if env_track is not None and env_track != "":
            return env_track, ConfigSource.ENVIRONMENT
        if FOCUS_MUSIC_TRACK_KEY in stored_focus:
            track = stored_focus[FOCUS_MUSIC_TRACK_KEY]
            if isinstance(track, str) and track != "":
                return track, ConfigSource.YAML
        return "", ConfigSource.DEFAULT

    @staticmethod
    def _focus_music_autoplay(stored_focus: Mapping[str, Any]) -> tuple[bool, ConfigSource]:
        """Return whether the music autoplays, and the layer it came from.

        The music starts by itself (ADR-049): an account that has
        said nothing has the music on, and an account that wants the
        button to start it turns the switch off.
        """
        if FOCUS_MUSIC_AUTOPLAY_KEY in stored_focus:
            value = stored_focus[FOCUS_MUSIC_AUTOPLAY_KEY]
            if isinstance(value, bool):
                return value, ConfigSource.YAML
        return True, ConfigSource.DEFAULT

    @staticmethod
    def _focus_category_music(
        stored_focus: Mapping[str, Any],
        key: str,
        default_value: str,
        default_source: ConfigSource,
    ) -> tuple[str, ConfigSource]:
        """Return a category's music track and the layer it came from.

        The chain is the category's own stored value, else the default
        track (ADR-049). There is no built-in association: the
        catalogue names the tracks, not the category they suit, so a
        category with no track of its own plays the default one.

        A stored value that is empty counts as unset, so the chain
        walks on instead of setting an empty track.
        """
        if key in stored_focus:
            track = stored_focus[key]
            if isinstance(track, str) and track != "":
                return track, ConfigSource.YAML
        return default_value, default_source

    @staticmethod
    def _focus_category_background(
        stored_focus: Mapping[str, Any],
        key: str,
        category: TimeLogCategory,
        default_value: str,
        default_source: ConfigSource,
    ) -> tuple[str, ConfigSource]:
        """Return a category's background image and the layer it came from.

        The chain is the category's own stored value, else the
        category's built-in association, else the default background
        (ADR-045).

        A stored value that is empty counts as unset, so the chain
        walks on instead of setting an empty image. A category at its
        association reports the built-in layer, so the layer badge
        stays exact.
        """
        if key in stored_focus:
            url = stored_focus[key]
            if isinstance(url, str) and url != "":
                return url, ConfigSource.YAML
        association = BUILTIN_CATEGORY_BACKGROUNDS.get(category)
        if association is not None:
            return association.value, ConfigSource.DEFAULT
        return default_value, default_source

    @staticmethod
    def _focus_duration(
        stored_focus: Mapping[str, Any],
        key: str,
        env_var: str,
        default: int,
    ) -> tuple[int, ConfigSource]:
        """Return a focus duration and the layer it came from.

        The layers are environment -> YAML -> built-in default. The
        built-in default is the length the app ships with: 25 minutes
        for the work session, 5 for the short break and 15 for the
        long one.

        A value that is not a length a session can have counts as
        unset, so the chain walks on, the rule every other field of
        the document follows.
        """
        env_value = os.environ.get(env_var)
        if env_value is not None and env_value != "":
            minutes = _focus_minutes(env_value)
            if minutes is not None:
                return minutes, ConfigSource.ENVIRONMENT
        if key in stored_focus:
            minutes = _focus_minutes(stored_focus[key])
            if minutes is not None:
                return minutes, ConfigSource.YAML
        return default, ConfigSource.DEFAULT

    @staticmethod
    def _quick_action_items(stored_quick_actions: Mapping[str, Any]) -> tuple[str, ConfigSource]:
        """Return the quick action list and the layer it came from.

        The list is one string: the ids of the actions, separated by
        commas (ADR-055). There is no environment override: the list
        is the account's own choice.

        The key's presence tells "unset" from "chosen nothing": an
        absent key is the app's own list, and a stored empty string
        is an empty selection.
        """
        if QUICK_ACTIONS_ITEMS_KEY not in stored_quick_actions:
            return "", ConfigSource.DEFAULT
        value = stored_quick_actions[QUICK_ACTIONS_ITEMS_KEY]
        if not isinstance(value, str):
            return "", ConfigSource.YAML
        return value, ConfigSource.YAML

    @staticmethod
    def _session_types_items(stored_session_types: Mapping[str, Any]) -> tuple[str, ConfigSource]:
        """Return the session types list and the layer it came from.

        The list is one string holding a JSON array (ADR-056). There
        is no environment override: the types are the account's own
        definitions.

        The key's presence tells "unset" from "no types yet": an
        absent key is the account that has said nothing, and a stored
        empty string is the account with no types of its own.
        """
        if SESSION_TYPES_ITEMS_KEY not in stored_session_types:
            return "", ConfigSource.DEFAULT
        value = stored_session_types[SESSION_TYPES_ITEMS_KEY]
        if not isinstance(value, str):
            return "", ConfigSource.YAML
        return value, ConfigSource.YAML

    @staticmethod
    def _recurrence_count(stored_recurrence: Mapping[str, Any]) -> tuple[int, ConfigSource]:
        """Return the effective recurrence count and its layer."""
        env_count = os.environ.get(RECURRENCE_COUNT_ENV_VAR)
        if env_count is not None and env_count != "":
            try:
                return int(env_count), ConfigSource.ENVIRONMENT
            except ValueError:
                pass
        if "default_materialized_future_count" in stored_recurrence:
            try:
                return int(stored_recurrence["default_materialized_future_count"]), ConfigSource.YAML
            except (TypeError, ValueError):
                pass
        return DEFAULT_MATERIALIZED_FUTURE_COUNT, ConfigSource.DEFAULT

    # ----- The patch (ADR-038 convention P) -----------------------------

    def patch_config(self, patch: Mapping[str, Mapping[str, Any] | None]) -> UserConfig:
        """Apply a patch to the user's configuration.

        The patch is a nested mapping of sections to keys. The rules
        are the convention's:

        - a section that is absent is untouched;
        - a section that is present is merged, key by key;
        - a key that is absent inside a section is untouched;
        - an explicit ``null`` clears the field, when the field is
          clearable;
        - an explicit ``null`` for a section clears the whole section;
        - an unknown section or key is a 422;
        - a ``null`` for a field that is not clearable is a 422.

        Args:
            patch: The sections to patch.

        Returns:
            The configuration document after the patch.

        Raises:
            ConfigFieldError: When the patch names an unknown field,
                clears a field that cannot be cleared, or carries a
                value the field's validator rejects. Nothing is
                written in that case.
        """
        raw = read_config_yaml(self.config_path)
        for section, values in patch.items():
            if section not in SECTIONS:
                raise ConfigFieldError(f"unknown section: {section}")
            if values is None:
                # An explicit null for a section clears the section.
                raw.pop(section, None)
                continue
            if not isinstance(values, Mapping):
                raise ConfigFieldError(f"{section} must be an object")
            stored = raw.get(section)
            if not isinstance(stored, dict):
                stored = {}
            for key, value in values.items():
                path = f"{section}.{key}"
                spec = _FIELD_SPECS.get(path)
                if spec is None:
                    raise ConfigFieldError(f"unknown field: {path}")
                if spec.get("readonly"):
                    raise ConfigFieldError(f"{path} is read-only")
                if value is None:
                    if not spec["clearable"]:
                        raise ConfigFieldError(f"{path} cannot be empty")
                    stored.pop(key, None)
                    continue
                stored[key] = self._validate_value(path, spec, value)
            raw[section] = stored
        write_config_yaml(self.config_path, raw)
        return self.user_config()

    @staticmethod
    def _validate_value(path: str, spec: Mapping[str, Any], value: Any) -> Any:
        """Return the validated value of a patched field.

        A validator that refuses the value raises
        :class:`ConfigFieldError`, so the API turns it into a 422 and
        not a 500: a rejected value is a user mistake, not a bug
        (ADR-037 section 3a).
        """
        kind = spec["type"]
        if kind == "string":
            if not isinstance(value, str):
                raise ConfigFieldError(f"{path} must be a string")
            if path == "ntfy.url":
                return _validated(validate_ntfy_url, value)
            if path == "ntfy.topic":
                return _validated(validate_ntfy_topic, value)
            if path == QUICK_ACTIONS_ITEMS_PATH:
                return _validate_quick_action_items(path, value)
            if path == SESSION_TYPES_ITEMS_PATH:
                return _validate_session_types_items(path, value)
            return value
        if kind == "background":
            if not isinstance(value, str):
                raise ConfigFieldError(f"{path} must be a string")
            return _validated(validate_focus_background_url, value)
        if kind == "music":
            if not isinstance(value, str):
                raise ConfigFieldError(f"{path} must be a string")
            return _validated(validate_focus_music_track, value)
        if kind == "integer":
            if isinstance(value, bool) or not isinstance(value, int):
                raise ConfigFieldError(f"{path} must be an integer")
            if path == "recurrence.default_materialized_future_count" and not (1 <= value <= 100):
                raise ConfigFieldError(f"{path} must be between 1 and 100")
            if path in FOCUS_DURATION_PATHS and not (MIN_FOCUS_DURATION_MINUTES <= value <= MAX_FOCUS_DURATION_MINUTES):
                raise ConfigFieldError(
                    f"{path} must be between {MIN_FOCUS_DURATION_MINUTES} and {MAX_FOCUS_DURATION_MINUTES}"
                )
            return value
        if kind == "boolean":
            if not isinstance(value, bool):
                raise ConfigFieldError(f"{path} must be a boolean")
            return value
        raise ConfigFieldError(f"unknown field: {path}")
