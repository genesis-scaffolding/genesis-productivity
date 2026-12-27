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
 * The icons are not here. They are decoration, they are drawn with
 * `aria-hidden`, and each surface draws its own.
 */
import type { TimeLogCategory, TimeLogMode } from "@/lib/focus";

/** The short break: five minutes. */
export const SHORT_BREAK_MINUTES = 5;

/** The long break: fifteen minutes. */
export const LONG_BREAK_MINUTES = 15;

/**
 * The work session: twenty-five minutes, the pomodoro.
 *
 * A constant for now. It becomes configuration later, so a reader
 * can set the length of their own work session; the quick start
 * reads it from here until then.
 */
export const POMODORO_DURATION = 25;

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
 * follow, then the count-up sessions.
 */
export const QUICK_STARTS: ReadonlyArray<QuickStart> = [
  {
    id: "work",
    label: "Work",
    display_label: "Start work",
    category: "work",
    mode: "countdown",
    durationMinutes: POMODORO_DURATION,
  },
  {
    id: "short-break",
    label: "Short break",
    display_label: "Start short break",
    category: "break",
    mode: "countdown",
    durationMinutes: SHORT_BREAK_MINUTES,
  },
  {
    id: "long-break",
    label: "Long break",
    display_label: "Start long break",
    category: "break",
    mode: "countdown",
    durationMinutes: LONG_BREAK_MINUTES,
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
