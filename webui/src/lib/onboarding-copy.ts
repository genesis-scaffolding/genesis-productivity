import copy from "@onboarding-copy";

/**
 * The onboarding wizard's copy.
 *
 * The words live in one JSON file, `src/genesis/onboarding/copy.json`,
 * so the Python wizard and the SPA read the same copy. The Vite alias
 * `@onboarding-copy` points at it; the Python side reads it through
 * `genesis.onboarding.copy`.
 */

export interface OnboardingStepCopy {
  title: string;
  body: string;
}

export interface OnboardingCopy {
  profile_prompts: string;
  steps: Record<string, OnboardingStepCopy>;
}

export const ONBOARDING_COPY = copy as OnboardingCopy;

/** The copy of one wizard step. An unknown step has no copy. */
export function onboardingStepCopy(step: string): OnboardingStepCopy {
  return ONBOARDING_COPY.steps[step] ?? { title: "", body: "" };
}
