import { useState } from "react";
import { Brain, Coffee, Dumbbell, Moon, Play, Timer, Zap } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { useStartFocusSession } from "@/api/mutations";
import {
  useRefreshStatisticsOnSessionEnd,
  useRunningSession,
  useStatistics,
  useUserConfig,
} from "@/api/queries";
import type { ActiveSession } from "@/api/types";
import { CompleteTaskDialog } from "@/components/CompleteTaskDialog";
import { EmptyState } from "@/components/EmptyState";
import { FocusSessionCard } from "@/components/FocusSessionCard";
import { FocusSessionOverlay } from "@/components/FocusSessionOverlay";
import { FocusStartDialog } from "@/components/FocusStartDialog";
import { TextSkeleton } from "@/components/LoadingStates";
import { MenuButton, type MenuButtonItem } from "@/components/MenuButton";
import { PageHeader } from "@/components/PageHeader";
import { StatStrip } from "@/components/StatStrip";
import { focusBackgroundUrl, focusMusicAutoplay, focusMusicTrack, type TimeLogCategory } from "@/lib/focus";
import { useToast } from "@/providers/toast-provider";

/** The short break: five minutes. */
const SHORT_BREAK_MINUTES = 5;

/** The long break: fifteen minutes. */
const LONG_BREAK_MINUTES = 15;

/** The sessions a start menu can begin without a dialog. */
const QUICK_STARTS: Array<{ id: string; label: string; category: TimeLogCategory; icon: React.ReactNode }> = [
  { id: "short-break", label: "Short break", category: "break", icon: <Coffee aria-hidden="true" className="size-4" /> },
  { id: "long-break", label: "Long break", category: "break", icon: <Timer aria-hidden="true" className="size-4" /> },
  { id: "workout", label: "Workout", category: "workout", icon: <Dumbbell aria-hidden="true" className="size-4" /> },
  { id: "play", label: "Play", category: "play", icon: <Zap aria-hidden="true" className="size-4" /> },
  { id: "sleep", label: "Sleep", category: "sleep", icon: <Moon aria-hidden="true" className="size-4" /> },
];

/** The focus time and its sessions: the deep work of the day. */
const FOCUS_CATEGORIES: ReadonlyArray<TimeLogCategory> = ["work", "learning", "personal"];

/** The break time and its sessions: the rest of the day. */
const BREAK_CATEGORIES: ReadonlyArray<TimeLogCategory> = ["break", "play", "family"];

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
  const [searchParams, setSearchParams] = useSearchParams();
  const running = useRunningSession();
  const today = useStatistics("today");
  // The strip counts the completed sessions, so it follows a session
  // that ends on the server (the scheduler stopping a countdown, or a
  // stop from another device). The running-session poll is the signal.
  useRefreshStatisticsOnSessionEnd();
  const start = useStartFocusSession();
  const config = useUserConfig();
  const toast = useToast();

  const [starting, setStarting] = useState(false);
  // The session whose task may be completed. The prompt lives here,
  // not in the card of the session: stopping the session unmounts the
  // card, and the prompt would go with it.
  const [completing, setCompleting] = useState<ActiveSession | null>(null);

  const sessions = running.data?.sessions ?? [];

  // The fullscreen overlay, URL state: the `?fullscreen` parameter is
  // presence-based, the way the `view` parameter treats a hand-edited
  // value. Opening pushes a history entry, so the browser back button
  // closes it; dismissing and stopping drop the parameter without a
  // new entry, because the page behind is still this page. Opening is
  // by the card's maximize button, by the clock pill, or by starting
  // a session on this page, which lands the user in the striking view
  // of the session they just started.
  const fullscreen = searchParams.has("fullscreen");
  // The overlay shows the same session the pill shows: the most
  // recent one, so the overlay, the card and the pill never disagree.
  const overlaySession = sessions[0] ?? null;
  // The overlay's background, from the user's configuration: the
  // guard has fetched the document, and the settings page's patch
  // writes it back into this cache, so a saved URL shows on the next
  // render with no extra request. The chain is the category's own
  // background, else the default, else the gradient (ADR-045).
  const backgroundValues: Record<string, unknown> = {};
  for (const field of config.data?.fields ?? []) {
    backgroundValues[field.path] = field.value;
  }
  const overlayImageUrl = focusBackgroundUrl(backgroundValues, overlaySession?.category ?? "");
  // The overlay's music, from the user's configuration: the track the
  // session's own category plays, else the default track, else
  // nothing (ADR-049). The catalogue travels with the document, in
  // the field's own options.
  const musicField = (config.data?.fields ?? []).find((field) => field.path === "focus.music_track");
  const overlayMusic = focusMusicTrack(
    backgroundValues,
    musicField?.options ?? [],
    overlaySession?.category ?? "",
  );
  // Whether the music starts by itself when the overlay opens.
  const overlayAutoplay = focusMusicAutoplay(backgroundValues);

  function openFullscreen() {
    const params = new URLSearchParams(searchParams);
    params.set("fullscreen", "1");
    setSearchParams(params);
  }

  function closeFullscreen() {
    const params = new URLSearchParams(searchParams);
    params.delete("fullscreen");
    setSearchParams(params, { replace: true });
  }

  async function startCountdown(label: string, minutes: number) {
    try {
      await start.mutateAsync({
        label,
        mode: "countdown",
        duration_minutes: minutes,
        category: "break",
      });
      toast.push(`${label} started.`, "success");
      // The session is server state and the invalidation has already
      // refetched the active list, so the overlay opens on it.
      openFullscreen();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "The session was not started.", "danger");
    }
  }

  async function startCountUp(item: (typeof QUICK_STARTS)[number]) {
    try {
      await start.mutateAsync({
        label: item.label,
        mode: "countup",
        category: item.category,
      });
      toast.push(`${item.label} started.`, "success");
      openFullscreen();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "The session was not started.", "danger");
    }
  }

  // The start menu: work goes to the full dialog, the rest start
  // right away, each with its own label and category.
  const menuItems: MenuButtonItem[] = [
    { id: "work", label: "Work", icon: <Brain aria-hidden="true" className="size-4" />, onSelect: () => setStarting(true) },
    ...QUICK_STARTS.map((item) => ({
      id: item.id,
      label: item.label,
      icon: item.icon,
      onSelect: () => {
        if (item.id === "short-break") void startCountdown("Short break", SHORT_BREAK_MINUTES);
        else if (item.id === "long-break") void startCountdown("Long break", LONG_BREAK_MINUTES);
        else void startCountUp(item);
      },
    })),
  ];

  // The day's figures. The focus time and its sessions count the
  // work of the day; the break time and its sessions count its rest.
  // The two together are the whole, and a reader sees which is which.
  const byCategory = today.data?.by_category ?? [];
  const minutes = (categories: ReadonlyArray<TimeLogCategory>) =>
    categories.reduce(
      (sum, category) => sum + (byCategory.find((entry) => entry.category === category)?.total_seconds ?? 0),
      0,
    );
  const count = (categories: ReadonlyArray<TimeLogCategory>) =>
    categories.reduce(
      (sum, category) => sum + (byCategory.find((entry) => entry.category === category)?.count ?? 0),
      0,
    );
  const focusMinutes = minutes(FOCUS_CATEGORIES);
  const breakMinutes = minutes(BREAK_CATEGORIES);
  const formatMinutes = (totalSeconds: number) => `${Math.round(totalSeconds / 60)} min`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Focus"
        caption="Start a focus session and watch it tick across all your devices."
        actions={
          <MenuButton
            label="Start session"
            icon={<Play aria-hidden="true" className="size-4" />}
            items={menuItems}
            disabled={start.isPending}
          />
        }
      />

      <StatStrip
        figures={[
          {
            label: "Sessions today",
            value: count(FOCUS_CATEGORIES),
            caption: "Work, learning and personal",
            loading: today.isPending,
          },
          {
            label: "Tasks completed today",
            value: today.data?.tasks_completed ?? 0,
            loading: today.isPending,
          },
          {
            label: "Focus time today",
            value: formatMinutes(focusMinutes),
            caption: "Work, learning and personal",
            loading: today.isPending,
          },
          {
            label: "Break time today",
            value: formatMinutes(breakMinutes),
            caption: "Break, play and family",
            loading: today.isPending,
          },
        ]}
      />

      <section className="space-y-3">
        <h3 className="text-lead font-semibold text-ink">Active sessions</h3>
        {running.isPending ? (
          <TextSkeleton lines={2} />
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No active sessions"
            description="Start one above. A session started from the CLI shows up here too."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sessions.map((session) => (
              <FocusSessionCard
                key={session.uid}
                session={session}
                onStopped={setCompleting}
                onOpenFullscreen={openFullscreen}
              />
            ))}
          </div>
        )}
      </section>

      <FocusStartDialog
        open={starting}
        onOpenChange={setStarting}
        onStarted={openFullscreen}
      />

      <CompleteTaskDialog
        session={completing}
        onOpenChange={(open) => {
          if (!open) setCompleting(null);
        }}
      />

      {/* The overlay: the page's own state (the parameter) and its
          own poll. It is rendered last, so it is the topmost thing
          the page draws, over the shell the page sits in. */}
      {fullscreen && overlaySession ? (
        <FocusSessionOverlay
          session={overlaySession}
          imageUrl={typeof overlayImageUrl === "string" ? overlayImageUrl : ""}
          musicUrl={overlayMusic.url}
          musicLabel={overlayMusic.label}
          musicAutoplay={overlayAutoplay}
          onClose={closeFullscreen}
          onStopped={setCompleting}
        />
      ) : null}
    </div>
  );
}
