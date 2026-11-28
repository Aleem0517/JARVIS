/*
 * JARVIS notification service worker (Stage 5)
 * ============================================
 * Scope is intentionally small: JARVIS has no push server, so this worker does
 * not pretend to receive background messages. It only handles taps on
 * notifications the page already displayed, focusing an existing window and
 * opening the relevant JARVIS screen.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  const data = event.notification && event.notification.data ? event.notification.data : {};
  const target = typeof data.url === 'string' && data.url ? data.url : '/?open=reminders';
  event.notification.close();

  event.waitUntil(
    (async () => {
      const url = new URL(target, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (!client.url.startsWith(self.location.origin)) continue;
        await client.focus();
        if ('navigate' in client) {
          try {
            await client.navigate(url);
          } catch {
            // Some browsers refuse navigate() on uncontrolled clients.
          }
        }
        return;
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })(),
  );
});
