"""Validation for the settings the Settings page can edit.

The rules are ntfy's own: the topic is a path segment of the
publish URL, so it may only contain letters, numbers, underscores
and dashes, and it is capped at 64 characters. The server URL has
to be an http(s) URL with a host.

The focus background is a reference: an http(s) URL or an
app-relative path, the app's own backgrounds among them (ADR-045).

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


def validate_focus_background_url(value: str) -> str:
    """Return the validated focus overlay background image reference.

    The reference of the image the fullscreen focus overlay draws
    behind its clock. It is one of two things (ADR-045):

    - an absolute http(s) URL, the remote image that has always been
      possible;
    - an app-relative path, one of the app's own backgrounds, for
      example ``/backgrounds/default.jpg``.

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
    url = value.strip()
    if not url:
        return ""
    if any(char.isspace() for char in url):
        raise ValueError("The background image URL cannot contain spaces.")
    if url.startswith("//"):
        raise ValueError("The background image URL cannot start with //.")
    if "://" in url:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            raise ValueError("The background image URL must start with http:// or https://.")
        if not parsed.netloc:
            raise ValueError(
                "The background image URL must include a host, for example https://picsum.photos/2560/1440."
            )
        return url
    if not url.startswith("/"):
        raise ValueError(
            "The background image URL must be an http(s) URL or an app-relative path, "
            "for example /backgrounds/default.jpg."
        )
    if _leaves_the_root(url):
        raise ValueError("The background image URL must stay inside the app.")
    return url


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
