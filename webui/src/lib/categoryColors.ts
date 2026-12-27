/**
 * The category colors, in one place.
 *
 * The daily activity chart and the life-balance composition chart both
 * draw the ten categories, so the palette and the order live here, not
 * in each component. The classes are tailwind color utilities, so dark
 * mode works off the same names.
 */

import type { TimeLogCategory } from "@/lib/focus";

/** The categories, in the order they stack and list. */
export const CATEGORY_ORDER: ReadonlyArray<TimeLogCategory> = [
  "work",
  "learning",
  "workout",
  "family",
  "personal",
  "housework",
  "break",
  "sleep",
  "play",
  "other",
];

/** The SVG fill of every category. */
export const CATEGORY_FILL: Record<string, string> = {
  work: "fill-brand",
  learning: "fill-violet-500",
  workout: "fill-emerald-500",
  family: "fill-rose-500",
  personal: "fill-amber-500",
  housework: "fill-orange-600",
  break: "fill-teal-400",
  sleep: "fill-purple-400",
  play: "fill-sky-500",
  other: "fill-ink-muted",
};

/** The legend swatch of every category. */
export const CATEGORY_SWATCH: Record<string, string> = {
  work: "bg-brand",
  learning: "bg-violet-500",
  workout: "bg-emerald-500",
  family: "bg-rose-500",
  personal: "bg-amber-500",
  housework: "bg-orange-600",
  break: "bg-teal-400",
  sleep: "bg-purple-400",
  play: "bg-sky-500",
  other: "bg-ink-muted",
};

/**
 * The color value of every category, for chart libraries.
 *
 * Recharts draws its shapes with a `fill`, not a class, so it needs
 * a color value here. The brand and the muted ink are CSS variables,
 * so they track dark mode; the rest are the tailwind palette values
 * behind the classes above.
 */
export const CATEGORY_HEX: Record<string, string> = {
  work: "var(--brand)",
  learning: "#8b5cf6",
  workout: "#10b981",
  family: "#f43f5e",
  personal: "#f59e0b",
  housework: "#ea580c",
  break: "#2dd4bf",
  // Not indigo: indigo sits next to the brand blue in hue and
  // lightness, and work and sleep read as one family. Purple is
  // free in this palette and reads as night against work's blue.
  sleep: "#c084fc",
  play: "#0ea5e9",
  other: "var(--ink-muted)",
};

/** The fill of a category, by its wire value. Unknown values fall to `other`. */
export function categoryFill(category: string): string {
  return CATEGORY_FILL[category] ?? "fill-ink-muted";
}
