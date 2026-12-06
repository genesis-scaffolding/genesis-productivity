import { describe, expect, it } from "vitest";

import { levelBand, type CurvePoint } from "./game";

/**
 * The level band.
 *
 * The curve is the API's: index 0 is level 1 and carries 0
 * cumulative XP, index 1 is level 2 and carries the XP that level 2
 * starts at.
 */
const CURVE: Array<CurvePoint> = [
  { level: 1, cumulative_xp: 0 },
  { level: 2, cumulative_xp: 30 },
  { level: 3, cumulative_xp: 80 },
  { level: 4, cumulative_xp: 150 },
];

describe("the level band", () => {
  it("starts at zero in the first band", () => {
    const band = levelBand(CURVE, 1, 0);

    expect(band.lower).toBe(0);
    expect(band.upper).toBe(30);
    expect(band.ratio).toBe(0);
  });

  it("measures the share of the band the stat has filled", () => {
    const band = levelBand(CURVE, 2, 55);

    expect(band.lower).toBe(30);
    expect(band.upper).toBe(80);
    expect(band.ratio).toBeCloseTo(0.5);
  });

  it("clamps a stat that is below the band", () => {
    const band = levelBand(CURVE, 2, 10);

    expect(band.ratio).toBe(0);
  });

  it("clamps a stat that is above the band", () => {
    const band = levelBand(CURVE, 2, 500);

    expect(band.ratio).toBe(1);
  });

  it("has no upper bound at the top level", () => {
    const band = levelBand(CURVE, 4, 150);

    expect(band.upper).toBeNull();
    expect(band.ratio).toBe(1);
  });

  it("copes with an empty curve", () => {
    const band = levelBand([], 1, 10);

    expect(band.ratio).toBe(1);
  });
});
