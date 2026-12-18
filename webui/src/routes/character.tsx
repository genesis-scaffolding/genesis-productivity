import { useCharacter, useGameCurve, useGameStatus } from "@/api/queries";
import { EmptyState } from "@/components/EmptyState";
import { PanelSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { levelBand } from "@/lib/game";

/**
 * The character page.
 *
 * The stat cards, the level bands and the recent XP events: the
 * life-gamification layer's own view of the account.
 *
 * The layer is a deliberate user choice (`configs.game.enabled`), so
 * the nav entry for this page is hidden while it is off. A direct
 * visit lands here anyway, and the page says so.
 */
export function Character() {
  const status = useGameStatus();
  const character = useCharacter();
  const curve = useGameCurve();

  // The layer's own state is not known yet. The page does not say
  // the layer is off, and it does not draw the layer either: it says
  // "loading" and nothing more (ADR-046).
  if (status.isPending) {
    return (
      <div className="space-y-4">
        <TextSkeleton lines={1} className="w-40" />
        <PanelSkeleton />
      </div>
    );
  }

  const enabled = status.data?.enabled ?? true;

  if (!enabled) {
    return (
      <div className="space-y-6">
        <PageHeader title="Character" caption="Your life-gamification state." />
        <EmptyState
          title="The game layer is off."
          description="Turn it on with the Game layer setting on the Settings page, and this page comes back."
        />
      </div>
    );
  }

  if (character.isPending) {
    return (
      <div className="space-y-4">
        <TextSkeleton lines={1} className="w-40" />
        <PanelSkeleton />
      </div>
    );
  }

  const progress = character.data?.progress ?? [];
  const events = character.data?.recent_events ?? [];
  const curvePoints = curve.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title="Character" caption="Your life-gamification state." />

      <section className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {progress.map((stat) => {
            const band = levelBand(curvePoints, stat.level, stat.xp);
            const inDeficit = stat.xp < 0;
            return (
              <Card key={stat.stat_id}>
                <CardHeader>
                  <CardTitle className="text-label font-semibold tracking-wide text-ink-muted uppercase">
                    {stat.name}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  <p className={inDeficit ? "text-title font-semibold text-danger" : "text-title font-semibold text-ink"}>
                    L{stat.level} · {stat.label}
                  </p>
                  <p className="text-label text-ink-muted">{stat.xp} XP total</p>
                  {curve.isPending ? (
                    /* The XP curve is on its way. An empty curve makes
                       every band read as full, so the meter would say
                       100% for a level it knows nothing about.

                       The shape is the vendored primitive and not one
                       of the named shapes of `LoadingStates`: the
                       character page is the only place that draws a
                       meter, and a name for one caller is not a
                       shared vocabulary. */
                    <Skeleton
                      aria-busy="true"
                      aria-label="Loading"
                      className="h-1 w-full rounded-full"
                    />
                  ) : (
                    <Progress value={band.ratio * 100} aria-label={`${stat.name} level ${stat.level}`} />
                  )}
                  <p className="text-label text-ink-muted">
                    {stat.xp_to_next === null ? "Max level" : `${stat.xp_to_next} XP to next level`}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-lead font-semibold text-ink">
          Recent XP events ({events.length})
        </h3>
        {events.length === 0 ? (
          <EmptyState title="No XP events yet." description="Complete a task or stop a focus session to start." />
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Stat</TableHead>
                    <TableHead className="text-right">Delta</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Source</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {events.map((event) => (
                    <TableRow key={event.uid}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(event.occurred_at)}</TableCell>
                      <TableCell>{event.stat_id}</TableCell>
                      <TableCell className="text-right">
                        {event.delta > 0 ? `+${event.delta}` : event.delta}
                      </TableCell>
                      <TableCell>
                        <Badge variant={event.kind === "gain" ? "secondary" : "destructive"}>
                          {event.kind}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-56 truncate">{event.reason}</TableCell>
                      <TableCell className="font-mono text-label text-ink-muted">
                        {event.source_task_id
                          ? `task:${event.source_task_id}`
                          : event.source_session_id
                            ? `session:${event.source_session_id}`
                            : "ad-hoc"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
