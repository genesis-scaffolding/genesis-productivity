import { describe, expect, it } from "vitest";

import { cn } from "./utils";

/**
 * The type scale has to survive the merge.
 *
 * The class-name merge reads a Tailwind size it does not know as a
 * colour, so `text-micro text-ink-muted` used to merge down to
 * `text-ink-muted`: the size vanished and the text stayed at the
 * inherited 16px. Nothing failed. The picture was just wrong.
 */
describe("the type scale survives the merge", () => {
  const steps = ["micro", "label", "body", "lead", "title", "figure", "display"] as const;

  it.each(steps)("keeps text-%s next to a text colour", (step) => {
    const merged = cn(`text-${step}`, "text-ink-muted");
    expect(merged).toContain(`text-${step}`);
    expect(merged).toContain("text-ink-muted");
  });

  it.each(steps)("keeps text-%s next to a background colour", (step) => {
    const merged = cn(`text-${step}`, "bg-brand/10");
    expect(merged).toContain(`text-${step}`);
    expect(merged).toContain("bg-brand/10");
  });

  it("still drops a later size in favour of the earlier one", () => {
    expect(cn("text-body", "text-lead")).toBe("text-lead");
  });

  it("still merges the conditional classes", () => {
    const isActive = false;
    expect(cn("text-body", isActive && "text-title", "text-ink")).toBe("text-body text-ink");
  });
});
