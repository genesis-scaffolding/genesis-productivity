import { useState } from "react";
import { Coffee, Play } from "lucide-react";

import { useStartFocusSession } from "@/api/mutations";
import { useRunningSession, useStatistics } from "@/api/queries";
import type { ActiveSession } from "@/api/types";
import { CompleteTaskDialog } from "@/components/CompleteTaskDialog";
import { EmptyState } from "@/components/EmptyState";
import { FocusSessionCard } from "@/components/FocusSessionCard";
import { FocusStartDialog } from "@/components/FocusStartDialog";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { useToast } from "@/providers/toast-provider";

/** The short break: five minutes. */
const SHORT_BREAK_MINUTES = 5;

/** The long break: fifteen minutes. */
const LONG_BREAK_MINUTES = 15;

/**
 * The focus page.
 *
 * Start a session, watch the running sessions tick, and stop or
 * discard them.
 *
 * The page uses the same `useRunningSession` query as the shell, so
 * there is one request stream and not two: the poll that feeds the
 * clock in the top bar is the poll that feeds this page.
 */
export function Focus() {
  const running = useRunningSession();
  const today = useStatistics("today");
  const start = useStartFocusSession();
  const toast = useToast();

  const [starting, setStarting] = useState(false);
  // The session whose task may be completed. The prompt lives here,
  // not in the card of the session: stopping the session unmounts the
  // card, and the prompt would go with it.
  const [completing, setCompleting] = useState<ActiveSession | null>(null);

  const sessions = running.data?.sessions ?? [];

  async function startBreak(label: string, minutes: number) {
    try {
      await start.mutateAsync({
        label,
        mode: "countdown",
        duration_minutes: minutes,
        category: "personal",
      });
      toast.push(`${label} started.`, "success");
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "The break was not started.", "danger");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Focus"
        caption="Start a focus session and watch it tick across all your devices."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => void startBreak("Break", SHORT_BREAK_MINUTES)}
              disabled={start.isPending}
            >
              <Coffee aria-hidden="true" className="size-4" />
              Short break
            </Button>
            <Button
              variant="outline"
              onClick={() => void startBreak("Long break", LONG_BREAK_MINUTES)}
              disabled={start.isPending}
            >
              <Coffee aria-hidden="true" className="size-4" />
              Long break
            </Button>
            <Button onClick={() => setStarting(true)}>
              <Play aria-hidden="true" className="size-4" />
              Start focus session
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Completed today"
          value={today.data?.kpis.session_count ?? 0}
          caption="Sessions logged today"
        />
        <StatCard
          label="Focus time today"
          value={`${Math.round(today.data?.kpis.total_minutes ?? 0)} min`}
          caption="Across every category"
        />
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">Active sessions</h3>
        {running.isPending ? (
          <p className="text-sm text-ink-muted">Looking for the running sessions...</p>
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No active sessions"
            description="Start one above. A session started from the CLI shows up here too."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sessions.map((session) => (
              <FocusSessionCard key={session.uid} session={session} onStopped={setCompleting} />
            ))}
          </div>
        )}
      </section>

      <FocusStartDialog open={starting} onOpenChange={setStarting} />

      <CompleteTaskDialog
        session={completing}
        onOpenChange={(open) => {
          if (!open) setCompleting(null);
        }}
      />
    </div>
  );
}
