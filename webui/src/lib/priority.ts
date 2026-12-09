/**
 * The priority bands.
 *
 * A task's priority is 1 to 9, 9 the most urgent, and 5 is the
 * default (`src/genesis/entities/task.py`). A number between 1 and 9
 * means nothing on its own: it is a ranking, and the card has to
 * say the band the number is in.
 *
 * The bands are: 7 and up is High, 4 to 6 is Medium (5 is the
 * default), 3 and down is Low.
 */
export type PriorityBand = "high" | "medium" | "low";

/** The band a priority is in. A missing priority is the default. */
export function priorityBand(priority: number | null | undefined): PriorityBand {
  const value = priority ?? 5;
  if (value >= 7) return "high";
  if (value <= 3) return "low";
  return "medium";
}

/** The word for the band. */
export function priorityLabel(priority: number | null | undefined): string {
  const band = priorityBand(priority);
  if (band === "high") return "High";
  if (band === "low") return "Low";
  return "Medium";
}
