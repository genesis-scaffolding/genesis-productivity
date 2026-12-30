/**
 * Client-generated UIDs (ADR-060 S1).
 *
 * The shape matches the server's `new_uid` in
 * `src/genesis/caldav/ical.py`: a prefix (`t-` for tasks, `l-`
 * for time log entries) plus 6 characters from `[a-z0-9]`,
 * drawn from `crypto.getRandomValues` so the draw is
 * cryptographically strong. The server's get-or-create contract
 * accepts the UID, so a create made offline replays under the
 * same identity and never duplicates.
 */

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const TAIL_LENGTH = 6;

export type UidPrefix = "t" | "l";

export function newClientUid(prefix: UidPrefix): string {
  const bytes = new Uint8Array(TAIL_LENGTH);
  crypto.getRandomValues(bytes);
  let tail = "";
  for (const byte of bytes) {
    tail += ALPHABET[byte % ALPHABET.length];
  }
  return `${prefix}-${tail}`;
}