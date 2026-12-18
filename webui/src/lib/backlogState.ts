/**
 * The backlog-state tag of a task (ADR-047).
 *
 * The backlog designation lives on the project, as a passive
 * `BacklogSpec`: a type and the allowed states. The workflow
 * semantics live only here, in the SPA: the task's state is one of
 * its tags, chosen by the reader and written back as a tag. The
 * system owns no vocabulary and enforces no transition rules.
 */

/** The tag a project's backlog states are written under. */
export const BACKLOG_STATE_TAG_PREFIX = "state:";

/**
 * The tag that carries one backlog state.
 *
 * States are written as `state:<state>`, so the state tags of a task
 * are separable from its free-form tags, and the select can find the
 * one it set without knowing the vocabulary.
 */
export function backlogStateTag(state: string): string {
  return `${BACKLOG_STATE_TAG_PREFIX}${state}`;
}

/** The state a state tag carries, or `null` when it is not one. */
export function stateFromBacklogTag(tag: string): string | null {
  if (!tag.startsWith(BACKLOG_STATE_TAG_PREFIX)) return null;
  const state = tag.slice(BACKLOG_STATE_TAG_PREFIX.length);
  return state.length > 0 ? state : null;
}

/**
 * The state a task currently carries, or `null` when it carries none.
 *
 * A task carries at most one state tag: the select is a single
 * choice, so the first state tag wins.
 */
export function currentBacklogState(tags: string[]): string | null {
  for (const tag of tags) {
    const state = stateFromBacklogTag(tag);
    if (state !== null) return state;
  }
  return null;
}

/**
 * The tags a task carries after choosing a state.
 *
 * Choosing a state replaces the task's state tags: the previous one
 * is removed (the select is a single choice), the new one is added.
 * Free-form tags are left exactly as they are. Choosing `null`
 * clears the state tag and keeps the rest.
 */
export function tagsAfterStateChoice(tags: string[], state: string | null): string[] {
  const kept = tags.filter((tag) => stateFromBacklogTag(tag) === null);
  if (state === null) return kept;
  return [...kept, backlogStateTag(state)];
}
