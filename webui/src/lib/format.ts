const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "short" });

/** Render an ISO timestamp in the browser's locale. */
export function formatDateTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormat.format(date);
}

/** A date and a time, without the year when the year is this one. */
const dayTimeFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** A date and a time, with the year. */
const dayTimeYearFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * A date and a time, in the table's voice.
 *
 * The year is dropped when it is this year: it is the year the
 * reader is standing in, and the column is about the day.
 */
export function formatDayTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return date.getFullYear() === new Date().getFullYear()
    ? dayTimeFormat.format(date)
    : dayTimeYearFormat.format(date);
}

/** Render a date without the time part. */
export function formatDate(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}

/**
 * Render the calendar day of an ISO timestamp.
 *
 * The deadline is a calendar day for the user, but the wire carries a
 * datetime. The day is rendered in the browser's timezone, so it is
 * the day the user sees.
 */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dayFormat.format(date);
}

/**
 * Render a duration given in minutes as `1h 30m`.
 *
 * The duration of a task is a number of minutes; the wire field is
 * `duration_minutes`.
 */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return "—";
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

/** Render a number with thousands separators. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

/**
 * Today, as the calendar day the browser shows (`YYYY-MM-DD`).
 *
 * The day is the browser's: it is the day the user
 * is living in. The API's period rule (the Monday of the week, the
 * first of the month) is the API's own.
 */
export function todayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Render a snapshot's timestamp.
 *
 * The snapshot files are named `YYYY-MM-DDTHHMMSSfffZ`, which is not
 * a real ISO timestamp (it has no colons), so the browser cannot
 * parse it. The form is rebuilt here and rendered in the browser's
 * locale.
 */
export function formatSnapshotTs(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(value);
  if (!match) return value;
  const [, year, month, day, hour, minute] = match;
  const date = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)),
  );
  return Number.isNaN(date.getTime()) ? value : dateTimeFormat.format(date);
}

/** Render a duration given in seconds as `1h 02m 03s`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (hours > 0 || minutes > 0) parts.push(`${String(minutes).padStart(2, "0")}m`);
  parts.push(`${String(rest).padStart(2, "0")}s`);
  return parts.join(" ");
}

/** The month and the day, in the browser's locale. */
const monthDayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** The month, the day and the year, in the browser's locale. */
const monthDayYearFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * The day a value falls on, in the browser's locale.
 *
 * "Dec 5" when the day is in this year, and "Dec 5, 2027" when it is
 * not: the year is noise for the days around today and the fact that
 * matters for the days that are not.
 *
 * A plain day (`YYYY-MM-DD`) is read as a local day: parsed as UTC,
 * it would be the previous day for every timezone west of Greenwich.
 */
export function formatDayLabel(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const plain = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const date = plain
    ? new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const thisYear = new Date().getFullYear();
  return date.getFullYear() === thisYear
    ? monthDayFormat.format(date)
    : monthDayYearFormat.format(date);
}

/**
 * The day the human meant to work on a thing, in words.
 *
 * The assigned date is the intention: the day he picked in advance.
 * So it is said the way an intention is said, "today", "tomorrow",
 * "Friday", and only then as a date.
 *
 * Returns null when there is no assigned date.
 */
export function assignedLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!plain) return null;
  const date = new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]));
  if (Number.isNaN(date.getTime())) return null;

  const today = new Date();
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(today)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days > 1 && days < 7) {
    return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date);
  }
  return formatDayLabel(value);
}

/**
 * A deadline, in words.
 *
 * A date on a card is not read as a date: it is read as "when do I
 * have to do this". Today, tomorrow and the next few days are named;
 * anything further out is a date, because a named day that is a week
 * away is less useful than the date itself.
 *
 * The deadline is a calendar day for the user. A plain day
 * (`YYYY-MM-DD`) is read as a local day: parsed as UTC, it would be
 * the previous day for every timezone west of Greenwich.
 */
export function dueLabel(value: string | null | undefined): { text: string; overdue: boolean } | null {
  if (!value) return null;
  const plain = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const date = plain
    ? new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(date) - startOfDay(new Date())) / 86_400_000);

  if (days < 0) return { text: "Overdue", overdue: true };
  if (days === 0) return { text: "Due today", overdue: false };
  if (days === 1) return { text: "Due tomorrow", overdue: false };
  if (days < 7) {
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date);
    return { text: `Due ${weekday}`, overdue: false };
  }
  return { text: `Due ${formatDayLabel(date)}`, overdue: false };
}
