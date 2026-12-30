/**
 * The quick starts.
 *
 * The sessions a start menu can begin without a dialog: a short
 * break, a long break, and the count-up sessions for a workout, for
 * play and for sleep.
 *
 * The list lives here, in the leaf layer, because two surfaces read
 * it: the focus page's "Start session" menu and the phone's quick
 * add tray (ADR-052). One list decides what a short break is - five
 * minutes, category `break` - so the two surfaces cannot drift.
 *
 * The lengths are the account's own: the configuration document
 * carries them, and this module reads them. The list is built from
 * the lengths, so a surface that shows the list shows the lengths
 * the account configured.
 *
 * The icons are not here. They are names in the session types'
 * catalogue (`lib/session-types.ts`), which owns the built-in types'
 * icon names too, so the surfaces draw by name and the duplication
 * ADR-052 admits to disappears (ADR-056).
 */
import type { TimeLogCategory, TimeLogMode } from "@/lib/focus";

/** The path of the work session's length in the configuration document. */
export const POMODORO_MINUTES_PATH = "focus.pomodoro_minutes";

/** The path of the short break's length in the configuration document. */
export const SHORT_BREAK_MINUTES_PATH = "focus.short_break_minutes";

/** The path of the long break's length in the configuration document. */
export const LONG_BREAK_MINUTES_PATH = "focus.long_break_minutes";

/**
 * The lengths of the three countdown sessions, in minutes.
 *
 * The work session is the pomodoro, and the two breaks are the rest
 * between the work.
 */
export interface FocusDurations {
  /** The length of the work session. */
  pomodoroMinutes: number;
  /** The length of the short break. */
  shortBreakMinutes: number;
  /** The length of the long break. */
  longBreakMinutes: number;
}

/**
 * The built-in lengths, in minutes.
 *
 * The API is the authority: it holds the same defaults. These are
 * the safety net for the case where the document does not answer
 * yet, the way the gradient is the safety net for the background
 * (ADR-045).
 */
export const DEFAULT_FOCUS_DURATIONS: FocusDurations = {
  pomodoroMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
};

/**
 * One field of the configuration document, as the durations read it.
 *
 * The shape is declared here because `lib/` is a leaf and may not
 * import the API layer.
 */
export interface ConfigFieldValue {
  /** The dotted path of the field, e.g. `focus.pomodoro_minutes`. */
  path: string;
  /** The effective value of the field. */
  value: unknown;
}

/**
 * The lengths a session can have.
 *
 * A value that is not a whole number of minutes counts as unset:
 * the field falls back to the built-in length, so a document that
 * answers with something odd never starts a session of a length
 * nobody can read off a clock.
 */
function minutes(value: unknown, fallback: number): number {
  if (typeof value !== "number") return fallback;
  if (!Number.isInteger(value)) return fallback;
  if (value < 1) return fallback;
  return value;
}

/**
 * The lengths of the countdown sessions, read from the document.
 *
 * The document carries one field per length, and the API has
 * already resolved the layers, so the effective value of the field
 * is the length the app uses. The built-in length is the safety net
 * for a field the document does not carry.
 */
export function focusDurations(fields: ReadonlyArray<ConfigFieldValue>): FocusDurations {
  const values = new Map(fields.map((field) => [field.path, field.value]));
  return {
    pomodoroMinutes: minutes(
      values.get(POMODORO_MINUTES_PATH),
      DEFAULT_FOCUS_DURATIONS.pomodoroMinutes,
    ),
    shortBreakMinutes: minutes(
      values.get(SHORT_BREAK_MINUTES_PATH),
      DEFAULT_FOCUS_DURATIONS.shortBreakMinutes,
    ),
    longBreakMinutes: minutes(
      values.get(LONG_BREAK_MINUTES_PATH),
      DEFAULT_FOCUS_DURATIONS.longBreakMinutes,
    ),
  };
}

/** One session a start menu can begin without a dialog. */
export interface QuickStart {
  /** The stable name of the quick start. */
  id: string;
  /**
   * The label the session is recorded under. This is the label sent
   * to the API and stored in the time log: the session's name in
   * the reader's stats. Plain, no verb prefix.
   */
  label: string;
  /**
   * The label a human reads on the menu or the tray. Human
   * consumption only, never sent to the API: it carries the verb
   * that says what pressing the pill does.
   */
  display_label: string;
  /** The category the session is recorded under. */
  category: TimeLogCategory;
  /** The mode of the session: a countdown or a count-up. */
  mode: TimeLogMode;
  /** The length of a countdown, in minutes. A count-up has none. */
  durationMinutes: number | null;
}

/**
 * The quick starts, in the order a start menu lists them.
 *
 * The work session leads: it is the one pressed most. The breaks
 * follow, then the count-up sessions. The lengths are the account's
 * own, so the list is built from them.
 */
export function quickStarts(durations: FocusDurations): ReadonlyArray<QuickStart> {
  return [
    {
      id: "work",
      label: "Work",
      display_label: "Start work",
      category: "work",
      mode: "countdown",
      durationMinutes: durations.pomodoroMinutes,
    },
    {
      id: "short-break",
      label: "Short break",
      display_label: "Start short break",
      category: "break",
      mode: "countdown",
      durationMinutes: durations.shortBreakMinutes,
    },
    {
      id: "long-break",
      label: "Long break",
      display_label: "Start long break",
      category: "break",
      mode: "countdown",
      durationMinutes: durations.longBreakMinutes,
    },
    {
      id: "workout",
      label: "Workout",
      display_label: "Start workout",
      category: "workout",
      mode: "countup",
      durationMinutes: null,
    },
    {
      id: "play",
      label: "Play",
      display_label: "Start play",
      category: "play",
      mode: "countup",
      durationMinutes: null,
    },
    {
      id: "sleep",
      label: "Sleep",
      display_label: "Start sleep",
      category: "sleep",
      mode: "countup",
      durationMinutes: null,
    },
  ];
}

/** The body a quick start sends to the API. */
export interface QuickStartBody {
  /** The label of the session. */
  label: string;
  /** The mode of the session. */
  mode: TimeLogMode;
  /** The length of a countdown. A count-up sends none. */
  duration_minutes: number | null;
  /** The category of the session. */
  category: TimeLogCategory;
}

/**
 * The request body of a quick start.
 *
 * One function, so the two surfaces send the same request: the
 * focus page's menu and the phone's tray.
 */
export function quickStartBody(start: QuickStart): QuickStartBody {
  return {
    label: start.label,
    mode: start.mode,
    duration_minutes: start.durationMinutes,
    category: start.category,
  };
}
