/**
 * The summary of a batch outcome.
 *
 * The batch is not atomic: the server applies the items in order and
 * reports the refused one per item. The summary is what the toast
 * says: "8 applied, 1 failed".
 *
 * It lives here, and not in the task's module, so every bar says the
 * same thing (ADR-050).
 */
export function summarizeBatch(applied: number, errors: number): string {
  if (errors === 0) return `${applied} applied`;
  return `${applied} applied, ${errors} failed`;
}
