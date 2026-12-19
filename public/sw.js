// Minimal service worker: makes the panel installable and lets the app shell open while the
// PC is unreachable (it then shows "Conectando ao servidor…"). Live data (/api/) is never cached.
// Also shows the alerts the PC pushes to this device ("Avisos", server/push.mjs).
const CACHE = "pcmon-shell-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request.mode === "navigate" ? "/" : e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request.mode === "navigate" ? "/" : e.request).then((r) => r ?? Response.error())),
  );
});

// Um aviso do PC (alerta novo ou teste). O iPhone exige mostrar uma notificação para cada push recebido.
self.addEventListener("push", (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { /* texto solto */ }
  e.waitUntil(
    self.registration.showNotification(msg.title || "PC Monitor", {
      body: msg.body || "",
      tag: msg.tag || undefined, // o mesmo alerta substitui o anterior em vez de empilhar
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: msg.url || "/" },
    }),
  );
});

// Tocar no aviso abre o painel (ou traz para a frente o que já está aberto).
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
