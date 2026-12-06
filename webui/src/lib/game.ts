/**
 * The game layer's pure helpers.
 *
 * The character page shows a stat's progress inside its level band:
 * the share of the current level the stat has filled. The curve is
 * the API's, the arithmetic is here, so the arithmetic can be tested
 * without a browser.
 */

/** One point of the XP curve: the cumulative XP of one level. */
export interface CurvePoint {
  level: number;
  cumulative_xp: number;
}

/** The band a stat's progress is measured against. */
export interface LevelBand {
  /** The cumulative XP at the start of the level. */
  lower: number;
  /** The cumulative XP the next level starts at, or null at the top. */
  upper: number | null;
  /** The share of the band the stat has filled, from 0 to 1. */
  ratio: number;
}

/**
 * Return the band a stat sits in.
 *
 * The curve is indexed by level: the first point is level 1 and
 * carries 0 cumulative XP. A stat below the first threshold is
 * clamped into the first band, and a stat at the top level has no
 * upper bound, so its band is full.
 */
export function levelBand(curve: Array<CurvePoint>, level: number, xp: number): LevelBand {
  if (curve.length === 0) {
    return { lower: 0, upper: null, ratio: 1 };
  }

  const index = Math.min(Math.max(level, 1), curve.length) - 1;
  const lower = curve[index]?.cumulative_xp ?? 0;
  const next = curve[index + 1];
  if (!next) {
    return { lower, upper: null, ratio: 1 };
  }

  const upper = next.cumulative_xp;
  const span = Math.max(1, upper - lower);
  const ratio = Math.min(1, Math.max(0, (xp - lower) / span));
  return { lower, upper, ratio };
}
