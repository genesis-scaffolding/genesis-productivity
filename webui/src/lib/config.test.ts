import { describe, expect, it } from "vitest";

import { configEffectiveLabel, configSourceLabel, configStoredLabel, configValueLabel } from "./config";

/**
 * The configuration's wording.
 *
 * The settings page renders itself from the configuration document,
 * so the labels of the layers and of the values live in one place.
 */
describe("the configuration labels", () => {
  it("names the three layers", () => {
    expect(configSourceLabel("environment")).toBe("environment");
    expect(configSourceLabel("yaml")).toBe("configs.yaml");
    expect(configSourceLabel("default")).toBe("built-in default");
  });

  it("renders the effective value", () => {
    expect(configValueLabel("http://p3:8092")).toBe("http://p3:8092");
    expect(configValueLabel(3)).toBe("3");
    expect(configValueLabel(true)).toBe("on");
    expect(configValueLabel(false)).toBe("off");
    expect(configValueLabel(null)).toBe("not set");
  });

  it("renders the stored value", () => {
    expect(configStoredLabel("")).toBe("");
    expect(configStoredLabel(null)).toBe("not set");
    expect(configStoredLabel(false)).toBe("off");
  });

  it("names the gradient for an unset background", () => {
    expect(configEffectiveLabel("background", "")).toBe("the gradient");
    expect(configEffectiveLabel("background", null)).toBe("the gradient");
    expect(configEffectiveLabel("background", "/backgrounds/default.jpg")).toBe(
      "/backgrounds/default.jpg",
    );
    // Every other field keeps its own wording.
    expect(configEffectiveLabel("string", "")).toBe("");
    expect(configEffectiveLabel("string", null)).toBe("not set");
  });
});
