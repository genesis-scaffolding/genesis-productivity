import { useHealth } from "../api/queries";
import { StatusBadge } from "../components/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";

/**
 * The shell's landing page.
 *
 * Phase 0 of ADR-037 lands the shell and nothing else: the product
 * pages (tasks, projects, journal, ...) arrive in the later phases, and
 * each one replaces this page when it lands.
 */
export function Dashboard() {
  const health = useHealth();

  return (
    <div className="space-y-6">
      <header className="min-w-0">
        <h2 className="text-lg font-semibold text-ink">Dashboard</h2>
        <p className="text-sm text-ink-muted">
          The SPA shell is up. The product pages land in the phases after this one.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <h3>API</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {health.isPending ? <Skeleton className="h-5 w-24" /> : null}
            {health.isError ? (
              <p className="text-danger">The API did not answer.</p>
            ) : null}
            {health.data ? <StatusBadge tone="success">{health.data.status}</StatusBadge> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <h3>Surface</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-ink-muted">
            <p>
              The browser talks to the HTTP API only. Every datum on every page comes from a route.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
