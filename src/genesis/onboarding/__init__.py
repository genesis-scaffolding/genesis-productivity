"""The onboarding wizard's decision.

A new account goes from empty to populated through a seven-step
wizard. This package owns the wizard's own decision: whether the
bootstrap is finished and where the user is.

The decision lives in the ``onboarding`` section of the user's
configuration file. The legacy JSON state file
(``<state>/genesis/<user>/onboarding.json``) is read **once**, to
seed that section, and is ignored afterwards.

The module is a leaf: standard library plus pydantic. It knows
nothing about Streamlit, about the configs' internals, or about the
data the wizard creates.

See ADR-032.
"""

from .facade import OnboardingFacade
from .state import (
    STATE_FILENAME,
    STEP_ORDER,
    OnboardingDecision,
    OnboardingState,
    OnboardingStatus,
    OnboardingStep,
    decision_from_legacy_state,
    decision_from_section,
    legacy_state_is_pending,
    read_state,
    resolve_decision,
    section_from_decision,
    write_state,
)

__all__ = [
    "STATE_FILENAME",
    "STEP_ORDER",
    "OnboardingDecision",
    "OnboardingFacade",
    "OnboardingState",
    "OnboardingStatus",
    "OnboardingStep",
    "decision_from_legacy_state",
    "decision_from_section",
    "legacy_state_is_pending",
    "read_state",
    "resolve_decision",
    "section_from_decision",
    "write_state",
]
