/* TonyGists App Store - Firebase Cloud Messaging & Store Broadcast Service Worker */

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    if (event.data) {
      payload = event.data.json();
    }
  } catch (err) {
    try {
      const text = event.data ? event.data.text() : "";
      payload = { notification: { title: "Tonygists Store", body: text } };
    } catch (_) {}
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || "Tonygists App Store";
  const body = notif.body || data.body || data.message || "New store alert available.";
  const appId = data.appId || data.targetApp || "";
  const targetUrl = data.url || (appId ? `/?app=${encodeURIComponent(appId)}` : "/");

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: notif.icon || "/android-chrome-192x192.png",
      badge: "/favicon-48x48.png",
      tag: data.notificationId || `tg-broadcast-${Date.now()}`,
      data: {
        url: targetUrl,
        appId,
        notificationId: data.notificationId || ""
      }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || (data.appId ? `/?app=${encodeURIComponent(data.appId)}` : "/");

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client && targetUrl !== "/") {
            client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
