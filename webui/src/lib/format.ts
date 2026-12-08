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
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${rest} min`;
}

/** Render a number with thousands separators. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

/**
 * Today, as the calendar day the browser shows (`YYYY-MM-DD`).
 *
 * The day is the browser's, not the server's: it is the day the user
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

/**
 * A deadline, in words.
 *
 * A date on a card is not read as a date: it is read as "when do I
 * have to do this". Today, tomorrow and the next few days are named;
 * anything further out is a date, because a named day that is a week
 * away is less useful than the date itself.
 *
 * The deadline is a calendar day for the user, and the wire carries
 * a datetime, so the day is the one the browser shows.
 */
export function dueLabel(value: string | null | undefined): { text: string; overdue: boolean } | null {
  if (!value) return null;
  const date = new Date(value);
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
  return { text: `Due ${dayFormat.format(date)}`, overdue: false };
}
