/**
 * The project's name.
 *
 * A project's name may carry a prefix in brackets: "[genesis] Genesis
 * Productivity". The prefix is a category marker, not part of the
 * name, so it is split off and shown as a tag.
 */
export function splitProjectName(name: string): { prefix: string; label: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(name);
  if (!match) return { prefix: "", label: name };
  return { prefix: match[1] ?? "", label: match[2] ?? "" };
}
