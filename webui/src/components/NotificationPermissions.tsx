import { BellRing } from "lucide-react";

import { Button } from "@/components/ui/button";
import { GROUP_ROW, SettingsGroup } from "@/components/settings/SettingsGroup";
import {
  askNotificationPermissionOnce,
} from "@/components/FocusStartDialog";
import {
  defaultPromptStorage,
  hasPrompted,
  notificationSupport,
  readPermissionState,
  shouldPromptNow,
} from "@/lib/notifications";

/**
 * The browser notification control of the Settings page (ADR-054).
 *
 * The one-time "Enable notifications" control and the status line.
 * It is the fallback surface for anyone who missed the first prompt
 * (the first focus-session start) and for a re-ask after a
 * browser-side reset. After a denial the control says so and offers
 * nothing else: the browser remembers a denial, and the app does not
 * pretend it can re-show the prompt.
 *
 * The state is local: the permission is the browser's, the
 * prompt-once flag is in localStorage, and no provider holds either.
 */
export function NotificationPermissions() {
  const support = notificationSupport({
    hasNotificationApi: "Notification" in window,
    hasServiceWorker: "serviceWorker" in navigator,
  });
  const state = readPermissionState({
    hasNotificationApi: "Notification" in window,
    hasServiceWorker: "serviceWorker" in navigator,
  });
  const prompted = hasPrompted(defaultPromptStorage());
  const canAsk = support !== "unsupported" && shouldPromptNow(state, defaultPromptStorage());

  function enable() {
    const outcome = askNotificationPermissionOnce();
    if (outcome === "unsupported") return;
    // The prompt is on its way or already answered: the page re-reads
    // the state on the next render, which the click triggers.
  }

  const status =
    state === "unsupported"
      ? "Not supported in this browser. On an iPhone, add the app to your Home Screen and open it from its icon; notifications work inside the installed app."
      : state === "granted"
        ? "Enabled. Focus sessions notify you when a session ends and every 30 minutes of a running one."
        : state === "denied"
          ? "Blocked by the browser. Change it in your browser's site settings for this site; the app cannot ask again."
          : prompted
            ? "The browser was asked once and has not answered. Open the prompt, or enable notifications here."
            : "Not yet enabled. Focus sessions notify you when a session ends and every 30 minutes of a running one.";

  return (
    <SettingsGroup
      title="Browser notifications"
      description="The app notifies you in the browser: when a focus session ends, and every 30 minutes of a running one."
    >
      <div className={GROUP_ROW}>
        <p role="status" className="text-body text-ink-muted">
          {status}
        </p>
        {canAsk ? (
          <div className="mt-3">
            <Button type="button" size="sm" variant="outline" onClick={enable}>
              <BellRing aria-hidden="true" className="size-4" />
              Enable notifications
            </Button>
          </div>
        ) : null}
      </div>
    </SettingsGroup>
  );
}
