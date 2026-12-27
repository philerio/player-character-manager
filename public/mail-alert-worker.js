// Staged for a future connected deployment. Never registered in the local
// fork. No fetch handler, cached data, payload rendering or external links.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("Campaign Manager", {
      body: "You have new campaign mail.",
      icon: "/player-character-manager-icon-192.png",
      tag: "campaign-mail",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.openWindow(new URL("/#inbox", self.location.origin).href),
  );
});
