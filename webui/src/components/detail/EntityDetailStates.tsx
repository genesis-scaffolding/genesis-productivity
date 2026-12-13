import { BackLink } from "@/components/BackLink";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The pending state of a detail.
 *
 * The three detail pages had three copies of it. There is one now,
 * and it says the same thing on every one of them.
 */
export function EntityDetailSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export interface EntityDetailNotFoundProps {
  /** The heading of the state: what was not found. */
  title: string;
  /** Where the way back goes. */
  backTo: string;
}

/**
 * The not-found state of a detail.
 *
 * It says what was not found and it offers the way back, so a reader
 * who followed a stale link is not left on an empty page.
 */
export function EntityDetailNotFound({ title, backTo }: EntityDetailNotFoundProps) {
  return (
    <div className="space-y-3">
      <h2 className="text-title font-semibold text-ink">{title}</h2>
      <BackLink to={backTo} />
    </div>
  );
}
