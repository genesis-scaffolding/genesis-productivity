/**
 * The date and time helpers of the SPA.
 *
 * The browser's date inputs speak two formats: a day (`YYYY-MM-DD`)
 * for `<input type="date">` and a local date and time
 * (`YYYY-MM-DDTHH:mm`) for `<input type="datetime-local">`. The wire
 * speaks its own: a day for the assigned date, a day for the
 * deadline (the API snaps it to the end of the day) and a UTC
 * timestamp for the scheduled start.
 *
 * The helpers live in the leaf layer, so the task form and the inline
 * cell editors cannot drift.
 */

/** A day, as the date input gives it. */
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A local date and time, as the datetime input gives it. */
const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Two digits, for the month, the day, the hour and the minute. */
function pad(part: number): string {
  return String(part).padStart(2, "0");
}

/** The date of a value, or null when there is no date. */
function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The calendar day of a timestamp, in the browser's timezone.
 *
 * This is the value of a `<input type="date">`: the day the user
 * sees. A value that is not a date gives the empty string, which is
 * "no value".
 */
export function toDayInput(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The local date and time of a timestamp.
 *
 * This is the value of a `<input type="datetime-local">`: the
 * browser's own timezone, to the minute. A value that is not a date
 * gives the empty string, which is "no value".
 */
export function toLocalInput(value: string | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Is the value a day the date input accepts?
 *
 * The URL is user input, so the values that come out of it are
 * checked before they reach a form. A day that does not exist
 * (`2026-02-30`) and a text that is not a day are both refused.
 */
export function isDayInput(value: string | null | undefined): boolean {
  if (!value) return false;
  const text = value.trim();
  const match = DAY_PATTERN.exec(text);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  date.setFullYear(year);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Is the value a local date and time the datetime input accepts?
 *
 * The URL is user input, so the values that come out of it are
 * checked before they reach a form. A day that does not exist and a
 * time that is not a time are both refused.
 */
export function isLocalInput(value: string | null | undefined): boolean {
  if (!value) return false;
  const text = value.trim();
  const match = LOCAL_PATTERN.exec(text);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) return false;

  const date = new Date(year, month - 1, day, hour, minute, second);
  date.setFullYear(year);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute
  );
}

/**
 * The local date and time of a day and a time of the day.
 *
 * This is the value a `datetime-local` input holds: the wall clock
 * of the browser's own timezone, to the minute. The API reads a naive
 * datetime as local time, so the value behaves exactly like one the
 * reader typed.
 *
 * A day or a time that is not one gives the empty string, which is
 * "no value".
 */
export function localDateTimeAt(day: string, time: string): string {
  if (!isDayInput(day)) return "";
  if (!/^\d{2}:\d{2}$/.test(time)) return "";
  return `${day.trim()}T${time}`;
}

/**
 * The stored form of a deadline day.
 *
 * The API takes a day and stores it as the end of that day, in the
 * browser's timezone, as a UTC timestamp. The client uses the same
 * snap to write a patched deadline into the cache optimistically, so
 * the value it shows is the value the server will answer with.
 */
export function deadlineDayToUtc(day: string | null | undefined): string | null {
  if (!day) return null;
  const match = DAY_PATTERN.exec(day.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
  date.setFullYear(Number(match[1]));
  return date.toISOString();
}

/**
 * Read a day input.
 *
 * The empty string is "no value": it gives `null`, which clears the
 * field. A day that does not exist (`2026-02-30`) and a text that is
 * not a day are refused with a message: the caller writes nothing.
 */
export function parseDayInput(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return null;

  const match = DAY_PATTERN.exec(text);
  if (!match) throw new Error(`"${text}" is not a date.`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  // The two-digit years of the constructor are the years of the
  // century: the year is set back, so the round trip below is exact.
  date.setFullYear(year);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`"${text}" is not a date.`);
  }
  return text;
}

/**
 * Read a local date and time input.
 *
 * The empty string is "no value": it gives `null`, which clears the
 * field. A value that is not a local date and time is refused with a
 * message: the caller writes nothing. The value that comes back is
 * the UTC instant, the form the wire carries.
 */
export function parseDateTimeInput(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return null;

  const match = LOCAL_PATTERN.exec(text);
  if (!match) throw new Error(`"${text}" is not a date and a time.`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const date = new Date(year, month - 1, day, hour, minute, second);
  date.setFullYear(year);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    throw new Error(`"${text}" is not a date and a time.`);
  }
  return date.toISOString();
}
