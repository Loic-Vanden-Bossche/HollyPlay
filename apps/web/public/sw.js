// Network-only portal. Never cache account data, authentication, video or artwork.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  const { player, game, lang } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(
      lang === 'fr' ? 'HollyPlay · Demande de jeu' : 'HollyPlay · Game request',
      {
        body: lang === 'fr' ? player + ' souhaite jouer à ' + game : player + ' wants to play ' + game,
        icon: '/hollyplay-192.png',
        lang,
      },
    ),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const url = new URL('/hollygaming.html#admin', self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const page = windows.find((client) => client.url === url);
      if (page) return page.focus();
      return self.clients.openWindow(url);
    })(),
  );
});
