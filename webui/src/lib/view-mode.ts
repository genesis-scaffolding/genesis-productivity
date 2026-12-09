/**
 * The way a list is drawn.
 *
 * A list is a table or a set of cards. The way is the reader's
 * choice, and it lives in the URL beside the sort and the filters, so
 * a link to a list carries the way the list was drawn.
 */

/**
 * The way the reader asks a list to be drawn.
 *
 * `auto` is the reader's way of saying "the list decides": a table
 * when the table has the room for its columns, cards when it does
 * not. The other two are a fixed choice.
 */
export type ViewChoice = "auto" | "table" | "cards";

/**
 * The way a list is drawn, once the choice and the room are settled.
 *
 * `auto` is not a way of drawing: it is the reader's way of saying
 * "the list decides".
 */
export type ViewMode = "table" | "cards";

/** The URL parameter the way of the list lives in. */
export const VIEW_PARAM = "view";

/** The choices, in the order the control shows them. */
export const VIEW_CHOICES: ViewChoice[] = ["auto", "table", "cards"];

/**
 * The choice of a query string.
 *
 * Absent means the reader has not chosen, and the list's own default
 * decides. An unknown value is treated as no choice: a hand-edited
 * URL must not break the page.
 */
export function viewChoiceFromSearchParams(params: URLSearchParams): ViewChoice | null {
  const raw = params.get(VIEW_PARAM);
  if (raw === "auto" || raw === "table" || raw === "cards") return raw;
  return null;
}

/**
 * The query string of a choice.
 *
 * A choice is written; the absence of a choice is left as it is, so
 * the URL keeps saying "the list's own default" until the reader
 * chooses.
 */
export function viewChoiceToSearchParams(
  choice: ViewChoice | null,
  params: URLSearchParams,
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (choice === null) next.delete(VIEW_PARAM);
  else next.set(VIEW_PARAM, choice);
  return next;
}

/** The name of a choice, for the control that makes it. */
export function viewChoiceLabel(choice: ViewChoice): string {
  switch (choice) {
    case "table":
      return "Table";
    case "cards":
      return "Cards";
    default:
      return "Auto";
  }
}

/** What a choice means, for the screen reader. */
export function viewChoiceDescription(choice: ViewChoice): string {
  switch (choice) {
    case "table":
      return "Show the list as a table.";
    case "cards":
      return "Show the list as cards.";
    default:
      return "Show the list as a table when it has the room, and as cards when it does not.";
  }
}
