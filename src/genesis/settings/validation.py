"""Validation for the settings the Settings page can edit.

The rules are ntfy's own: the topic is a path segment of the
publish URL, so it may only contain letters, numbers, underscores
and dashes, and it is capped at 64 characters. The server URL has
to be an http(s) URL with a host.

The focus background is a reference: an http(s) URL or an
app-relative path, the app's own backgrounds among them (ADR-045).
The focus music track is a reference of the same shape (ADR-049).

Every validator raises :class:`ValueError` with a message that is
meant to be shown to the user as is.

ADR-035.
"""

from __future__ import annotations

import re
from urllib.parse import urlparse

MAX_NTFY_TOPIC_LENGTH = 64
"""ntfy's own cap on the length of a topic name."""

_NTFY_TOPIC_PATTERN = re.compile(r"^[-_A-Za-z0-9]+$")
"""ntfy's own topic character set."""


def validate_ntfy_url(value: str) -> str:
    """Return the normalised ntfy server URL.

    Args:
        value: The URL the user typed.

    Returns:
        The URL without its trailing slash, so ``{url}/{topic}``
        never doubles the slash.

    Raises:
        ValueError: When the value is empty, holds whitespace,
            does not parse, is not http(s), or has no host. Nothing
            is written when this is raised.
    """
    url = value.strip()
    if not url:
        raise ValueError("Server URL cannot be empty.")
    if any(char.isspace() for char in url):
        raise ValueError("Server URL cannot contain spaces.")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Server URL must start with http:// or https://.")
    if not parsed.netloc:
        raise ValueError("Server URL must include a host, for example http://p3:8092.")
    try:
        _port = parsed.port
    except ValueError as exc:
        raise ValueError(f"Server URL has an invalid port: {exc}") from exc
    return url.rstrip("/") or url


def _validate_reference(value: str, noun: str, host_example: str, path_example: str) -> str:
    """Return the validated value of a reference field.

    The shared rules of the two reference fields of the focus
    section: the background image and the music track (ADR-045,
    ADR-049). The wording is the same for both, so the messages do
    not drift; only the noun and the examples differ.

    Args:
        value: The reference the user typed.
        noun: What the reference names, for the messages.
        host_example: An example of a URL with a host.
        path_example: An example of an app-relative path.

    Returns:
        The value, stripped of surrounding whitespace. The empty
        value is returned as is: it is the unset value, not a
        mistake.

    Raises:
        ValueError: When the value holds whitespace, is an absolute
            URL that is not http(s) or has no host, is
            scheme-relative, or is a path that leaves the app's root.
    """
    url = value.strip()
    if not url:
        return ""
    if any(char.isspace() for char in url):
        raise ValueError(f"The {noun} URL cannot contain spaces.")
    if url.startswith("//"):
        raise ValueError(f"The {noun} URL cannot start with //.")
    if "://" in url:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            raise ValueError(f"The {noun} URL must start with http:// or https://.")
        if not parsed.netloc:
            raise ValueError(f"The {noun} URL must include a host, for example {host_example}.")
        return url
    if not url.startswith("/"):
        raise ValueError(f"The {noun} URL must be an http(s) URL or an app-relative path, for example {path_example}.")
    if _leaves_the_root(url):
        raise ValueError(f"The {noun} URL must stay inside the app.")
    return url


def validate_focus_background_url(value: str) -> str:
    """Return the validated focus overlay background image reference.

    The reference of the image the fullscreen focus overlay draws
    behind its clock. It is one of two things (ADR-045):

    - an absolute http(s) URL, the remote image that has always been
      possible;
    - an app-relative path, one of the app's own backgrounds, for
      example ``/backgrounds/default.gif``.

    The rule is the ntfy URL's minus the non-empty requirement: an
    empty value is valid and counts as unset, and a non-empty value
    may not hold whitespace. A scheme-relative URL and a path that
    leaves the app's root are refused. (ADR-044, ADR-045.)

    Args:
        value: The reference the user typed, or empty for the
            gradient.

    Returns:
        The value, stripped of surrounding whitespace. The empty
        value is returned as is: it is the unset value, not a
        mistake.

    Raises:
        ValueError: When the value holds whitespace, is an absolute
            URL that is not http(s) or has no host, is
            scheme-relative, or is a path that leaves the app's root.
            Nothing is written when this is raised.
    """
    return _validate_reference(
        value,
        "background image",
        "https://picsum.photos/2560/1440",
        "/backgrounds/default.gif",
    )


def validate_focus_music_track(value: str) -> str:
    """Return the validated focus overlay music track reference.

    The reference of the track the fullscreen focus overlay loops
    while it is up. It has the shape of the background's reference
    (ADR-049):

    - an absolute http(s) URL, for a track that lives somewhere
      else;
    - an app-relative path, one of the app's own tracks, for example
      ``/music/night-hum.mp3``.

    An empty value is valid and counts as unset: an account that has
    chosen no track has silence. The rules are the background's
    rules, and they live in one place, so the two messages do not
    drift.

    Args:
        value: The reference the user typed, or empty for silence.

    Returns:
        The value, stripped of surrounding whitespace. The empty
        value is returned as is: it is the unset value, not a
        mistake.

    Raises:
        ValueError: When the value holds whitespace, is an absolute
            URL that is not http(s) or has no host, is
            scheme-relative, or is a path that leaves the app's root.
            Nothing is written when this is raised.
    """
    return _validate_reference(
        value,
        "focus music",
        "https://example.com/night-hum.mp3",
        "/music/night-hum.mp3",
    )


def _leaves_the_root(path: str) -> bool:
    """True when a path walks above the app's root.

    The path is app-relative, so ``/backgrounds/../../etc/passwd``
    names a file outside the app and is refused.
    """
    depth = 0
    for part in path.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            depth -= 1
            if depth < 0:
                return True
            continue
        depth += 1
    return False


def validate_ntfy_topic(value: str) -> str:
    """Return the validated ntfy topic.

    Args:
        value: The topic the user typed.

    Returns:
        The topic, stripped of surrounding whitespace.

    Raises:
        ValueError: When the value is empty, holds characters ntfy
            does not accept in a topic name, or is longer than
            :data:`MAX_NTFY_TOPIC_LENGTH`. Nothing is written when
            this is raised.
    """
    topic = value.strip()
    if not topic:
        raise ValueError("Topic cannot be empty.")
    if len(topic) > MAX_NTFY_TOPIC_LENGTH:
        raise ValueError(f"Topic cannot be longer than {MAX_NTFY_TOPIC_LENGTH} characters.")
    if not _NTFY_TOPIC_PATTERN.match(topic):
        raise ValueError("Topic may only contain letters, numbers, underscores and dashes.")
    return topic
