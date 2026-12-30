/**
 * The session types: the definitions of the sessions an account runs.
 *
 * A session type is what a session *is*: a label, a mode, a length
 * or an open-ended session, a category and an icon. It is NOT a
 * quick action: the quick action menu references the types by id and
 * never carries their fields (ADR-056). The references live in
 * `lib/quick-actions.ts`, which imports this module, one way.
 *
 * The module is pure: no React, no fetch. It is a leaf, and it is
 * unit tested without the DOM.
 *
 * The built-in types are the six of `lib/focus-quick-starts.ts`. They
 * stay in the source code (ADR-052, ADR-055): a second copy in the
 * backend is the drift those ADRs exist to prevent. The account's own
 * types are stored in the configuration document, in their own
 * section (`session_types.items`), as a JSON-encoded string field
 * (ADR-056).
 */
import {
  DEFAULT_FOCUS_DURATIONS,
  quickStarts,
  type FocusDurations,
  type QuickStart,
  type QuickStartBody,
} from "@/lib/focus-quick-starts";
import { TIME_LOG_CATEGORIES, type TimeLogCategory, type TimeLogMode } from "@/lib/focus";

/** The path of the session types list in the configuration document. */
export const SESSION_TYPES_PATH = "session_types.items";

/** How many session types an account may hold. */
export const MAX_SESSION_TYPES = 20;

/** The prefix of the id of a type the account defined. */
export const CUSTOM_TYPE_ID_PREFIX = "custom-";

/** The longest slug the id rule cuts a label at. */
const SLUG_MAX_LENGTH = 24;

/** The longest label a type may carry. */
export const SESSION_TYPE_LABEL_MAX_LENGTH = 64;

/**
 * One session type: a definition of a session that can be started.
 *
 * The built-in types carry this shape too: the catalogue is the
 * built-ins plus the account's own, and one shape serves both.
 */
export interface SessionType {
  /** The stable name: "work", "custom-reading-books". */
  id: string;
  /** The label the session is recorded under: "Reading books". */
  label: string;
  /** The label a menu reads: "Start reading books". */
  displayLabel: string;
  /** The mode: a countdown or a count-up. */
  mode: TimeLogMode;
  /** The length of a countdown, in minutes. A count-up has none. */
  durationMinutes: number | null;
  /** The category the session is recorded under: one of the ten. */
  category: TimeLogCategory;
  /** The name of the icon in the catalogue: "book-open". */
  icon: string;
  /** The type is the account's own, and can be edited or deleted. */
  custom: boolean;
}

/**
 * The icon catalogue: the names the surfaces draw, and the fallback.
 *
 * The icon is a decoration with a declared vocabulary, and the
 * vocabulary is one list (ADR-056): the built-in types and the
 * account's own draw by name. An icon the catalogue does not know
 * falls back to the default, so a hand-edited file never breaks a
 * surface.
 */
export const SESSION_TYPE_ICONS: ReadonlyArray<string> = [
  "brain",
  "coffee",
  "timer",
  "dumbbell",
  "zap",
  "moon",
  "book-open",
  "mic",
  "music",
  "pencil",
  "code",
  "heart",
  "star",
  "target",
  "palette",
  "globe",
  "utensils",
  "gamepad",
  "leaf",
  "camera",
];

/** The icon a type with an unknown name draws. */
export const DEFAULT_SESSION_TYPE_ICON = "timer";

/** One item of the stored JSON array: the wire shape of a type. */
export interface StoredSessionType {
  id: string;
  label: string;
  mode: TimeLogMode;
  duration_minutes: number | null;
  category: string;
  icon: string;
}

const ID_PATTERN = /^[a-z0-9_-]+$/;
const CATEGORIES: ReadonlySet<string> = new Set(TIME_LOG_CATEGORIES);
const MODES: ReadonlySet<string> = new Set(["countdown", "countup"]);

/**
 * The slug of a label: the id rule's raw material.
 *
 * The label lowercased, the non-alphanumerics folded to `-`,
 * trimmed, cut at 24 characters.
 */
export function labelSlug(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
}

/**
 * The id of a new type: `custom-<slug of the label>`.
 *
 * The id is assigned when the type is created and never changes: a
 * rename keeps the id, so the references to it keep working (ADR-056).
 */
export function customTypeId(label: string, existing: ReadonlyArray<SessionType>): string {
  const slug = labelSlug(label);
  const base = slug === "" ? "type" : slug;
  const candidate = `${CUSTOM_TYPE_ID_PREFIX}${base}`;
  const taken = new Set(existing.map((type) => type.id));
  if (!taken.has(candidate)) return candidate;
  let suffix = 2;
  while (taken.has(`${candidate}-${suffix}`)) suffix += 1;
  return `${candidate}-${suffix}`;
}

/**
 * Read one stored item, or null when it is not a valid type.
 *
 * A hand-edited file can hold anything; the parser is total over it:
 * an item that is not an object, that is missing a field, that holds
 * a bad mode, a bad duration, an unknown category or a bad id is
 * dropped, and the rest of the list survives.
 */
function parseStoredType(value: unknown): SessionType | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;

  const id = item.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) return null;

  const label = item.label;
  if (typeof label !== "string" || label.trim() === "" || label.length > SESSION_TYPE_LABEL_MAX_LENGTH) {
    return null;
  }

  const mode = item.mode;
  if (typeof mode !== "string" || !MODES.has(mode)) return null;
  const sessionMode: TimeLogMode = mode as TimeLogMode;

  const duration = item.duration_minutes;
  if (mode === "countup") {
    if (duration !== null && duration !== undefined) return null;
  } else {
    if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || duration > 240) {
      return null;
    }
  }

  const category = item.category;
  if (typeof category !== "string" || !CATEGORIES.has(category)) return null;

  const icon = item.icon;
  const iconName = typeof icon === "string" && icon !== "" ? icon : DEFAULT_SESSION_TYPE_ICON;

  return {
    id,
    label: label.trim(),
    displayLabel: `Start ${label.trim().toLowerCase()}`,
    mode: sessionMode,
    durationMinutes: sessionMode === "countup" ? null : (duration as number),
    category: category as TimeLogCategory,
    icon: iconName,
    custom: true,
  };
}

/**
 * The account's own types, read from the stored blob.
 *
 * The blob is the JSON array the configuration document holds
 * (`session_types.items`). A malformed blob holds no types and
 * throws nothing: the section shows "no types of your own", and the
 * next write rewrites it (ADR-056).
 */
export function parseSessionTypes(stored: string | null | undefined): SessionType[] {
  if (stored === null || stored === undefined || stored === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const types: SessionType[] = [];
  const seen = new Set<string>();
  for (const value of parsed) {
    const type = parseStoredType(value);
    if (type === null || seen.has(type.id)) continue;
    seen.add(type.id);
    types.push(type);
    if (types.length >= MAX_SESSION_TYPES) break;
  }
  return types;
}

/**
 * The stored form of the account's own types.
 *
 * The canonical JSON array, the one shape the validator writes back.
 */
export function sessionTypesValue(types: ReadonlyArray<SessionType>): string {
  const items = types.map((type) => ({
    id: type.id,
    label: type.label,
    mode: type.mode,
    duration_minutes: type.durationMinutes,
    category: type.category,
    icon: type.icon,
  }));
  return JSON.stringify(items);
}

/**
 * The built-in types as session types.
 *
 * The six of the shared quick starts list, with their icon names:
 * the surfaces draw by name (ADR-056). The lengths are the account's
 * own, so the list is built from them.
 */
export function builtinSessionTypes(durations: FocusDurations = DEFAULT_FOCUS_DURATIONS): SessionType[] {
  return quickStarts(durations).map((start: QuickStart) => ({
    id: start.id,
    label: start.label,
    displayLabel: start.display_label,
    mode: start.mode,
    durationMinutes: start.durationMinutes,
    category: start.category,
    icon: BUILTIN_TYPE_ICONS[start.id] ?? DEFAULT_SESSION_TYPE_ICON,
    custom: false,
  }));
}

/**
 * The icon names of the six built-in types.
 *
 * The built-ins keep their ids and gain icon names here, in the one
 * catalogue that owns the icons: the surfaces draw by name, and the
 * duplication ADR-052 admits to disappears (ADR-056).
 */
const BUILTIN_TYPE_ICONS: Record<string, string> = {
  work: "brain",
  "short-break": "coffee",
  "long-break": "timer",
  workout: "dumbbell",
  play: "zap",
  sleep: "moon",
};

/**
 * The catalogue: the built-ins plus the account's own, in that order.
 *
 * The focus page's start menu lists the catalogue. The menu grows by
 * one entry per type, and a type the account deleted is gone from it
 * without a trace.
 */
export function sessionTypeCatalogue(
  durations: FocusDurations = DEFAULT_FOCUS_DURATIONS,
  stored: string | null | undefined = null,
): SessionType[] {
  return [...builtinSessionTypes(durations), ...parseSessionTypes(stored)];
}

/**
 * The body a session type sends to the API.
 *
 * One function, so every surface that starts a type sends the same
 * request: the focus page's menu today, the tray's references once
 * the menu holds them (ADR-056, task C).
 */
export function sessionTypeBody(type: SessionType): QuickStartBody {
  return {
    label: type.label,
    mode: type.mode,
    duration_minutes: type.durationMinutes,
    category: type.category,
  };
}

/**
 * The id of a type a menu names, or null when the type is gone.
 *
 * A reference to a type that no longer exists is dropped: the
 * catalogue is the one list, and an id it does not hold names
 * nothing (ADR-055's rule for an unknown id, applied to a reference).
 */
export function resolveSessionType(
  catalogue: ReadonlyArray<SessionType>,
  id: string,
): SessionType | null {
  return catalogue.find((type) => type.id === id) ?? null;
}