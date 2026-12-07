/**
 * The bound of a dialog.
 *
 * A dialog is a fixed element, so it does not move with the page: a
 * dialog taller than the visible area has its top and its bottom cut
 * off, and the buttons in its footer are unreachable. On a phone the
 * task form is 940px tall and the screen is 844px, so its Cancel
 * button was below the fold of a fixed element and could not be
 * reached at all.
 *
 * The bound is the visible area, less a margin, and the dialog
 * scrolls inside it. The unit is the dynamic viewport, so the bound
 * follows the browser's chrome.
 *
 * The class lives here and not in the vendored dialog: that layer is
 * not ours to change by hand (ADR-037 section 5).
 */
export const DIALOG_BOUND = "max-h-[calc(100dvh-2rem)] overflow-y-auto";
