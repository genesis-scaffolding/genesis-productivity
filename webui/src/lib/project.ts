/**
 * The project's name and its pills.
 *
 * A project may carry tags (ADR-048): free-form strings the writers
 * chose, shown as pills. When it has no tags, the legacy name prefix
 * (`[genesis] Genesis Productivity`) stays the display fallback, so
 * an un-migrated project still reads the way it did.
 */

/** The parts of a project the pills are read from. */
export interface ProjectPillSource {
  name: string;
  tags: string[];
  backlog: { type: string } | null;
}

export function splitProjectName(name: string): { prefix: string; label: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(name);
  if (!match) return { prefix: "", label: name };
  return { prefix: match[1] ?? "", label: match[2] ?? "" };
}

/**
 * The pill labels of a project.
 *
 * The tags first, the backlog type after them: the backlog type is
 * the one fact about the project the SPA renders as a workflow
 * marker. An un-migrated project with a name prefix falls back to
 * the prefix pill, the way it read before the tags existed.
 */
export function projectPills(project: ProjectPillSource): string[] {
  const pills: string[] = [];
  for (const tag of project.tags ?? []) {
    if (!pills.includes(tag)) pills.push(tag);
  }
  if (project.backlog && !pills.includes(project.backlog.type)) pills.push(project.backlog.type);
  if (pills.length > 0) return pills;
  const { prefix } = splitProjectName(project.name);
  return prefix ? [prefix] : [];
}
