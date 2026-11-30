/*
 * Service worker de l'espace jury DIWAA 2026.
 *
 * Confidentialité : aucune page ni donnée du jury n'est mise en cache. Seuls la page « hors connexion »
 * et les icônes sont conservées, pour afficher un écran propre quand le réseau manque.
 * Notifications push : affichage et ouverture de la page concernée (liens internes uniquement).
 */
const CACHE = "diwaa-shell-v1";
const OFFLINE_URL = "/hors-ligne.html";
const SHELL = [OFFLINE_URL, "/pwa/icon-192.png", "/pwa/badge-96.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Navigation : toujours le réseau ; la page hors connexion seulement en cas d'échec.
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});

const internalUrl = (href) => {
  try {
    const url = new URL(href || "/notifications", self.location.origin);
    return url.origin === self.location.origin ? url.href : new URL("/notifications", self.location.origin).href;
  } catch {
    return new URL("/notifications", self.location.origin).href;
  }
};

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Jury DIWAA 2026";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || undefined,
      icon: "/pwa/icon-192.png",
      badge: "/pwa/badge-96.png",
      lang: "fr",
      tag: data.tag || undefined,
      // Une nouvelle annonce de vote remplace la précédente mais fait quand même vibrer.
      renotify: Boolean(data.tag),
      data: { href: internalUrl(data.href) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = internalUrl(event.notification.data && event.notification.data.href);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w && "navigate" in w ? w.navigate(target) : undefined));
      return self.clients.openWindow(target);
    }),
  );
});
