import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { levelLabel, levelTone, type ScorecardLevel } from "@/lib/scorecard";
import { cn } from "@/lib/utils";

/** The classes of a levelled badge, by tone. */
const TONE_CLASS: Record<ReturnType<typeof levelTone>, string> = {
  good: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  neutral: "border-line bg-panel-muted text-ink-muted",
};

/**
 * The badge of a level.
 *
 * The words of the design's levels (missed / floor / good and friends)
 * in a tone that is never red: below the band is amber, at or above it
 * is green, and the informational levels are neutral.
 */
export function LevelBadge({ level, className }: { level: ScorecardLevel; className?: string }) {
  return (
    <Badge variant="outline" className={cn(TONE_CLASS[levelTone(level)], className)}>
      {levelLabel(level)}
    </Badge>
  );
}

/**
 * One reading of the glance: a label, a figure, the level, a line under
 * it, and an optional meter.
 *
 * The card is compact on purpose: the glance is four numbers, and the
 * page earns its scroll below.
 */
export function Reading({
  label,
  figure,
  level,
  line,
  meter,
}: {
  label: string;
  figure: ReactNode;
  level: ScorecardLevel;
  line?: string | null;
  meter?: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-4">
        <p className="text-label font-semibold tracking-wide text-ink-muted uppercase">{label}</p>
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-figure leading-none font-semibold text-ink tabular-nums">{figure}</p>
          <LevelBadge level={level} />
        </div>
        {line ? <p className="text-label text-ink-muted">{line}</p> : null}
        {meter}
      </CardContent>
    </Card>
  );
}

/**
 * A meter with band ticks.
 *
 * The fill is CSS (not a chart): a track, a bar to the value, and a tick
 * at each band edge. The ticks say where the floor and the target are,
 * so the bar's position against them is the reading.
 */
export function BandMeter({
  value,
  max,
  ticks,
  className,
}: {
  /** The value, in the unit of ``max``. */
  value: number;
  /** The top of the track. */
  max: number;
  /** The band edges, in the unit of ``max``. */
  ticks: Array<number>;
  className?: string;
}) {
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  return (
    <div
      data-slot="band-meter"
      className={cn("relative h-1.5 w-full overflow-visible rounded-full bg-panel-muted", className)}
      role="img"
      aria-label={`${Math.round((value / max) * 100)} percent of the ${max} maximum`}
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-brand"
        style={{ width: pct(value) }}
      />
      {ticks.map((tick) => (
        <span
          key={tick}
          aria-hidden="true"
          className="absolute -top-0.5 h-2.5 w-px bg-ink-muted/60"
          style={{ left: pct(tick) }}
        />
      ))}
    </div>
  );
}
