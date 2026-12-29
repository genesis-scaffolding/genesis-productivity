import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Brain,
  ClipboardList,
  ClipboardPlus,
  Coffee,
  Dumbbell,
  Moon,
  Plus,
  Square,
  StickyNote,
  Timer,
  Zap,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useStartFocusSession, useStopFocusSession } from "@/api/mutations";
import { askNotificationPermissionOnce } from "@/components/FocusStartDialog";
import { useRunningSession, useUserConfig } from "@/api/queries";
import type { ActiveSession, ConfigField } from "@/api/types";
import {
  focusDurations,
  quickStartBody,
  quickStarts,
  type QuickStart,
} from "@/lib/focus-quick-starts";
import {
  ADD_TASK_ACTION_ID,
  CUSTOM_SESSION_ACTION_ID,
  NEW_JOURNAL_ACTION_ID,
  QUICK_ACTIONS_PATH,
  isSessionAction,
  quickActionCatalogue,
  quickActionIds,
} from "@/lib/quick-actions";
import { newTaskHref } from "@/lib/task-new-link";
import { cn } from "@/lib/utils";
import { useToast } from "@/providers/toast-provider";

import { Button } from "./ui/button";

/**
 * The phone's quick add tray.
 *
 * The capture button of the bottom bar opens a column of pills above
 * itself, and the button turns into an `x`: the icon rotates 45
 * degrees, and the tray rolls out of the button. Tapping the `x`
 * rotates it back and the tray collapses (ADR-052).
 *
 * **The tray is transparent.** Each pill carries its own surface, so
 * the pills read as hovering over the content rather than as a panel
 * that covers it.
 *
 * **The pills, from the button upwards:** the actions the account
 * chose in the settings (ADR-055). The app's own list is add a task
 * and the six quick starts, and an account that has said nothing
 * sees that list. Every session pill is a quick start from the
 * shared list: it starts right away, no form. The custom session
 * form lives on the focus page's menu, and the tray reaches it
 * through a link.
 *
 * **The tray has two modes, and the running session decides which.**
 * While no session is running, the tray offers the chosen pills
 * above. While a session is running, the pills that start a session
 * are gone and the tray offers one red-ish pill that stops the
 * running session: a tray that offered to start a session while one
 * was running would be offering to start a second one. The pills
 * that do not start a session stay: they are what the button did
 * before the tray existed.
 *
 * **A quick start pill starts the session and then opens it.** The
 * quick start pills send the request the focus page's menu sends and
 * navigate to `/focus?fullscreen=1`, which is where that menu lands.
 * The tray is the phone's copy of the menu, and a copy that behaved
 * differently would be a second thing to learn. The custom session
 * pill does not start anything: it opens the focus page's start
 * dialog, which is where that menu begins.
 *
 * The tray's own open state is local: it is a transient affordance,
 * not a destination, and a link that opens a tray is not a link
 * anybody wants to send.
 */

/** The id of the tray, for the button's `aria-controls`. */
const TRAY_ID = "quick-add-tray";

/** How long a pill waits before it rolls out, added per pill. */
const PILL_DELAY_MS = 40;

/**
 * The icons of the quick starts.
 *
 * They are decoration, so they stay with the surface that draws
 * them; the behaviour they stand for is the shared list.
 */
const QUICK_START_ICONS: Record<string, ReactNode> = {
  work: <Brain aria-hidden="true" className="size-4" />,
  "short-break": <Coffee aria-hidden="true" className="size-4" />,
  "long-break": <Timer aria-hidden="true" className="size-4" />,
  workout: <Dumbbell aria-hidden="true" className="size-4" />,
  play: <Zap aria-hidden="true" className="size-4" />,
  sleep: <Moon aria-hidden="true" className="size-4" />,
};

/** One pill of the tray. */
interface Pill {
  /** The stable name of the pill. */
  id: string;
  /** The label the pill reads. */
  label: string;
  /** The icon the pill carries. */
  icon: ReactNode;
  /** The pill's own accessible name, when the visible label is not enough. */
  ariaLabel?: string;
  /** The destructive tone: the stop pill, and only the stop pill. */
  danger?: boolean;
  /** What the pill does. */
  run: () => void;
}

/**
 * The chosen actions, read out of the configuration document.
 *
 * The stored value is the list of ids, separated by commas. An unset
 * value is the app's own list, so a document that has not arrived
 * yet leaves the tray as it is today (ADR-055).
 */
function storedQuickActions(fields: ReadonlyArray<ConfigField> | undefined): string | null {
  const field = fields?.find((entry) => entry.path === QUICK_ACTIONS_PATH);
  return typeof field?.stored === "string" ? field.stored : null;
}

export function MobileQuickAdd() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const start = useStartFocusSession();
  const stop = useStopFocusSession();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The running sessions: the poll the shell already runs. The tray
  // joins that poll instead of asking for a second one, so the mode
  // is as fresh as the clock pill at the top of the frame.
  const running = useRunningSession();
  const sessions = running.data?.sessions ?? [];
  // The lengths of the countdown sessions, from the user's
  // configuration: the tray is the phone's copy of the focus page's
  // menu, so it starts the session of the length the account
  // configured. The query key is the one the focus page and the
  // settings page use, so there is one request stream and the two
  // surfaces cannot disagree.
  const config = useUserConfig();
  const durations = focusDurations(config.data?.fields ?? []);
  // The most recent session leads: the clock pill's rule, the
  // overlay's rule, the focus page's rule.
  const live = sessions[0] ?? null;
  // How many other sessions are running: the clock pill's badge.
  const extra = sessions.length - 1;

  // Escape closes the tray and hands the focus back to the button.
  //
  // A press outside the tray does not close it: there is no backdrop,
  // and a backdrop would have to lie over the content and fight the
  // frame's scroll (ADR-039).
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // A picked pill closes the tray: the action was taken, and the
  // bar stays on the page it was on.
  function pick(action: () => void) {
    setOpen(false);
    action();
  }

  // The task form is a page, and the page remembers where it was
  // opened from, so the way back goes back (ADR-042).
  function openTaskForm() {
    navigate(newTaskHref(`${location.pathname}${location.search}`));
  }

  // The journal entry is a page too, and its create dialog is linkable
  // state: the parameter opens the dialog (ADR-055).
  function openJournalEntry() {
    navigate("/journal?new=misc");
  }

  // The custom session is the focus page's start dialog, which is
  // linkable state as well (ADR-052 section 4).
  function openCustomSession() {
    navigate("/focus?start=1");
  }

  async function startQuickStart(quickStart: QuickStart) {
    try {
      await start.mutateAsync(quickStartBody(quickStart));
      toast.push(`${quickStart.label} started.`, "success");
      // The notification permission is asked once, from this gesture
      // (ADR-054): the moment the notifications are about.
      const ask = askNotificationPermissionOnce();
      if (ask === "unsupported") {
        toast.push(
          "To get focus notifications on this device, add the app to your Home Screen and open it from its icon.",
          "info",
        );
      }
      // The same landing the focus page's menu lands on: the session
      // in the fullscreen overlay (ADR-044).
      navigate("/focus?fullscreen=1");
    } catch (error) {
      // A refused start stays on the page and says so. The focus
      // page's menu does the same: it stays and it toasts.
      toast.push(
        error instanceof ApiError ? error.message : `${quickStart.label} was not started.`,
        "danger",
      );
    }
  }

  // The stop: the same request the overlay and the clock pill send,
  // and the same toast. Stopping is immediate everywhere else in the
  // app, so it is immediate here too.
  async function stopSession(session: ActiveSession) {
    try {
      await stop.mutateAsync({
        uid: session.uid,
        body: { category: session.category },
      });
      toast.push(`Stopped: ${session.label}`, "success");
    } catch (error) {
      // A refused stop stays on the page and says so, like a refused
      // start.
      toast.push(
        error instanceof ApiError ? error.message : "The session was not stopped.",
        "danger",
      );
    }
  }

  // The pills, and the two modes.
  //
  // The pills are the actions the account chose, in the order it
  // chose them. The app's own list is the fallback, so an account
  // that has said nothing sees the tray it has always seen
  // (ADR-055).
  //
  // The mode is the running session: a session running means the
  // tray stops it and offers no start, and no session means the tray
  // starts. The pills that do not start a session stay either way:
  // they are what the button did before the tray existed.
  //
  // The swap happens in place: the poll updates the query, the
  // component re-renders, and the pills of the other mode unmount.
  // The button does not move and the tray does not close.
  const catalogue = quickActionCatalogue(durations);
  const chosen = quickActionIds(storedQuickActions(config.data?.fields), catalogue);

  const actionPills: Array<Pill> = [];
  for (const id of chosen) {
    const action = catalogue.find((entry) => entry.id === id);
    if (!action) continue;
    if (action.id === ADD_TASK_ACTION_ID) {
      actionPills.push({
        id: action.id,
        label: action.label,
        icon: <ClipboardPlus aria-hidden="true" className="size-4" />,
        run: () => pick(openTaskForm),
      });
      continue;
    }
    if (action.id === NEW_JOURNAL_ACTION_ID) {
      actionPills.push({
        id: action.id,
        label: action.label,
        icon: <StickyNote aria-hidden="true" className="size-4" />,
        run: () => pick(openJournalEntry),
      });
      continue;
    }
    if (action.id === CUSTOM_SESSION_ACTION_ID) {
      actionPills.push({
        id: action.id,
        label: action.label,
        icon: <ClipboardList aria-hidden="true" className="size-4" />,
        run: () => pick(openCustomSession),
      });
      continue;
    }
    // A quick start: the shared list, so the tray and the focus
    // page's menu cannot drift.
    const quickStart = quickStarts(durations).find((entry) => entry.id === action.id);
    if (!quickStart) continue;
    actionPills.push({
      id: quickStart.id,
      label: quickStart.display_label,
      icon: QUICK_START_ICONS[quickStart.id],
      run: () => pick(() => void startQuickStart(quickStart)),
    });
  }

  // The stop pill, when a session runs. It is the last element of
  // the array, so it is the top of the column: the column is drawn
  // bottom to top, so the last element is the pill furthest from
  // the button.
  function stopPillFor(session: ActiveSession): Pill {
    return {
      id: "stop",
      // The pill names the session it stops: "Stop Sleep", "Stop
      // Short break". The phone's clock pill shows only the clock,
      // so the tray is the one place the reader learns which session
      // the pill will stop.
      label: `Stop ${session.label}`,
      // The accessible name is the visible label, so the name and
      // the text on the pill agree (and the "+1" badge of the other
      // running sessions stays out of the name).
      ariaLabel: `Stop ${session.label}`,
      icon: <Square aria-hidden="true" className="size-4 fill-current" />,
      danger: true,
      run: () => pick(() => void stopSession(session)),
    };
  }

  const pills: Array<Pill> = live
    ? [...actionPills.filter((pill) => !isSessionAction(pill.id)), stopPillFor(live)]
    : actionPills;

  return (
    <div className="relative">
      {/* The button: a plus that turns into an x. It comes first in
          the DOM, so the tab order is the button and then the pills
          above it. */}
      <Button
        ref={buttonRef}
        size="icon"
        className="size-14 min-h-14 min-w-14 rounded-full shadow-[var(--bar-shadow)]"
        aria-label={open ? "Close the quick add menu" : "Add a task"}
        aria-expanded={open}
        aria-controls={TRAY_ID}
        onClick={() => setOpen((value) => !value)}
      >
        <Plus
          aria-hidden="true"
          className={cn(
            "size-6 transition-transform duration-300 ease-out motion-reduce:transition-none",
            open && "rotate-45",
          )}
        />
      </Button>

      {/* The tray: transparent, so the pills read as hovering.
          The pills are drawn bottom to top: the column is reversed,
          so the first pill is the one nearest the button.
          The tray is shrink-to-fit, so a label that may wrap would
          wrap inside a narrow pill: the labels do not wrap. */}
      <div
        id={TRAY_ID}
        role="group"
        aria-label="Quick add"
        // The closed tray is out of the tab order and out of the
        // accessibility tree, so the reader does not walk into a
        // hidden column of buttons.
        inert={!open}
        aria-hidden={!open}
        className={cn(
          "pointer-events-none absolute bottom-full right-0 z-10 mb-3 flex flex-col-reverse items-end gap-2",
          "transition-all duration-200 ease-out motion-reduce:transition-none",
          open ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
        )}
      >
        {pills.map((pill, index) => (
          <button
            key={pill.id}
            type="button"
            aria-label={pill.ariaLabel}
            style={{ transitionDelay: open ? `${index * PILL_DELAY_MS}ms` : "0ms" }}
            className={cn(
              "pointer-events-auto flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full border px-4",
              "text-body shadow-[var(--bar-shadow)] backdrop-blur-sm",
              "transition-all duration-200 ease-out motion-reduce:transition-none",
              // The destructive pill: the danger skin the phone's
              // clock pill already uses, on the tray's own pill. The
              // colour comes last, so it wins over the shared ink.
              pill.danger
                ? "border-danger/50 bg-danger/15 text-danger"
                : "border-line bg-panel text-ink",
              open ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
            )}
            onClick={pill.run}
          >
            {pill.icon}
            {pill.label}
            {pill.danger && extra > 0 ? (
              <span className="rounded-full bg-panel-muted px-1.5 text-[10px] text-ink-muted">
                +{extra}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}
