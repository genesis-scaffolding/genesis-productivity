/**
 * The pass-through service worker of the PWA (ADR-054).
 *
 * It exists for two reasons and does nothing else: the site is
 * installable on iPhone (a Home Screen web app, which is the
 * precondition for the Notification API to exist there at all), and
 * it owns the display path the notifications go through,
 * `registration.showNotification`, which is the one path that works
 * on iPhone and desktop alike.
 *
 * There is no caching: a pass-through worker carries no stale-bundle
 * risk and no cache-invalidation machinery. There is no `push`
 * handler yet: Web Push is the documented follow-up (ADR-054).
 */

/**
 * A notification was tapped: focus the app's open window, or open
 * the focus page in a new one. The tap leads to `/focus`, the page
 * the session lives on (ADR-044).
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) return client.focus();
        }
        return self.clients.openWindow("/focus");
      }),
  );
});
