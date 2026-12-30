/**
 * The calendar's week arithmetic.
 *
 * Everything here is pure: the week is a calendar day (the Monday,
 * `YYYY-MM-DD`) in the browser's timezone, and the API's window is a
 * pair of UTC instants.
 *
 * The week is the user's week: the browser knows
 * which day it is and which timezone it is in, so the Monday of the
 * week is computed here and the API is asked for the matching
 * window.
 */

/** The name of a day, in the browser's locale. */
const dayNameFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/** The name of a day, in full. */
const dayNameLongFormat = new Intl.DateTimeFormat(undefined, { weekday: "long" });

/** The time of day, in the browser's locale. */
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

/** The name of a month and a day, in the browser's locale. */
const monthDayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** The date of a calendar day, in the browser's locale. */
const longDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });

/**
 * The time of day a new appointment starts at.
 *
 * The calendar's appointment button opens the add task form with the
 * scheduled start set to this time on the day it was pressed on. The
 * reader can change it: the prefill is a default and not a lock.
 */
export const DEFAULT_APPOINTMENT_TIME = "09:00";

/** One day of a week. */
export interface WeekDay {
  /** The calendar day, `YYYY-MM-DD`, in the browser's timezone. */
  date: string;
  /** The short name of the day ("Mon"). */
  label: string;
  /** The full name of the day ("Monday"). */
  longLabel: string;
  /** The day of the month. */
  dayNumber: number;
  /** The month and the day, in the browser's locale. */
  monthDay: string;
  /** True when the day is today. */
  isToday: boolean;
}

/** The window of a week, in the two shapes the API needs. */
export interface WeekWindow {
  /** The Monday of the week, `YYYY-MM-DD`. */
  start: string;
  /** The Sunday of the week, `YYYY-MM-DD`. */
  end: string;
  /** The UTC instant of the local Monday at midnight. */
  startUtc: string;
  /** The UTC instant of the local Monday of the next week at midnight. */
  endUtc: string;
  /** The UTC date of the local Monday at midnight, `YYYY-MM-DD`. */
  startDateUtc: string;
  /** The UTC date of the local Sunday at midnight, `YYYY-MM-DD`. */
  endDateUtc: string;
}

/** Render a date as the calendar day it is, in the browser's timezone. */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Parse a calendar day (`YYYY-MM-DD`) into the local midnight of that
 * day.
 *
 * `new Date("2026-09-07")` is parsed as UTC midnight, which is the
 * previous day for every timezone west of Greenwich. The day is
 * parsed by hand so it is always the local midnight.
 */
export function fromIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** The Monday of the week the day belongs to. */
export function mondayOf(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = monday.getDay();
  const offset = weekday === 0 ? -6 : 1 - weekday;
  monday.setDate(monday.getDate() + offset);
  return monday;
}

/**
 * The URL of one day of the calendar.
 *
 * The week is the Monday and the day is the day inside it, so the
 * day is named even when the reader never picked it in the strip.
 */
export function calendarDayHref(week: string, day: string): string {
  return `/calendar?week=${encodeURIComponent(week)}&day=${encodeURIComponent(day)}`;
}

/** The Monday of the week the calendar day belongs to, `YYYY-MM-DD`. */
export function mondayIsoOf(value: string): string | null {
  const date = fromIsoDate(value);
  return date === null ? null : toIsoDate(mondayOf(date));
}

/** The Monday of the current week, `YYYY-MM-DD`. */
export function currentMondayIso(): string {
  return toIsoDate(mondayOf(new Date()));
}

/** The calendar day of the browser, `YYYY-MM-DD`. */
export function todayIso(): string {
  return toIsoDate(new Date());
}

/** Add days to a calendar day. */
export function addDaysIso(value: string, days: number): string {
  const date = fromIsoDate(value);
  if (date === null) return value;
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/**
 * The window of the week that starts on the given Monday.
 *
 * The two instants are the local midnights of the Monday and of the
 * next Monday, so the window is the user's week. The two UTC dates
 * are the UTC footprint of that week: the API's
 * task filter compares calendar days, so a week that starts in one
 * timezone ends in another one.
 */
export function weekWindow(monday: string): WeekWindow {
  const start = fromIsoDate(monday);
  const fallback = fromIsoDate(currentMondayIso());
  const first = start ?? fallback ?? new Date();
  const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 6);
  const next = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 7);
  return {
    start: toIsoDate(first),
    end: toIsoDate(last),
    startUtc: first.toISOString(),
    endUtc: next.toISOString(),
    startDateUtc: first.toISOString().slice(0, 10),
    endDateUtc: last.toISOString().slice(0, 10),
  };
}

/** The seven days of the week that starts on the given Monday. */
export function weekDays(monday: string): WeekDay[] {
  const window = weekWindow(monday);
  const today = todayIso();
  const days: WeekDay[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = fromIsoDate(addDaysIso(window.start, index));
    if (date === null) continue;
    days.push({
      date: toIsoDate(date),
      label: dayNameFormat.format(date),
      longLabel: dayNameLongFormat.format(date),
      dayNumber: date.getDate(),
      monthDay: monthDayFormat.format(date),
      isToday: toIsoDate(date) === today,
    });
  }
  return days;
}

/**
 * The caption of a week, in the browser's locale.
 *
 * "7–13 Dec", and "28 Dec – 3 Jan" when the week crosses a month.
 * The raw days ("2026-12-07 to 2026-12-13") are a URL.
 */
export function weekCaption(monday: string): string {
  const days = weekDays(monday);
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return "";
  const firstDate = fromIsoDate(first.date);
  const lastDate = fromIsoDate(last.date);
  if (firstDate === null || lastDate === null) return "";
  const month = new Intl.DateTimeFormat(undefined, { month: "short" }).format(firstDate);
  const lastMonth = new Intl.DateTimeFormat(undefined, { month: "short" }).format(lastDate);
  if (month === lastMonth) return `${first.dayNumber}–${last.dayNumber} ${month}`;
  return `${first.monthDay} – ${last.monthDay}`;
}

/**
 * The calendar day of an instant, in the browser's timezone.
 *
 * The event times are rendered in local time, so the day a event
 * belongs to is the local day too.
 */
export function localDayOf(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  return toIsoDate(date);
}

/**
 * The label of an event's time.
 *
 * An event that lasts a day or more is an all-day event; the others
 * show their start and their end.
 */
export function eventTimeLabel(start: string, end: string): string {
  const from = new Date(start);
  const to = new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "";
  const duration = to.getTime() - from.getTime();
  if (duration >= 24 * 60 * 60 * 1000) return "all day";
  return `${timeFormat.format(from)}–${timeFormat.format(to)}`;
}

/** The long form of a calendar day, in the browser's locale. */
export function formatLongDate(value: string): string {
  const date = fromIsoDate(value);
  return date === null ? "—" : longDateFormat.format(date);
}

/** The name of a month, in full, in the browser's locale. */
const monthLongFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });

/**
 * Parse a month (`YYYY-MM`) into the first day of that month, as a
 * local midnight. A malformed value is `null`, not a guess.
 */
function fromMonthIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return new Date(year, month - 1, 1);
}

/** The month of the browser, `YYYY-MM`. */
export function currentMonthIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The first day of the month `YYYY-MM`, `YYYY-MM-DD`, or `null`. */
export function monthStartIso(value: string): string | null {
  const date = fromMonthIso(value);
  return date === null ? null : toIsoDate(date);
}

/** Add months to a `YYYY-MM` month. A malformed value is returned as-is. */
export function addMonthsIso(value: string, months: number): string {
  const date = fromMonthIso(value);
  if (date === null) return value;
  date.setMonth(date.getMonth() + months);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** The caption of a month: "December 2026", in the browser's locale. */
export function monthCaption(value: string): string {
  const date = fromMonthIso(value);
  return date === null ? "" : monthLongFormat.format(date);
}
