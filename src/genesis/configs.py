"""Configuration management for the project.

Loads from YAML file, then applies environment variable overrides.
User is extracted from the config file path structure.

Priority (lowest to highest):
  1. YAML file
  2. Environment variables (e.g., GENESIS__DAV__PASSWORD)
"""

from __future__ import annotations

import os
import re
import socket
import tempfile
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path

import yaml
from pydantic import BaseModel, Field, PrivateAttr
from pydantic_settings import BaseSettings

# -----------------------------------------------------------------------------
# Module-level defaults
# -----------------------------------------------------------------------------

DEFAULT_APP_NAME = "genesis"
DEFAULT_USER = "default"

# Env var used by the CLI to hand the resolved config path to the UI subprocess.
# Both sides import this constant so they cannot drift.
CONFIG_PATH_ENV = "GENESIS__CONFIG_PATH"

DEFAULT_DAV_HOST = "127.0.0.1"
DEFAULT_DAV_PORT = 5232
DEFAULT_DAV_USERNAME = "genesis"
DEFAULT_DAV_PASSWORD = "genesis-local"

DEFAULT_CONFIG_HOME = Path.home() / ".config"
DEFAULT_DATA_HOME = Path.home() / ".local" / "share"
DEFAULT_STATE_HOME = Path.home() / ".local" / "state"
DEFAULT_CACHE_HOME = Path.home() / ".cache"

# ntfy defaults. ADR-027.
DEFAULT_NTFY_URL = "http://p3:8092"
DEFAULT_NTFY_TOPIC_HOST = "localhost"

# Environment variables that override the ntfy settings. ADR-027,
# ADR-035. Both sides (the loader and the Settings page) use these
# constants so they cannot drift.
NTFY_URL_ENV_VAR = "GENESIS__NTFY__URL"
NTFY_TOPIC_ENV_VAR = "GENESIS__NTFY__TOPIC"

# Recurrent-task defaults. ADR-033.
DEFAULT_MATERIALIZED_FUTURE_COUNT = 1
"""Default number of future occurrences kept materialized per series."""

# Session settings. ADR-037 section 3a.
#
# The signed session cookie is the SPA's credential, so the two
# deployment-level knobs of the session live here: whether the
# cookie carries ``Secure``, and the origins that are allowed to
# send a cookie-authenticated mutating request.
SESSION_SECURE_COOKIE_ENV_VAR = "GENESIS__SESSION__SECURE_COOKIE"
SESSION_ALLOWED_ORIGINS_ENV_VAR = "GENESIS__SESSION__ALLOWED_ORIGINS"


# -----------------------------------------------------------------------------
# Configuration layers
# -----------------------------------------------------------------------------


class ConfigSource(StrEnum):
    """The layer a configuration value was resolved from.

    ADR-035. The Settings page shows the layer of every value it
    renders, so the user can tell what an edit overrides and what
    still wins after a restart.
    """

    ENVIRONMENT = "environment"
    YAML = "yaml"
    DEFAULT = "default"


@dataclass(frozen=True)
class NtfyLayers:
    """The effective ntfy values and the layer each one came from.

    ADR-035. ``topic`` is empty when no layer set one; the runtime
    default (``genesis-<safe-host>-<user>``) applies then and
    ``topic_source`` is :attr:`ConfigSource.DEFAULT`.
    """

    url: str
    url_source: ConfigSource
    topic: str
    topic_source: ConfigSource


# -----------------------------------------------------------------------------
# Pydantic models
# -----------------------------------------------------------------------------


class Paths(BaseModel):
    """XDG-based paths for the application.

    Most paths are resolved relative to ``<xdg_base>/<app_name>/<user>/``
    so that per-user config, cache, and state stay isolated on disk.

    Three fields are SHARED across users: ``radicale_root``,
    ``journal_root``, and ``api_secret_key``. They live under
    ``<xdg_data>/<app_name>/`` so one Radicale instance and one
    JWT signing key serve every account (ADR-019).

    ``profile_root`` is per-user (ADR-025): each account gets its
    own profile and life-story files. Resolves under
    ``<xdg_data>/<app_name>/<user>/profile``.
    """

    config: Path = Field(description="Directory for config files (per-user).")
    data: Path = Field(description="Directory for persistent data (per-user).")
    state: Path = Field(description="Directory for logs and runtime state (per-user).")
    cache: Path = Field(description="Directory for cache files (per-user).")
    radicale_root: Path = Field(
        description="Shared Radicale data root. One Radicale serves all users.",
    )
    journal_root: Path = Field(
        description="Shared root under which each user gets a per-user journal subdir.",
    )
    api_secret_key: Path = Field(
        description="Shared JWT signing key. Rotating it invalidates every user's tokens.",
    )
    profile_root: Path = Field(
        description="Per-user profile directory. Resolves under data/, namespaced by user.",
    )


class DAV(BaseModel):
    """CalDAV and CardDAV connection settings."""

    host: str = Field(default=DEFAULT_DAV_HOST, description="DAV server host.")
    port: int = Field(default=DEFAULT_DAV_PORT, description="DAV server port.")
    username: str = Field(default="", description="Username for DAV authentication.")
    password: str = Field(default="", description="Password for DAV authentication.")

    @property
    def server_url(self) -> str:
        """Construct server URL from host and port."""
        return f"http://{self.host}:{self.port}"


class StatConfig(BaseModel):
    """One stat tracked by the game layer (ADR-026).

    Attributes:
        id: Stable identifier referenced by XP events and game
            facade calls. Snake_case ASCII; renaming an id is a
            breaking change to stored events.
        name: Display name shown in the UI. Renaming is safe; it
            does not affect event storage.
    """

    id: str
    name: str


# Default stat set from the Real-Life-Persona-System design note.
# Editable per-user via configs.yaml; this is just the starter.
DEFAULT_GAME_STATS: list[StatConfig] = [
    StatConfig(id="courage", name="Courage"),
    StatConfig(id="discipline", name="Discipline"),
    StatConfig(id="charisma", name="Charisma"),
    StatConfig(id="knowledge", name="Knowledge"),
    StatConfig(id="vitality", name="Vitality"),
]


class GameConfig(BaseModel):
    """Life-gamification layer settings (ADR-026).

    ``enabled`` gates every aspect of the layer: when False, the
    game facade raises ``GameDisabled`` and no XP events are
    written. ``stats`` is the set of stats the user tracks; per-user
    defaults from ``DEFAULT_GAME_STATS``.

    Level labels, the XP curve, and per-event XP magnitudes are
    intentionally NOT configurable per user — they are hardcoded
    constants in ``genesis.game``. Changing them is a code release.
    """

    enabled: bool = True
    stats: list[StatConfig] = Field(default_factory=lambda: list(DEFAULT_GAME_STATS))


class RecurrenceConfig(BaseModel):
    """Recurrent-task settings. ADR-033.

    ``default_materialized_future_count`` is the per-user default for
    how many future occurrences a new series keeps materialized ahead
    of its current occurrence. It applies only to series created
    *after* the value changes; an existing series keeps its own
    persisted count.

    The valid range is 1 through 100. The upper bound keeps a
    malformed request from asking the server for an unbounded number
    of CalDAV writes.
    """

    default_materialized_future_count: int = Field(
        default=DEFAULT_MATERIALIZED_FUTURE_COUNT,
        ge=1,
        le=100,
        description="Future occurrences kept materialized per new series.",
    )


class SessionConfig(BaseModel):
    """The session cookie's settings. ADR-037 section 3a.

    ``secure_cookie`` decides whether the session cookie carries the
    ``Secure`` attribute. It is **off by default** and it is an
    explicit configuration value, never derived from
    ``request.url.scheme``: uvicorn only honours ``X-Forwarded-Proto``
    from a trusted peer, so a derived value fails silently towards
    ``http`` exactly when TLS is terminated at the ingress. A
    ``Secure`` cookie is also rejected by the browser when it arrives
    over plain HTTP, which is the LAN path (``http://p3:8765``).

    ``allowed_origins`` is the escape hatch for a deployment where
    the SPA and the API are on different origins: an origin listed
    here may send a cookie-authenticated mutating request even when
    it does not match the request's ``Host`` header.
    """

    secure_cookie: bool = Field(
        default=False,
        description="Set the Secure attribute on the session cookie. Off by default.",
    )
    allowed_origins: list[str] = Field(
        default_factory=list,
        description="Origins allowed to send a cookie-authenticated mutating request.",
    )


class NtfyConfig(BaseModel):
    """ntfy notification server settings. ADR-027.

    ``url`` is the ntfy server base URL. ``topic`` is the channel
    name the focus page POSTs to. Both are per-user because
    ``configs.yaml`` is per-user; a user can override the URL
    when running ntfy on a different host, and can override the
    topic to disambiguate two machines sharing one ntfy server.

    Topic defaults are resolved at Facade construction time (see
    :meth:`resolved_topic` and ``_build_ntfy`` below): when the
    field is empty, the runtime default is
    ``genesis-<safe-host>-<user>``. The field stays empty in
    YAML/env to signal "use the default".
    """

    url: str = Field(default=DEFAULT_NTFY_URL, description="ntfy server base URL.")
    topic: str = Field(default="", description="ntfy topic name. Empty means use the runtime default.")

    def resolved_topic(self, user: str) -> str:
        """Return the topic to POST to, resolving the default when empty.

        The default is ``genesis-<safe_host>-<user>``. ``user``
        is the per-user namespace, supplied by the caller
        (``Configs.user``); the safe host comes from
        :func:`_safe_hostname`.
        """
        if self.topic:
            return self.topic
        return default_ntfy_topic(user)


def default_ntfy_topic(user: str) -> str:
    """Return the runtime default ntfy topic for ``user``.

    The default is ``genesis-<safe_host>-<user>``. It is the
    fallback for a user who never sets an explicit topic, and it
    tracks the hostname, which is a container id when the app runs
    in a container. ADR-027, ADR-035.
    """
    return f"genesis-{_safe_hostname()}-{user}"


def _safe_hostname() -> str:
    """Return a normalised hostname suitable for the ntfy topic.

    Lowercases the first label of ``socket.gethostname()`` and
    restricts it to ``[a-z0-9-]``. Falls back to
    :data:`DEFAULT_NTFY_TOPIC_HOST` on any failure (empty
    hostname, ``socket.error``, no alphanumerics left after
    sanitisation).

    Used by :meth:`NtfyConfig.resolved_topic` so two machines
    sharing one ntfy server get different topic names by default
    (FQDN suffixes and docker / kubernetes suffixes are dropped).
    """
    try:
        raw = socket.gethostname() or ""
    except OSError:
        return DEFAULT_NTFY_TOPIC_HOST
    first = raw.split(".", 1)[0].lower()
    cleaned = re.sub(r"[^a-z0-9-]", "-", first).strip("-")
    return cleaned or DEFAULT_NTFY_TOPIC_HOST


class Configs(BaseSettings):
    """Root configuration object.

    Loads from YAML file (if exists), then applies environment variable overrides.
    User is derived from the config file path.

    Environment variables use double-underscore separator:
      e.g. GENESIS__DAV__SERVER_URL, GENESIS__PATHS__DATA
    """

    app_name: str = Field(default=DEFAULT_APP_NAME)
    user: str = Field(default=DEFAULT_USER)
    paths: Paths = Field(description="XDG-based directory paths.")
    dav: DAV = Field(description="CalDAV and CardDAV settings.")
    game: GameConfig = Field(default_factory=GameConfig)
    ntfy: NtfyConfig = Field(default_factory=NtfyConfig)
    recurrence: RecurrenceConfig = Field(default_factory=RecurrenceConfig)
    session: SessionConfig = Field(default_factory=SessionConfig)

    model_config = {
        "extra": "ignore",
    }

    _yaml_path: Path = PrivateAttr()

    def __init__(
        self,
        yaml_path: str | Path | None = None,
        **kwargs,
    ) -> None:
        # Determine yaml_path
        if yaml_path is None:
            config_home = os.environ.get("XDG_CONFIG_HOME", str(DEFAULT_CONFIG_HOME))
            yaml_path = Path(config_home) / DEFAULT_APP_NAME / DEFAULT_USER / "configs.yaml"
        else:
            yaml_path = Path(yaml_path).resolve()

        # Extract user from path
        user = _extract_user(yaml_path)

        # Load YAML if exists
        yaml_data = read_config_yaml(yaml_path)

        # Build paths scoped to genesis/<user>/
        yaml_data["paths"] = _build_paths(yaml_data, user)

        # Build dav config
        yaml_data["dav"] = _build_dav(yaml_data, user)

        # Build ntfy config
        yaml_data["ntfy"] = _build_ntfy(yaml_data)

        # Build recurrence config
        yaml_data["recurrence"] = _build_recurrence(yaml_data)

        # Build session config
        yaml_data["session"] = _build_session(yaml_data)

        # Merge: yaml_data < env_vars < explicit kwargs
        merged = {**yaml_data, **kwargs}
        merged["user"] = user

        super().__init__(**merged)

        self._yaml_path = yaml_path

    @property
    def yaml_path(self) -> Path:
        """The configs.yaml file this configuration was loaded from.

        ADR-035: a writer needs the exact path the loader used, so
        it never has to re-derive it from the user name.
        """
        return self._yaml_path


# -----------------------------------------------------------------------------
# Helper functions
# -----------------------------------------------------------------------------


def _extract_user(yaml_path: Path | None) -> str:
    """Extract user from yaml_path directory structure.

    Expected: <xdg_config_home>/genesis/<user>/configs.yaml
    Falls back to DEFAULT_USER if path doesn't match expected pattern.

    The check for `user != "configs.yaml"` keeps backward compatibility with
    the legacy flat path (~/.config/genesis/configs.yaml). With the implicit
    default path now scoped under genesis/default/, this branch only fires
    for legacy paths passed explicitly.
    """
    if yaml_path is None:
        return DEFAULT_USER

    parts = yaml_path.parts
    try:
        # Match the LAST occurrence: the app dir is the innermost one. A
        # first-occurrence match breaks when an ancestor directory is also
        # named after the app, e.g. the Docker image user "genesis" whose
        # home is /home/genesis -> /home/genesis/.config/genesis/<user>/
        # configs.yaml would extract ".config" as the user.
        genesis_idx = len(parts) - 1 - parts[::-1].index(DEFAULT_APP_NAME)
        if len(parts) >= genesis_idx + 2:
            user = parts[genesis_idx + 1]
            if user != "configs.yaml":
                return user
    except ValueError:
        pass

    return DEFAULT_USER


def resolve_config_path(user: str | None = None) -> Path:
    """Resolve a user name to a config file path.

    Always returns an explicit path under
    <xdg_config_home>/genesis/<user>/configs.yaml.

    For the default user, creates the parent directory and seeds an empty
    configs.yaml at the resolved path if it does not already exist. For
    other users, only the parent directory is created; the configs.yaml
    is left for the user to provide (defaults apply if absent).

    Args:
        user: User name. None or empty string resolves to DEFAULT_USER.

    Returns:
        Absolute path to the configs.yaml file. The parent directory
        always exists after this call.
    """
    if user is None or user == "":
        user = DEFAULT_USER

    config_home = os.environ.get("XDG_CONFIG_HOME", str(DEFAULT_CONFIG_HOME))
    config_path = Path(config_home) / DEFAULT_APP_NAME / user / "configs.yaml"

    config_path.parent.mkdir(parents=True, exist_ok=True)

    if user == DEFAULT_USER and not config_path.exists():
        config_path.write_text("")

    return config_path


def _build_paths(raw: dict, user: str) -> dict:
    """Build the paths dict.

    Per-user fields resolve under ``<xdg_base>/<app_name>/<user>/``.
    Shared fields (``radicale_root``, ``journal_root``,
    ``api_secret_key``) resolve under ``<xdg_data>/<app_name>/``
    so that one Radicale instance and one JWT signing key serve
    every account. YAML may override any field.
    """
    config_home = os.environ.get("XDG_CONFIG_HOME", str(DEFAULT_CONFIG_HOME))
    data_home = os.environ.get("XDG_DATA_HOME", str(DEFAULT_DATA_HOME))
    state_home = os.environ.get("XDG_STATE_HOME", str(DEFAULT_STATE_HOME))
    cache_home = os.environ.get("XDG_CACHE_HOME", str(DEFAULT_CACHE_HOME))

    user_prefix = f"{DEFAULT_APP_NAME}/{user}"
    shared_prefix = f"{data_home}/{DEFAULT_APP_NAME}"

    yaml_paths = raw.get("paths", {})
    config_base = yaml_paths.get("config") or f"{config_home}/{user_prefix}"
    data_base = yaml_paths.get("data") or f"{data_home}/{user_prefix}"
    state_base = yaml_paths.get("state") or f"{state_home}/{user_prefix}"
    cache_base = yaml_paths.get("cache") or f"{cache_home}/{user_prefix}"
    radicale_root = yaml_paths.get("radicale_root") or f"{shared_prefix}/radicale"
    journal_root = yaml_paths.get("journal_root") or f"{shared_prefix}/journals"
    api_secret_key = yaml_paths.get("api_secret_key") or f"{shared_prefix}/api_secret.key"
    profile_root = yaml_paths.get("profile_root") or f"{data_home}/{user_prefix}/profile"

    return {
        "config": config_base,
        "data": data_base,
        "state": state_base,
        "cache": cache_base,
        "radicale_root": radicale_root,
        "journal_root": journal_root,
        "api_secret_key": api_secret_key,
        "profile_root": profile_root,
    }


def _build_dav(raw: dict, user: str) -> dict:
    """Build the DAV config dict from YAML or defaults."""
    yaml_dav = raw.get("dav", {})
    return {
        "host": os.environ.get("GENESIS__DAV__HOST") or yaml_dav.get("host", DEFAULT_DAV_HOST),
        "port": int(os.environ.get("GENESIS__DAV__PORT") or yaml_dav.get("port", DEFAULT_DAV_PORT)),
        "username": os.environ.get("GENESIS__DAV__USERNAME")
        or yaml_dav.get("username", user),  # Default to extracted user
        "password": os.environ.get("GENESIS__DAV__PASSWORD") or yaml_dav.get("password", DEFAULT_DAV_PASSWORD),
    }


def _build_ntfy(raw: dict) -> dict:
    """Build the ntfy config dict from YAML or defaults. ADR-027.

    The resolution itself lives in :func:`resolve_ntfy_layers`, so
    the loader and the Settings page cannot drift. ``topic`` is
    empty when no layer set one; an empty topic means "use the
    runtime default" and is resolved by
    :meth:`NtfyConfig.resolved_topic` at Facade construction
    (when the username is known).
    """
    layers = resolve_ntfy_layers(raw)
    return {"url": layers.url, "topic": layers.topic}


def resolve_ntfy_layers(raw: dict) -> NtfyLayers:
    """Resolve the ntfy URL and topic and report the layer of each.

    The precedence is environment variable -> YAML -> built-in
    default (ADR-001). An empty environment variable counts as
    unset, the same way the loader treats it.

    The URL is stripped of its trailing slash, the same way the
    loader does, so ``{url}/{topic}`` never doubles the slash.
    ADR-035.
    """
    yaml_ntfy = raw.get("ntfy") or {}
    if not isinstance(yaml_ntfy, dict):
        yaml_ntfy = {}

    env_url = os.environ.get(NTFY_URL_ENV_VAR)
    yaml_url = yaml_ntfy.get("url")
    if env_url:
        url, url_source = env_url, ConfigSource.ENVIRONMENT
    elif yaml_url:
        url, url_source = yaml_url, ConfigSource.YAML
    else:
        url, url_source = DEFAULT_NTFY_URL, ConfigSource.DEFAULT
    url = url.rstrip("/") or DEFAULT_NTFY_URL

    env_topic = os.environ.get(NTFY_TOPIC_ENV_VAR)
    yaml_topic = yaml_ntfy.get("topic")
    if env_topic:
        topic, topic_source = env_topic, ConfigSource.ENVIRONMENT
    elif yaml_topic:
        topic, topic_source = yaml_topic, ConfigSource.YAML
    else:
        topic, topic_source = "", ConfigSource.DEFAULT

    return NtfyLayers(
        url=url,
        url_source=url_source,
        topic=topic,
        topic_source=topic_source,
    )


def read_config_yaml(path: str | Path) -> dict:
    """Read a configs.yaml file into a plain mapping.

    A missing file reads as an empty mapping. A file that is not
    valid YAML, or that parses to something other than a mapping,
    raises :class:`ValueError`.

    ADR-035: this is the reader behind both the loader and the
    Settings page, so the two cannot drift.
    """
    file_path = Path(path)
    if not file_path.exists():
        return {}
    try:
        with open(file_path) as handle:
            data = yaml.safe_load(handle) or {}
    except yaml.YAMLError as exc:
        raise ValueError(f"config file is not valid YAML: {file_path}: {exc}") from exc
    if not isinstance(data, dict):
        raise ValueError(f"config file is not a mapping: {file_path}")
    return data


def write_config_yaml(path: str | Path, data: dict) -> None:
    """Write a mapping to a configs.yaml file atomically.

    The payload goes to a temp file in the same directory and is
    then moved over the target with ``os.replace``, so a reader
    never sees a half-written file. The file mode is 0600. The
    temp file is removed when the write fails.

    ADR-035. Mirrors ``genesis.users.store.UserStore._write``.
    """
    file_path = Path(path)
    file_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".configs.", suffix=".yaml.tmp", dir=str(file_path.parent))
    try:
        with os.fdopen(fd, "w") as handle:
            yaml.safe_dump(data, handle, sort_keys=False)
        os.chmod(tmp, 0o600)
        os.replace(tmp, file_path)
    except Exception:
        # Best-effort cleanup; os.replace is atomic so the real
        # file is untouched on failure.
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise


def _build_session(raw: dict) -> dict:
    """Build the session config dict from YAML or the environment. ADR-037.

    The environment variables win over the YAML section: they are
    deployment settings, and a deployment sets them in the
    environment, not in a per-user file.

    ``GENESIS__SESSION__SECURE_COOKIE`` is a boolean ("true", "1",
    "yes", "on"); anything else is false. ``GENESIS__SESSION__ALLOWED_ORIGINS``
    is a comma-separated list of origins.
    """
    yaml_session = raw.get("session") or {}
    if not isinstance(yaml_session, dict):
        yaml_session = {}

    secure = yaml_session.get("secure_cookie", False)
    env_secure = os.environ.get(SESSION_SECURE_COOKIE_ENV_VAR)
    if env_secure is not None and env_secure != "":
        secure = parse_bool(env_secure, default=bool(secure))

    origins = yaml_session.get("allowed_origins") or []
    if isinstance(origins, str):
        origins = [origins]
    env_origins = os.environ.get(SESSION_ALLOWED_ORIGINS_ENV_VAR)
    if env_origins is not None and env_origins != "":
        origins = [item.strip() for item in env_origins.split(",") if item.strip()]

    return {
        "secure_cookie": bool(secure),
        "allowed_origins": [str(item) for item in origins],
    }


def parse_bool(value: str, *, default: bool = False) -> bool:
    """Parse a boolean environment variable.

    "true", "1", "yes" and "on" (in any case) are true; "false",
    "0", "no" and "off" are false. Anything else returns
    ``default``.
    """
    normalised = value.strip().lower()
    if normalised in ("true", "1", "yes", "on"):
        return True
    if normalised in ("false", "0", "no", "off"):
        return False
    return default


def load_session_config(config_path: str | Path | None = None) -> SessionConfig:
    """Return the session settings, environment variables winning.

    ``config_path`` is the user's ``configs.yaml``. When it is
    given, the file's ``session`` section is read too; the
    environment variables still win. This is the entry point the
    API uses: the login route needs ``secure_cookie`` and the CSRF
    check needs ``allowed_origins``.
    """
    raw: dict = {}
    if config_path is not None:
        try:
            raw = read_config_yaml(config_path)
        except (OSError, ValueError):
            raw = {}
    values = _build_session(raw)
    return SessionConfig(**values)


def _build_recurrence(raw: dict) -> dict:
    """Build the recurrence config dict from YAML or defaults. ADR-033.

    ``default_materialized_future_count`` resolves env var -> YAML ->
    ``DEFAULT_MATERIALIZED_FUTURE_COUNT``. The env var is read
    explicitly because this loader merges plain dicts; a nested
    settings field is not populated from the environment on its own.

    The raw value is passed through to the model, so a malformed
    value (a non-numeric environment variable, a count outside the
    accepted range) fails the pydantic validation of
    :class:`RecurrenceConfig` instead of raising a bare ``ValueError``
    from this function.
    """
    yaml_recurrence = raw.get("recurrence") or {}
    env_count = os.environ.get("GENESIS__RECURRENCE__DEFAULT_MATERIALIZED_FUTURE_COUNT")
    if env_count is not None and env_count != "":
        return {"default_materialized_future_count": env_count}
    return {
        "default_materialized_future_count": yaml_recurrence.get(
            "default_materialized_future_count",
            DEFAULT_MATERIALIZED_FUTURE_COUNT,
        )
    }
