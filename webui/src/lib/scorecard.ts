/**
 * The scorecard's UI vocabulary.
 *
 * Pure helpers over the API's scorecard: the band edges (for the meter
 * ticks), the human words for a level, and the tone a level maps to.
 * No React here, so the mapping is testable in isolation.
 */

import type { CSSProperties } from "react";

/**
 * The level of a scorecard reading.
 *
 * The words the backend's bands emit: the maximise bands
 * (`missed`/`floor`/`good`), the sleep band (`short`/`long`), the
 * off-window band (`clean`/`minor`/`heavy`), the break band
 * (`low`/`high`), the count bands (`none`/`partial`/`full`), the
 * cycle band (`fast`/`okay`/`slow`) and the family band (`met`).
 *
 * The values are the API's wire values. The type lives in the leaf
 * layer, as the session categories do, so the API layer imports it.
 */
export type ScorecardLevel =
  | "missed"
  | "floor"
  | "good"
  | "short"
  | "long"
  | "clean"
  | "minor"
  | "heavy"
  | "low"
  | "high"
  | "none"
  | "partial"
  | "full"
  | "fast"
  | "okay"
  | "slow"
  | "met";

/**
 * The design's band edges, in the unit of each reading.
 *
 * They duplicate the backend's constants: the meters need the tick
 * positions in the browser, and the backend already emits the level,
 * so the UI only positions the ticks, it never re-decides a band.
 */
export const BANDS = {
  /** Work minutes per work day: floor / target. */
  dayWork: { floor: 100, target: 300 },
  /** Work minutes per work week: floor / target. */
  weekWork: { floor: 500, target: 1500 },
  /** Break ratio: the good band, and the top of the meter. */
  breakRatio: { low: 0.15, high: 0.25, top: 0.5 },
  /** Window utilisation: the good band, as a share of the 08-16 window. */
  window: { floor: 0.4, target: 0.62 },
  /** Sleep minutes: the good band. */
  sleep: { floor: 420, target: 480 },
} as const;

/** The tone a level renders as. `good` is green, `warn` is amber, the rest is neutral. */
export type LevelTone = "good" | "warn" | "neutral";

/**
 * The tone of a level.
 *
 * The palette is deliberately gentle (the metrics design: the scorecard
 * must not read as an accusation): below the band is amber, at or above
 * it is green, and the informational levels (clean, low, none, okay)
 * are neutral. Nothing is red.
 */
export function levelTone(level: ScorecardLevel): LevelTone {
  switch (level) {
    case "good":
    case "full":
    case "fast":
    case "met":
    case "clean":
      return "good";
    case "missed":
    case "floor":
    case "short":
    case "long":
    case "minor":
    case "heavy":
    case "high":
    case "low":
    case "partial":
    case "slow":
      return "warn";
    case "none":
    case "okay":
      return "neutral";
  }
}

/** The word the badge shows for a level. */
export function levelLabel(level: ScorecardLevel): string {
  switch (level) {
    case "missed":
      return "Below floor";
    case "floor":
      return "At floor";
    case "good":
      return "Good";
    case "short":
      return "Short";
    case "long":
      return "Long";
    case "clean":
      return "Clean";
    case "minor":
      return "Minor";
    case "heavy":
      return "Heavy";
    case "low":
      return "Low";
    case "high":
      return "High";
    case "none":
      return "None";
    case "partial":
      return "Partial";
    case "full":
      return "Full";
    case "fast":
      return "Fast";
    case "okay":
      return "Okay";
    case "slow":
      return "Slow";
    case "met":
      return "Met";
  }
}

/** The gap line of a maximise reading: the minutes to the next band, in
 * words. The bands are fixed, so the distance to the next level is the
 * instruction, without any generated advice.
 */
export function gapLine(
  minutes: number,
  floor: number,
  target: number,
): string | null {
  if (minutes < floor) return `${Math.round(floor - minutes)}m to floor`;
  if (minutes < target) return `${Math.round(target - minutes)}m to good`;
  return null;
}

/**
 * The label of a chart axis tick, in hours.
 *
 * The work and sleep charts measure minutes, but the axis reads in
 * hours (the design's unit for the day): a tick at 450 is `7.5h`, not
 * `7h 30m`, which would wrap in the narrow axis.
 */
export function formatAxisMinutes(minutes: number): string {
  if (minutes === 0) return "0";
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`;
}

/**
 * The ticks of a minutes axis: four divisions of the top, so the labels
 * are short and evenly spaced. The top is a multiple of the division.
 */
export function axisTicksFor(top: number): Array<number> {
  return [0, top / 4, top / 2, (top * 3) / 4, top];
}

/**
 * The style of a Recharts tooltip, from the page's tokens.
 *
 * Recharts hardcodes black item text (its default `itemStyle` is
 * `color: '#000'`), which reads as dark text on the dark panel in
 * dark theme. The panel background, the item text and the label text
 * are all token-based, so the tooltip follows the theme.
 */
export const CHART_TOOLTIP_CONTENT_STYLE: CSSProperties = {
  background: "var(--panel)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--ink)",
};

/** The item text of a Recharts tooltip, token-based. */
export const CHART_TOOLTIP_ITEM_STYLE: CSSProperties = {
  color: "var(--ink)",
};

/** The label text of a Recharts tooltip, token-based. */
export const CHART_TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: "var(--ink-muted)",
  margin: 0,
};
