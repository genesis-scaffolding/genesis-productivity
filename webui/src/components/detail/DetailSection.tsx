import type { ReactNode } from "react";

/**
 * One section of an entity detail.
 *
 * A section is a named block of the entity's own body: the task's
 * recurrence, the task's journal entries, the contact's details, the
 * project's tasks. The heading is quiet, so a section reads as a part
 * of the page and not as another title competing with the entity's
 * own.
 */
export interface DetailSection {
  /** The identity of the section. */
  id: string;
  /** The heading of the section. */
  title: string;
  /** The body of the section. */
  content: ReactNode;
  /** The control beside the heading, the way a section's own action. */
  action?: ReactNode;
}

/**
 * One section of a detail.
 *
 * The section is a card: the heading and the body it holds are one
 * unit. A table or a list inside a card reads as one thing, and a
 * reader sees where the unit begins and ends.
 *
 * The heading is the app's quiet heading: the same voice the pages
 * use for their own sections, so the sections read as sections.
 */
export function DetailSection({ section }: { section: DetailSection }) {
  return (
    <section className="rounded-[var(--radius)] border border-line bg-panel p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-label font-semibold tracking-wide text-ink-muted uppercase">
          {section.title}
        </h3>
        {section.action ? <div className="flex items-center gap-2">{section.action}</div> : null}
      </div>
      {section.content}
    </section>
  );
}
