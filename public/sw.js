// Shows Dovrixa notifications on phones, where pages cannot create them directly. Caches nothing.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).pathname.startsWith("/chat"));
    if (!open) return self.clients.openWindow("/chat");
    await open.focus();
    open.postMessage({ type: "open-alert", destination: event.notification.data });
  })());
});
