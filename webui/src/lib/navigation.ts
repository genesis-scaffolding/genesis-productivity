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
