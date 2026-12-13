/* DabbyMarket service worker — offline app shell */
const VERSION = "dabby-v2";
const APP_SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const PRECACHE_URLS = ["/", "/carte", "/messages", "/compte", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL)
      .then((c) => Promise.allSettled(PRECACHE_URLS.map((u) => c.add(u))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("dabby-") && !k.startsWith(VERSION)).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // NetworkFirst for HTML navigations
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(
      (async () => {
        try {
          // Connexion faible : au-delà de 4 s on sert la version en cache plutôt que d'attendre indéfiniment.
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 4000);
          const cachedFirst = await caches.match(req);
          let fresh;
          try {
            fresh = await fetch(req, { signal: ctrl.signal });
          } catch (e) {
            if (cachedFirst) return cachedFirst;
            throw e;
          } finally {
            clearTimeout(timer);
          }
          const cache = await caches.open(RUNTIME);
          cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const cached = (await caches.match(req)) || (await caches.match("/"));
          return (
            cached ||
            new Response("<h1>Hors connexion</h1><p>Reconnectez-vous pour continuer.</p>", {
              headers: { "Content-Type": "text/html; charset=utf-8" },
              status: 503,
            })
          );
        }
      })(),
    );
    return;
  }

  // CacheFirst for same-origin hashed assets
  if (/\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|svg|webp|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(RUNTIME).then((c) => c.put(req, copy));
          return res;
        });
      }),
    );
  }
});


// ---------------------------------------------------------------------------
// Notifications push (Web Push). Le contenu vient du serveur (push-dispatch) :
// titre / texte courts, jamais de contenu privé de message.
// ---------------------------------------------------------------------------
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = (data.title || "DabbyMarket").toString().slice(0, 80);
  event.waitUntil(
    self.registration.showNotification(title, {
      body: (data.body || "").toString().slice(0, 160),
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag || undefined,       // même tag = remplace au lieu d'empiler
      renotify: false,
      data: { url: typeof data.url === "string" ? data.url : "/", nid: data.nid || null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/";
  // Chemin interne uniquement : jamais d'URL externe.
  const path = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        if (new URL(c.url).origin === self.location.origin && "focus" in c) {
          await c.focus();
          // L'application enregistre l'ouverture vérifiée (paramètre nid) puis navigue.
          c.postMessage({ type: "dm-notification-click", url: path });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// Si le navigateur renouvelle l'abonnement, l'application se réabonne à sa prochaine ouverture.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((cs) => cs.forEach((c) => c.postMessage({ type: "dm-push-resubscribe" }))),
  );
});
