/**
 * The navigation safety helpers.
 *
 * A path that comes from the URL (`?returnTo=`, `?next=`) is user
 * input: a link like `//evil.com` is a protocol-relative URL, and
 * the browser follows it to another site. The SPA must never navigate
 * there.
 *
 * One rule, one place: a path is safe when it is a path of this
 * origin. It starts with a single slash, it is not protocol-relative
 * (`//host` or `/\host`), and it holds no control character.
 */

/** Whether a value is a path of this origin that the SPA may navigate to. */
export function isSafeInternalPath(value: string | null | undefined): boolean {
  if (!value) return false;
  if (!value.startsWith("/")) return false;
  // "//host" and "/\host" are protocol-relative URLs.
  if (value.startsWith("//") || value.startsWith("/\\")) return false;
  // A control character can hide the rest of the value from a reader.
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

/**
 * The path to navigate to.
 *
 * A safe path is returned as it is; anything else falls back to the
 * caller's own path.
 */
export function safeInternalPath(value: string | null | undefined, fallback: string): string {
  return isSafeInternalPath(value) ? (value as string) : fallback;
}

/**
 * The href of a task's own page.
 *
 * The way back is a parameter: the page the reader came from, with
 * its query string, so the way back lands on the same list with the
 * same filters. One function, so the callers cannot drift.
 */
export function taskDetailHref(uid: string, returnTo: string): string {
  return `/tasks/${encodeURIComponent(uid)}?returnTo=${encodeURIComponent(returnTo)}`;
}

/**
 * The words for a back link.
 *
 * A back link that says "Back" says where the button is. A back link
 * that says "Back to the tasks" says where it takes you, and that is
 * the thing the person is deciding.
 */
const BACK_LABELS: Array<[string, string]> = [
  ["/tasks/", "the task"],
  ["/tasks", "the tasks"],
  ["/projects/", "the project"],
  ["/projects", "the projects"],
  ["/journal/", "the entry"],
  ["/journal", "the journal"],
  ["/calendar", "the calendar"],
  ["/contacts/", "the contact"],
  ["/contacts", "the contacts"],
  ["/focus", "focus"],
  ["/statistics", "statistics"],
  ["/profile", "the profile"],
  ["/life-story", "the life story"],
  ["/settings", "the settings"],
  ["/", "Today"],
];

/** The name of the place a path points at, for a back link. */
export function backLinkLabel(path: string): string {
  for (const [prefix, label] of BACK_LABELS) {
    if (prefix === "/") {
      if (path === "/" || path.startsWith("/?")) return label;
      continue;
    }
    if (path === prefix || path.startsWith(`${prefix}?`)) return label;
    if (prefix.endsWith("/") && path.startsWith(prefix)) return label;
  }
  return "back";
}
