"""The app's own static assets: the catalogue of focus backgrounds.

The fullscreen focus overlay draws a background image behind its
clock (ADR-044). Since ADR-045 the app owns those images: they ship
with it, they are served from its own origin, and the settings pick
one of them per category of session.

The catalogue is **declared**, not discovered: the label of an image
is a decision and not a derivation of its file name, so the picker
shows the names the images were given.

The files live in ``src/genesis/assets/backgrounds/``. An operator
can serve their own images instead by pointing
``GENESIS_BACKGROUNDS_DIR`` at a directory of their own.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKGROUNDS_DIR_ENV_VAR = "GENESIS_BACKGROUNDS_DIR"
"""The environment override for the directory the images are served from."""

BACKGROUNDS_URL_PREFIX = "/backgrounds"
"""The path the API mounts the background directory at."""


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


BUILTIN_BACKGROUNDS: tuple[BackgroundOption, ...] = (
    _option("Default", "default.jpg"),
    _option("Deep work", "deep-work.jpg"),
    _option("Reading", "reading.jpg"),
    _option("Nature", "nature.jpg"),
    _option("Break", "break.jpg"),
    _option("Workout", "workout.jpg"),
    _option("Night", "night.jpg"),
)
"""The images the app ships, in the order the picker shows them."""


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
