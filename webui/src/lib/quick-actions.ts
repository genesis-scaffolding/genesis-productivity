/**
 * The quick actions of the phone's quick add tray.
 *
 * The tray's pills are the account's own list: the settings page
 * lets the reader pick the actions that matter to them, and the
 * list is stored in the configuration document as one string
 * (ADR-055).
 *
 * The vocabulary lives here, in the leaf layer, because two surfaces
 * read it: the tray, which draws the pills, and the settings tab,
 * which offers the choices. One list decides what an action is, so
 * the two surfaces cannot drift.
 *
 * The module is pure: no React, no fetch. It is unit tested without
 * a browser.
 */
import {
  DEFAULT_FOCUS_DURATIONS,
  quickStarts,
  type FocusDurations,
} from "@/lib/focus-quick-starts";

/** The path of the quick action list in the configuration document. */
export const QUICK_ACTIONS_PATH = "quick_actions.items";

/** The id of the action that opens the new task form. */
export const ADD_TASK_ACTION_ID = "add-task";

/** The id of the action that opens a new journal entry. */
export const NEW_JOURNAL_ACTION_ID = "new-journal";

/** The id of the action that opens the focus page's start dialog. */
export const CUSTOM_SESSION_ACTION_ID = "custom-session";

/** One action the tray can offer. */
export interface QuickAction {
  /** The stable name of the action. */
  id: string;
  /** The label the pill reads. */
  label: string;
  /**
   * The action starts a session.
   *
   * A session action is hidden while a session is running: a tray
   * that offered to start a session while one was running would be
   * offering to start a second one.
   */
  session: boolean;
  /**
   * The action is in the app's own list.
   *
   * An account that has said nothing sees the app's list, so the
   * default is a property of the action and not a second list.
   */
  inDefault: boolean;
  /** One line of what the action does. */
  detail: string;
}

/**
 * The app's own list: add a task, then the quick starts.
 *
 * It is the list the tray shows today, in today's order, so an
 * account that has said nothing sees the tray it has always seen.
 */
export function defaultQuickActionIds(): string[] {
  return [
    ADD_TASK_ACTION_ID,
    ...quickStarts(DEFAULT_FOCUS_DURATIONS).map((quickStart) => quickStart.id),
  ];
}

/**
 * How many actions the tray may hold at once.
 *
 * The cap is the length of the app's own list, so it follows the
 * list it caps.
 */
export const MAX_QUICK_ACTIONS: number = defaultQuickActionIds().length;

/**
 * The ids of the actions that start a session.
 *
 * The custom session and the quick starts. The list is built from the
 * quick starts, so a new quick start is a session action without
 * anybody saying so.
 */
const SESSION_ACTION_IDS: ReadonlySet<string> = new Set([
  CUSTOM_SESSION_ACTION_ID,
  ...quickStarts(DEFAULT_FOCUS_DURATIONS).map((quickStart) => quickStart.id),
]);

/**
 * Whether an action starts a session.
 *
 * The argument is an action or its id: the tray has the action and
 * the tests have the id.
 */
export function isSessionAction(action: QuickAction | string): boolean {
  return typeof action === "string" ? SESSION_ACTION_IDS.has(action) : action.session;
}

/**
 * The actions an account can choose from.
 *
 * The three fixed ones come first, then the quick starts, so the
 * catalogue follows the shared quick starts list and cannot drift
 * from it. The lengths of the countdown sessions are the account's
 * own, so the list says how long a session will be.
 */
export function quickActionCatalogue(
  durations: FocusDurations = DEFAULT_FOCUS_DURATIONS,
): QuickAction[] {
  const catalogue: QuickAction[] = [
    {
      id: ADD_TASK_ACTION_ID,
      label: "Add a task",
      session: false,
      inDefault: true,
      detail: "Opens the new task form.",
    },
    {
      id: NEW_JOURNAL_ACTION_ID,
      label: "New journal entry",
      session: false,
      inDefault: false,
      detail: "Opens a new journal entry.",
    },
    {
      id: CUSTOM_SESSION_ACTION_ID,
      label: "Start custom session",
      session: true,
      inDefault: false,
      detail: "Opens the start dialog of the focus page.",
    },
  ];
  for (const quickStart of quickStarts(durations)) {
    catalogue.push({
      id: quickStart.id,
      label: quickStart.display_label,
      session: true,
      inDefault: true,
      detail:
        quickStart.durationMinutes === null
          ? "Starts a session."
          : `Starts a ${quickStart.durationMinutes} minute session.`,
    });
  }
  return catalogue;
}

/**
 * The actions the tray offers.
 *
 * The stored value is the list of ids, separated by commas. An unset
 * value (`null`) is the app's own list. A stored value is read as it
 * is: an id the catalogue does not know is dropped, a repeated id is
 * dropped, and the list is cut at the cap, so a hand edited
 * configuration file cannot make the tray overflow (ADR-055).
 */
export function quickActionIds(
  stored: string | null | undefined,
  catalogue: ReadonlyArray<QuickAction>,
): string[] {
  if (stored === null || stored === undefined) {
    const known = new Set(catalogue.map((action) => action.id));
    return defaultQuickActionIds().filter((id) => known.has(id)).slice(0, MAX_QUICK_ACTIONS);
  }
  const known = new Set(catalogue.map((action) => action.id));
  const chosen: string[] = [];
  for (const token of stored.split(",")) {
    const id = token.trim();
    if (id === "" || !known.has(id) || chosen.includes(id)) continue;
    chosen.push(id);
    if (chosen.length >= MAX_QUICK_ACTIONS) break;
  }
  return chosen;
}

/**
 * The stored form of a list of actions.
 *
 * The ids, separated by commas: the one shape the configuration
 * document knows (ADR-055).
 */
export function quickActionValue(ids: ReadonlyArray<string>): string {
  return ids.join(",");
}
