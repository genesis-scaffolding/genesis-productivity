"""Copy for the onboarding wizard.

The prose lives in one JSON file, ``genesis/onboarding/copy.json``,
so the Python wizard and the SPA read the same words (ADR-032, as
amended in the Vite + React SPA port). This module is the Python
accessor for it; the SPA imports the file through the Vite alias
``@onboarding-copy``.

The accessor's public surface is unchanged: ``PROFILE_PROMPTS`` and
``STEP_COPY``.
"""

from __future__ import annotations

from genesis.onboarding.copy import profile_prompts, step_copy
from genesis.onboarding.state import OnboardingStep

PROFILE_PROMPTS = profile_prompts()
"""The prompt used as the textarea placeholder on the profile step."""

STEP_COPY: dict[OnboardingStep, dict[str, str]] = {step: step_copy(step) for step in OnboardingStep}
"""One entry per wizard step: a title and a markdown body."""


__all__ = ["PROFILE_PROMPTS", "STEP_COPY"]
