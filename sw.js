// Lamsa service worker: Web Push only (no offline caching, no fetch handling).
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {
    d = { title: "لَمْسَة", body: e.data ? e.data.text() : "" };
  }
  const title = d.title || "لَمْسَة";
  // iOS rule: every push MUST show a visible notification, otherwise
  // WebKit revokes the subscription after the third silent push.
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "assets/icon-192.png",
    badge: "assets/icon-192.png",
    dir: "rtl",
    lang: "ar",
    data: { url: d.url || "./" }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if ("focus" in c) { c.navigate(url); return c.focus(); }
      }
      return clients.openWindow(url);
    })
  );
});
