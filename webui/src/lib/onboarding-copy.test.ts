import { describe, expect, it } from "vitest";

import { onboardingStepCopy, ONBOARDING_COPY } from "./onboarding-copy";

describe("the onboarding copy", () => {
  it("is the shared JSON file", () => {
    expect(Object.keys(ONBOARDING_COPY.steps).length).toBeGreaterThan(0);
    expect(ONBOARDING_COPY.profile_prompts.length).toBeGreaterThan(0);
  });

  it("has a title and a body per step", () => {
    const copy = onboardingStepCopy("purpose");
    expect(copy.title.length).toBeGreaterThan(0);
    expect(copy.body.length).toBeGreaterThan(0);
  });

  it("has no copy for an unknown step", () => {
    expect(onboardingStepCopy("nope")).toEqual({ title: "", body: "" });
  });
});
