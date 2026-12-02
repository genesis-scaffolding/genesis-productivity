"""Validation for the settings the Settings page can edit.

The rules are ntfy's own: the topic is a path segment of the
publish URL, so it may only contain letters, numbers, underscores
and dashes, and it is capped at 64 characters. The server URL has
to be an http(s) URL with a host.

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
