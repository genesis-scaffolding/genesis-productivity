import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export interface StatCardProps {
  /** The name of the metric. */
  label: string;
  /** The value of the metric. */
  value: ReactNode;
  /** The one-line explanation under the value. */
  caption?: string;
  /**
   * The progress of the metric, from 0 to 100.
   *
   * A bar is drawn under the value when it is there.
   */
  progress?: number;
  /** The card links to this route. */
  to?: string;
}

/**
 * One KPI card.
 *
 * The value is the metric the API's envelope reported, never the
 * number of rows the browser happened to receive: a card that counts
 * what it can see is a card that lies when the list is paginated.
 */
export function StatCard({ label, value, caption, progress, to }: StatCardProps) {
  const body = (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <p className="text-figure font-semibold text-ink">{value}</p>
        {progress === undefined ? null : (
          <Progress value={Math.min(Math.max(progress, 0), 100)} aria-label={label} />
        )}
        {caption ? <p className="text-label text-ink-muted">{caption}</p> : null}
      </CardContent>
    </Card>
  );

  if (!to) return body;

  return (
    <Link to={to} className="block rounded-[var(--radius)] focus-visible:outline-2 focus-visible:outline-brand">
      {body}
    </Link>
  );
}
