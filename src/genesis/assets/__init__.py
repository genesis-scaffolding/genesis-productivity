"""The app's own static assets: the catalogue of focus backgrounds.

The fullscreen focus overlay draws a background image behind its
clock (ADR-044). Since ADR-045 the app owns those images: they ship
with it, they are served from its own origin, and the settings pick
one of them per category of session.

The catalogue is **declared**, not discovered: the label of an image
is a decision and not a derivation of its file name, and the image a
category gets by default is a decision too (see
:data:`BUILTIN_CATEGORY_BACKGROUNDS`).

The files live in ``src/genesis/assets/backgrounds/``. An operator
can serve their own images instead by pointing
``GENESIS_BACKGROUNDS_DIR`` at a directory of their own.

Since ADR-048 the app owns its background music too: three tracks
that the fullscreen focus overlay loops while it is up. The music is
served the same way the images are (a declared catalogue, a static
mount of the app's own origin, a dev proxy), and the tracks live in
``src/genesis/assets/music/``. An operator can serve their own
tracks by pointing ``GENESIS_MUSIC_DIR`` at a directory of their own.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from ..category.enums import TimeLogCategory

BACKGROUNDS_DIR_ENV_VAR = "GENESIS_BACKGROUNDS_DIR"
"""The environment override for the directory the images are served from."""

BACKGROUNDS_URL_PREFIX = "/backgrounds"
"""The path the API mounts the background directory at."""

MUSIC_DIR_ENV_VAR = "GENESIS_MUSIC_DIR"
"""The environment override for the directory the tracks are served from."""

MUSIC_URL_PREFIX = "/music"
"""The path the API mounts the music directory at."""


@dataclass(frozen=True)
class BackgroundOption:
    """One background image the app ships.

    Attributes:
        value: What the settings store: the app-relative path of the
            image, which the browser resolves against the app's own
            origin.
        label: What the picker shows.
        file: The file name inside the backgrounds directory.
    """

    value: str
    label: str
    file: str


def _option(label: str, file: str) -> BackgroundOption:
    """One catalogue entry: the label, and the file it names."""
    return BackgroundOption(value=f"{BACKGROUNDS_URL_PREFIX}/{file}", label=label, file=file)


DEFAULT_BACKGROUND = _option("Default", "default.gif")
"""The image an account picks when it wants a default of its own."""

DEEP_WORK_BACKGROUND = _option("Deep work", "deep-work.gif")
READING_BACKGROUND = _option("Reading", "reading.gif")
NATURE_BACKGROUND = _option("Nature", "nature.gif")
BREAK_BACKGROUND = _option("Break", "break.gif")
WORKOUT_BACKGROUND = _option("Workout", "workout.gif")
NIGHT_BACKGROUND = _option("Night", "night.gif")
HOUSEWORK_BACKGROUND = _option("Housework", "housework.gif")

BUILTIN_BACKGROUNDS: tuple[BackgroundOption, ...] = (
    DEFAULT_BACKGROUND,
    DEEP_WORK_BACKGROUND,
    READING_BACKGROUND,
    NATURE_BACKGROUND,
    BREAK_BACKGROUND,
    WORKOUT_BACKGROUND,
    NIGHT_BACKGROUND,
    HOUSEWORK_BACKGROUND,
)
"""The images the app ships, in the order the picker shows them."""

BUILTIN_CATEGORY_BACKGROUNDS: dict[TimeLogCategory, BackgroundOption] = {
    TimeLogCategory.WORK: DEEP_WORK_BACKGROUND,
    TimeLogCategory.LEARNING: READING_BACKGROUND,
    TimeLogCategory.WORKOUT: WORKOUT_BACKGROUND,
    TimeLogCategory.FAMILY: BREAK_BACKGROUND,
    TimeLogCategory.HOUSEWORK: HOUSEWORK_BACKGROUND,
    TimeLogCategory.BREAK: BREAK_BACKGROUND,
    TimeLogCategory.SLEEP: NIGHT_BACKGROUND,
    TimeLogCategory.PLAY: NATURE_BACKGROUND,
}
"""The image a category gets when the account has not chosen one.

The mapping is **declared**, not derived: the image a category gets
is a decision, and not a rule about file names. Personal and other
have no association, so they take the default background (ADR-045).

An account that stores a background for a category overrides its
association; the association only fills the gap the account left.
"""


@dataclass(frozen=True)
class MusicOption:
    """One music track the app ships.

    Attributes:
        value: What the settings store: the app-relative path of
            the track, which the browser resolves against the app's
            own origin.
        label: What the picker shows.
        file: The file name inside the music directory.
    """

    value: str
    label: str
    file: str


def _track(label: str, file: str) -> MusicOption:
    """One catalogue entry: the label, and the file it names."""
    return MusicOption(value=f"{MUSIC_URL_PREFIX}/{file}", label=label, file=file)


FOCUS_FLOW_TRACK = _track("Focus Flow", "focus-flow.mp3")
DEEP_RAIN_TRACK = _track("Deep Rain", "deep-rain.mp3")
NIGHT_HUM_TRACK = _track("Night Hum", "night-hum.mp3")

BUILTIN_MUSIC: tuple[MusicOption, ...] = (
    FOCUS_FLOW_TRACK,
    DEEP_RAIN_TRACK,
    NIGHT_HUM_TRACK,
)
"""The tracks the app ships, in the order the picker shows them."""


def backgrounds_dir() -> Path:
    """The directory the background images are served from.

    The environment variable wins, so an operator can supply their
    own images without touching the app. Otherwise it is the
    package's own directory, the one the images ship in.
    """
    override = os.environ.get(BACKGROUNDS_DIR_ENV_VAR)
    if override:
        return Path(override).expanduser()
    return Path(__file__).resolve().parent / "backgrounds"


def music_dir() -> Path:
    """The directory the music tracks are served from.

    The environment variable wins, so an operator can supply their
    own tracks without touching the app. Otherwise it is the
    package's own directory, the one the tracks ship in.
    """
    override = os.environ.get(MUSIC_DIR_ENV_VAR)
    if override:
        return Path(override).expanduser()
    return Path(__file__).resolve().parent / "music"
