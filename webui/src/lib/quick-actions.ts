/**
 * The quick actions of the phone's quick add tray.
 *
 * The tray's pills are the account's own list: the settings page
 * lets the reader pick the actions that matter to them, and the
 * list is stored in the configuration document as one string
 * (ADR-055). A menu item is a reference: a kind and the kind's
 * parameter, stored as one token, `kind[:ref]` (ADR-057).
 *
 * The vocabulary lives here, in the leaf layer, because two surfaces
 * read it: the tray, which draws the pills, and the settings tab,
 * which offers the choices. One list decides what an action is, so
 * the two surfaces cannot drift.
 *
 * The module imports the session types' catalogue one way: the menu
 * names a session type by id and never carries its fields (ADR-056,
 * ADR-057). A `session:` item is rendered by looking the type up in
 * the catalogue; a reference to a type that is gone is dropped.
 *
 * The module is pure: no React, no fetch. It is unit tested without
 * a browser.
 */
import {
  DEFAULT_FOCUS_DURATIONS,
  type FocusDurations,
} from "@/lib/focus-quick-starts";
import {
  sessionTypeCatalogue,
  type SessionType,
} from "@/lib/session-types";

/** The path of the quick action list in the configuration document. */
export const QUICK_ACTIONS_PATH = "quick_actions.items";

/**
 * The kinds of action the quick action menu can hold.
 *
 * A menu item is a reference (ADR-057): a kind and the kind's
 * parameter. The kind says what the item does; the reference is the
 * journal type or the session type's id.
 */
export type QuickActionKind =
  /** Add a task. */
  | "task"
  /** A journal entry, of a type (misc, daily, ...). */
  | "journal"
  /** A new project. */
  | "project"
  /** A new contact. */
  | "contact"
  /** Start a session type, by id. */
  | "session"
  /** Open the focus page's start dialog. */
  | "session-dialog";

/** The name of a kind, for the heading of its group. */
export function quickActionKindLabel(kind: QuickActionKind): string {
  switch (kind) {
    case "task":
      return "Task";
    case "journal":
      return "Journal";
    case "project":
      return "Projects";
    case "contact":
      return "Contacts";
    case "session":
      return "Sessions";
    case "session-dialog":
      return "Sessions";
  }
}

/** The kinds in the order the groups of the settings tab are shown. */
export const QUICK_ACTION_KIND_ORDER: ReadonlyArray<QuickActionKind> = [
  "task",
  "journal",
  "project",
  "contact",
  "session",
  "session-dialog",
];

/**
 * One item of the quick action menu: a reference, never a definition.
 *
 * The menu item names what it does by kind and by the kind's
 * parameter; it never carries a session type's fields (ADR-056,
 * ADR-057). The label and the detail are what the surfaces read;
 * the session type is resolved at render time, by id.
 */
export interface QuickAction {
  /** The token: the stored form of the item. */
  token: string;
  /** What the item does. */
  kind: QuickActionKind;
  /** The kind's parameter: the journal type, or the session type's id. */
  ref: string | null;
  /** The label the pill reads. */
  label: string;
  /** One line of what the item does. */
  detail: string;
  /**
   * Does the item start a session?
   *
   * A session item is hidden while a session is running: a tray
   * that offered to start a session while one was running would be
   * offering to start a second one. The property is the kind's
   * (ADR-057): only `session` starts a session, so a type of the
   * account's own is hidden too without anybody saying so.
   */
  session: boolean;
  /**
   * The item is in the app's own list.
   *
   * An account that has said nothing sees the app's list, so the
   * default is a property of the item and not a second list.
   */
  inDefault: boolean;
  /**
   * The session type the item points at, resolved.
   *
   * Null for every item but a `session:` one. The tray renders the
   * item by this type's label, icon and request body; a reference
   * to a type that is gone is dropped before it ever reaches a
   * surface.
   */
  sessionType: SessionType | null;
}

/**
 * One parsed token: the kind, the reference, or nothing.
 *
 * The parse is total over the grammar (ADR-057): a token with an
 * empty kind, an empty reference, a kind the vocabulary does not
 * know, or a reference the kind does not take is not a token.
 */
export interface QuickActionToken {
  kind: QuickActionKind;
  ref: string | null;
}

/** The token pattern: `kind` or `kind:ref`, lower case names only. */
const TOKEN_PATTERN = /^[a-z0-9_-]+(:[a-z0-9_-]+)?$/;

/**
 * The kinds that carry a reference, and the kinds that do not.
 *
 * A `journal:` token must carry a journal type; a `session:` token
 * must carry a session type's id. The others carry none.
 */
const KIND_TAKES_REF: Readonly<Record<QuickActionKind, boolean>> = {
  task: false,
  journal: true,
  project: false,
  contact: false,
  session: true,
  "session-dialog": false,
};

/** The kinds the vocabulary knows. */
const KINDS: ReadonlySet<string> = new Set<QuickActionKind>(QUICK_ACTION_KIND_ORDER);

/**
 * Parse one stored token.
 *
 * The token is `kind` or `kind:ref` (ADR-057). A token that does
 * not match the grammar, that names a kind the vocabulary does not
 * know, or whose reference the kind does not take is not a token:
 * the caller drops it.
 */
export function parseQuickActionToken(token: string): QuickActionToken | null {
  const trimmed = token.trim();
  if (trimmed === "" || !TOKEN_PATTERN.test(trimmed)) return null;
  const colon = trimmed.indexOf(":");
  const kind = colon < 0 ? trimmed : trimmed.slice(0, colon);
  const ref = colon < 0 ? null : trimmed.slice(colon + 1);
  if (!KINDS.has(kind)) return null;
  const parsedKind = kind as QuickActionKind;
  if (KIND_TAKES_REF[parsedKind] !== (ref !== null)) return null;
  return { kind: parsedKind, ref };
}

/**
 * The stored form of a kind and its reference.
 *
 * `kind` when the kind carries no reference, `kind:ref` when it
 * does: the one shape the configuration document knows (ADR-057).
 */
export function quickActionToken(kind: QuickActionKind, ref: string | null): string {
  return ref === null || ref === "" ? kind : `${kind}:${ref}`;
}

/**
 * The legacy bare ids, and the tokens they migrate to.
 *
 * The accounts that already have a stored list hold bare ids
 * (ADR-055). The read side migrates them to their token; nothing is
 * written at migration time, and the next Save writes the new
 * tokens. An id the table does not know is dropped, the rule of an
 * unknown id (ADR-055).
 */
const LEGACY_TOKENS: Readonly<Record<string, string>> = {
  "add-task": "task",
  "new-journal": "journal:misc",
  "custom-session": "session-dialog",
  work: "session:work",
  "short-break": "session:short-break",
  "long-break": "session:long-break",
  workout: "session:workout",
  play: "session:play",
  sleep: "session:sleep",
};

/**
 * Migrate one stored token to its new shape.
 *
 * A token that is already a token is returned as it is; a bare id
 * of the old vocabulary is returned as its token; anything else is
 * null, and the caller drops it.
 */
export function migrateQuickActionToken(token: string): string | null {
  const trimmed = token.trim();
  if (trimmed === "") return null;
  if (parseQuickActionToken(trimmed) !== null) return trimmed;
  return LEGACY_TOKENS[trimmed] ?? null;
}

/**
 * The app's own list: add a task, then the six session types.
 *
 * It is the list the tray shows today, in today's order, so an
 * account that has said nothing sees the tray it has always seen
 * (ADR-055). The tokens are the new grammar (ADR-057).
 */
export function defaultQuickActionTokens(durations: FocusDurations = DEFAULT_FOCUS_DURATIONS): string[] {
  return [
    "task",
    ...sessionTypeCatalogue(durations).map((type) => quickActionToken("session", type.id)),
  ];
}

/**
 * How many actions the tray may hold at once.
 *
 * The cap is the length of the app's own list, so it follows the
 * list it caps (ADR-055).
 */
export const MAX_QUICK_ACTIONS: number = defaultQuickActionTokens().length;

/**
 * The labels and the details of the five journal references.
 *
 * The four period kinds are the journals page's "New entry"
 * drop-down ported into the menu (plan round 3, section 6.3): the
 * pill navigates to the journal page's period parameter, and the
 * page opens the entry that owns the period or writes it.
 */
const JOURNAL_LABELS: Readonly<Record<string, { label: string; detail: string }>> = {
  misc: { label: "New journal entry", detail: "Opens a new free form journal entry." },
  daily: { label: "Today's daily journal", detail: "Opens today's daily journal entry." },
  weekly: { label: "This week's journal", detail: "Opens the entry that owns this week." },
  monthly: { label: "This month's journal", detail: "Opens the entry that owns this month." },
  yearly: { label: "This year's journal", detail: "Opens the entry that owns this year." },
};

/**
 * The label and the detail of a fixed action.
 *
 * The fixed actions are the ones that are not a session type: the
 * task, the journal entries, the project, the contact and the
 * start dialog. The journal reference decides the label of a
 * `journal:` item.
 */
function fixedActionLabel(kind: QuickActionKind, ref: string | null): { label: string; detail: string } {
  switch (kind) {
    case "task":
      return { label: "Add a task", detail: "Opens the new task form." };
    case "journal": {
      const journal = ref === null ? undefined : JOURNAL_LABELS[ref];
      return journal ?? { label: "New journal entry", detail: "Opens a new journal entry." };
    }
    case "project":
      return { label: "New project", detail: "Opens the new project dialog." };
    case "contact":
      return { label: "New contact", detail: "Opens the new contact dialog." };
    case "session-dialog":
      return { label: "Start a session", detail: "Opens the start dialog of the focus page." };
    case "session":
      return { label: "Start a session", detail: "Starts a session." };
  }
}

/**
 * The fixed actions: everything that is not a session type.
 *
 * The vocabulary of ADR-057, section 2. The catalogue's own order
 * decides the order of the actions, and the kind only groups them.
 */
function fixedActions(): QuickAction[] {
  const actions: QuickAction[] = [];
  function add(kind: QuickActionKind, ref: string | null): void {
    const { label, detail } = fixedActionLabel(kind, ref);
    actions.push({
      token: quickActionToken(kind, ref),
      kind,
      ref,
      label,
      detail,
      session: kind === "session",
      inDefault: kind === "task",
      sessionType: null,
    });
  }
  add("task", null);
  for (const ref of ["misc", "daily", "weekly", "monthly", "yearly"]) {
    add("journal", ref);
  }
  add("project", null);
  add("contact", null);
  add("session-dialog", null);
  return actions;
}

/**
 * The items of a session type, one per type in the catalogue.
 *
 * The menu names the type by id and never carries its fields
 * (ADR-056): the label and the detail are the type's own, and the
 * request body the tray sends is `sessionTypeBody(type)`.
 */
function sessionActions(catalogue: ReadonlyArray<SessionType>): QuickAction[] {
  return catalogue.map((type) => ({
    token: quickActionToken("session", type.id),
    kind: "session" as const,
    ref: type.id,
    label: type.displayLabel,
    detail:
      type.durationMinutes === null
        ? "Starts a session."
        : `Starts a ${type.durationMinutes} minute session.`,
    session: true,
    inDefault: !type.custom,
    sessionType: type,
  }));
}

/**
 * The actions an account can choose from.
 *
 * The fixed actions come first, then the session types, so the
 * catalogue follows the session types' catalogue and cannot drift
 * from it (ADR-056). The lengths of the countdown sessions are the
 * account's own, so the list says how long a session will be.
 */
export function quickActionCatalogue(
  durations: FocusDurations = DEFAULT_FOCUS_DURATIONS,
  storedSessionTypes: string | null | undefined = null,
): QuickAction[] {
  return [...fixedActions(), ...sessionActions(sessionTypeCatalogue(durations, storedSessionTypes))];
}

/**
 * The chosen items, read from the stored value.
 *
 * The stored value is the list of tokens, separated by commas. An
 * unset value (`null`) is the app's own list. A stored value is
 * read as it is: a bare id of the old vocabulary is migrated to
 * its token, a token the catalogue does not know is dropped, a
 * repeated item is dropped, and the list is cut at the cap, so a
 * hand edited configuration file cannot make the tray overflow
 * (ADR-055, ADR-057).
 */
export function quickActionTokens(
  stored: string | null | undefined,
  catalogue: ReadonlyArray<QuickAction>,
): string[] {
  if (stored === null || stored === undefined) {
    return defaultQuickActionTokens().slice(0, MAX_QUICK_ACTIONS);
  }
  const known = new Set(catalogue.map((action) => action.token));
  const chosen: string[] = [];
  for (const raw of stored.split(",")) {
    const migrated = migrateQuickActionToken(raw);
    if (migrated === null || !known.has(migrated) || chosen.includes(migrated)) continue;
    chosen.push(migrated);
    if (chosen.length >= MAX_QUICK_ACTIONS) break;
  }
  return chosen;
}

/**
 * The stored form of a list of items.
 *
 * The tokens, separated by commas: the one shape the configuration
 * document knows (ADR-055, ADR-057).
 */
export function quickActionValue(tokens: ReadonlyArray<string>): string {
  return tokens.join(",");
}

/**
 * Move an item one step up or down the list.
 *
 * The order of the list is the account's own: the settings tab
 * draws the chosen items in this order and Save writes it. A
 * step at the end of the list is a no-op, and an unknown token is
 * left where it is: the caller's list is never rewritten by a move
 * it did not ask for.
 */
export function moveQuickAction(tokens: ReadonlyArray<string>, token: string, delta: number): string[] {
  const index = tokens.indexOf(token);
  if (index < 0) return [...tokens];
  const target = index + delta;
  if (target < 0 || target >= tokens.length) return [...tokens];
  const next = [...tokens];
  const displaced = next[target];
  if (displaced === undefined) return [...tokens];
  next[index] = displaced;
  next[target] = token;
  return next;
}

/**
 * Add an item to the list.
 *
 * The item is appended: the list is never re-sorted into the
 * catalogue's order, so an added item lands where the reader put
 * it, at the end. An item already in the list is not added twice,
 * and a list at the cap is not grown: the caller checks the cap to
 * say why the add control is off.
 */
export function addQuickAction(tokens: ReadonlyArray<string>, token: string): string[] {
  if (tokens.includes(token)) return [...tokens];
  if (tokens.length >= MAX_QUICK_ACTIONS) return [...tokens];
  return [...tokens, token];
}

/**
 * Remove an item from the list.
 *
 * The order of the rest of the list is kept: removing one item
 * does not rewrite the order of the others.
 */
export function removeQuickAction(tokens: ReadonlyArray<string>, token: string): string[] {
  return tokens.filter((entry) => entry !== token);
}
