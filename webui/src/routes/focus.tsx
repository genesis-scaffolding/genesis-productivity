import { useRef, useState } from "react";
import { ClipboardList, Play } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { isQueuedWrite, useStartFocusSession } from "@/api/mutations";
import {
  useRefreshStatisticsOnSessionEnd,
  useActiveSessions,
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
import { askNotificationPermissionOnce } from "@/components/FocusStartDialog";
import { SessionTypeIcon } from "@/components/session-types/SessionTypeIcon";
import { focusDurations } from "@/lib/focus-quick-starts";
import { sessionTypeBody, sessionTypeCatalogue, type SessionType } from "@/lib/session-types";
import { useToast } from "@/providers/toast-provider";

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
 * The page reads the same running-session query as the shell, so
 * there is one request stream and not two: the poll that feeds the
 * clock in the top bar is the poll that feeds this page. The list
 * is the effective one (ADR-061): a session the client ended at
 * its due is gone from the cards before the poll confirms it.
 */
export function Focus() {
  const [searchParams, setSearchParams] = useSearchParams();
  const running = useActiveSessions();
  const today = useStatistics({ period: "today" });
  // The strip counts the completed sessions, so it follows a session
  // that ends on the server (the scheduler stopping a countdown, or a
  // stop from another device). The running-session poll is the signal.
  useRefreshStatisticsOnSessionEnd();
  const start = useStartFocusSession();
  const config = useUserConfig();
  const toast = useToast();

  // The lengths of the countdown sessions, from the user's
  // configuration: the quick starts begin a session of that length.
  // The document is the authority; the built-in length is the safety
  // net for a document that has not arrived yet.
  const durations = focusDurations(config.data?.fields ?? []);
  // The session types list in the document: the account's own types.
  const sessionTypesField = (config.data?.fields ?? []).find(
    (field) => field.path === "session_types.items",
  );
  const storedSessionTypes =
    typeof sessionTypesField?.stored === "string" ? sessionTypesField.stored : null;
  // The catalogue: the six built-ins plus the account's own, in that
  // order. The start menu lists the catalogue (ADR-056).
  const catalogue = sessionTypeCatalogue(durations, storedSessionTypes);

  // The session whose task may be completed. The prompt lives here,
  // not in the card of the session: stopping the session unmounts the
  // card, and the prompt would go with it.
  const [completing, setCompleting] = useState<ActiveSession | null>(null);
  // The dialog's own close and the close that follows a started
  // session are different things: the first takes the parameter out
  // of the URL, the second is part of the one URL update that opens
  // the overlay. The flag tells them apart.
  const startedRef = useRef(false);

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

  // The start dialog is URL state too: the `?start` parameter opens
  // it, presence-based, the way `?fullscreen` opens the overlay
  // (ADR-044). The phone's quick add tray points at it, so another
  // surface has to be able to reach it (ADR-052).
  const starting = searchParams.has("start");

  function openStartDialog() {
    const params = new URLSearchParams(searchParams);
    params.set("start", "1");
    setSearchParams(params);
  }

  function closeStartDialog() {
    const params = new URLSearchParams(searchParams);
    params.delete("start");
    setSearchParams(params, { replace: true });
  }

  // The session was started from the dialog: the overlay opens and
  // the dialog closes, in one URL update.
  //
  // The two cannot be two calls. The query string of a render is
  // what `useSearchParams` hands out, so a second call in the same
  // handler would start from the string before the first one and
  // would drop the overlay's parameter. One call, one string.
  //
  // The update replaces the entry the dialog pushed, so the browser
  // back button closes the overlay, the way it closes the overlay
  // the page opened by itself (ADR-044).
  function handleDialogStarted() {
    startedRef.current = true;
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        params.delete("start");
        params.set("fullscreen", "1");
        return params;
      },
      { replace: true },
    );
  }

  function handleDialogOpenChange(open: boolean) {
    if (open) {
      openStartDialog();
      return;
    }
    // The close that follows a started session is already in the
    // URL: the one update above closed the dialog and opened the
    // overlay.
    if (startedRef.current) {
      startedRef.current = false;
      return;
    }
    closeStartDialog();
  }

  async function startSessionType(type: SessionType) {
    try {
      const started = await start.mutateAsync(sessionTypeBody(type));
      // A queued start is not a session yet: the overlay would
      // open on nothing, so the page stays and says so.
      if (isQueuedWrite(started)) {
        toast.push(`${type.label} queued: it will start when you are back online.`, "info");
        return;
      }
      toast.push(`${type.label} started.`, "success");
      // The notification permission is asked once, from this gesture
      // (ADR-054): the moment the notifications are about.
      const ask = askNotificationPermissionOnce();
      if (ask === "unsupported") {
        toast.push(
          "To get focus notifications on this device, add the app to your Home Screen and open it from its icon.",
          "info",
        );
      }
      // The session is server state and the invalidation has already
      // refetched the active list, so the overlay opens on it.
      openFullscreen();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : "The session was not started.", "danger");
    }
  }

  // The start menu: the catalogue, the six built-ins and the
  // account's own types, each with its icon. A type starts right
  // away, with the request the built-ins send. The custom session is
  // the last item: it opens the dialog that takes the detail the
  // catalogue's entries do not ask for.
  const menuItems: MenuButtonItem[] = [
    ...catalogue.map((type) => ({
      id: type.id,
      label: type.displayLabel,
      icon: <SessionTypeIcon name={type.icon} />,
      onSelect: () => void startSessionType(type),
    })),
    {
      id: "custom",
      label: "Start custom session",
      icon: <ClipboardList aria-hidden="true" className="size-4" />,
      onSelect: openStartDialog,
    },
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
        onOpenChange={handleDialogOpenChange}
        onStarted={handleDialogStarted}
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
