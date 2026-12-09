import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

export interface Crumb {
  /** The label of the crumb. */
  label: string;
  /** Where the crumb links to. The last crumb has none: it is the page. */
  to?: string;
}

export interface BreadcrumbsProps {
  /** The trail, from the outermost to the page itself. */
  items: Crumb[];
  /** The class of the trail. */
  className?: string;
}

/**
 * The trail of a page.
 *
 * Every crumb but the last is a link, so the trail is the way back
 * up. The last crumb is the page itself and is not a link.
 */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-body text-ink-muted">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex items-center gap-1">
              {item.to && !last ? (
                <Link to={item.to} className="hover:text-ink">
                  {item.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined}>{item.label}</span>
              )}
              {last ? null : <ChevronRight aria-hidden="true" className="size-3.5" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
