"""The wizard's copy, in one file.

The prose of the onboarding wizard lives in ``copy.json``, next to
this module. Python reads it through :func:`step_copy` and
:func:`profile_prompts`; the SPA imports the same file through the
Vite alias ``@onboarding-copy``.

One file, no endpoint, no drift: there is a single copy of the
wizard's words. ADR-032.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from .state import OnboardingStep

COPY_PATH = Path(__file__).with_name("copy.json")
"""The shared copy file."""


@lru_cache(maxsize=1)
def _document() -> dict:
    """Return the parsed copy file."""
    with COPY_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


def step_copy(step: OnboardingStep) -> dict[str, str]:
    """Return the title and the body of one wizard step.

    A step that is not in the file yields empty strings, so a new
    step never crashes the wizard.
    """
    steps = _document().get("steps") or {}
    entry = steps.get(step.value) or {}
    return {"title": entry.get("title", ""), "body": entry.get("body", "")}


def profile_prompts() -> str:
    """Return the prompt used as the textarea placeholder on the profile step."""
    return _document().get("profile_prompts", "")


__all__ = ["COPY_PATH", "profile_prompts", "step_copy"]
