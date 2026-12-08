import { ChevronLeft } from "lucide-react";
import { Link } from "react-router-dom";

import { backLinkLabel } from "@/lib/navigation";
import { cn } from "@/lib/utils";

export interface BackLinkProps {
  /** Where the link goes. The path of this origin. */
  to: string;
  /** The words for the place it goes to. Default: read from the path. */
  label?: string;
  className?: string;
}

/**
 * The way back.
 *
 * It is at the top of the page, above the title, because that is
 * where the eye starts and where the thumb is on a phone. It says
 * where it goes ("Back to the tasks"), not where the button is: the
 * person is deciding where to land, and the name of the place is the
 * decision.
 */
export function BackLink({ to, label, className }: BackLinkProps) {
  const name = label ?? backLinkLabel(to);
  return (
    <Link
      to={to}
      className={cn(
        "inline-flex min-h-11 items-center gap-1 rounded-[var(--radius)] pr-2 text-body text-ink-muted transition hover:text-ink",
        className,
      )}
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      Back to {name}
    </Link>
  );
}
