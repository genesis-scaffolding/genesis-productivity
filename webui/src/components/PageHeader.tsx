import type { ReactNode } from "react";

export interface PageHeaderProps {
  /** The page's title. A node, so a page can put a tag in it. */
  title: ReactNode;
  /** The one-line explanation under the title. */
  caption?: string;
  /** The trail above the title. */
  breadcrumbs?: ReactNode;
  /** The actions, on the right. */
  actions?: ReactNode;
}

/**
 * The header of a page: the trail, the title, the caption and the
 * actions.
 *
 * One header component, so every page has the same shape: the title
 * on the left, the primary action on the right, and the trail above
 * the title on the pages that have a parent.
 *
 * The title is the `display` step of the type scale. It is the
 * largest thing on the page by a wide margin, because the page has
 * one job and the title is what says which.
 */
export function PageHeader({ title, caption, breadcrumbs, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1.5">
        {breadcrumbs ? <div className="text-label text-ink-muted">{breadcrumbs}</div> : null}
        <h2 className="text-display font-semibold tracking-tight text-balance text-ink">{title}</h2>
        {caption ? <p className="text-body text-ink-muted">{caption}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
