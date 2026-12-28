// ROCK CHAT service worker: PWA install + offline cache + push notifications.
const q = new URLSearchParams(self.location.search);
if (q.get("apiKey")) {
  importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
  firebase.initializeApp({ apiKey: q.get("apiKey"), authDomain: q.get("authDomain"), projectId: q.get("projectId"), storageBucket: q.get("storageBucket"), messagingSenderId: q.get("messagingSenderId"), appId: q.get("appId") });
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = (payload.notification && payload.notification.title) || "ROCK CHAT";
    const body = (payload.notification && payload.notification.body) || "New message";
    const data = payload.data || {};
    self.registration.showNotification(title, { body, icon: "/icons/192", badge: "/icons/192", tag: data.roomId || "rockchat", data: { url: data.url || "/" } });
  });
}
const VERSION = "rockchat-pwa-v2.9.72";
const STATIC_CACHE = VERSION + "-static";
const PAGE_CACHE = VERSION + "-pages";
const PRECACHE = ["/offline.html", "/manifest.webmanifest", "/icon.svg", "/lobby.svg", "/icons/192", "/icons/512", "/icons/maskable"];
self.addEventListener("install", (e) => {
  // Cache each shell asset on its own: addAll is atomic, so one failed
  // icon would leave even /offline.html uncached and break offline mode.
  e.waitUntil(caches.open(STATIC_CACHE).then((c) => Promise.allSettled(PRECACHE.map((path) => c.add(path)))).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))).then(() => clients.claim()));
});
let launchRefreshInFlight = null;
self.addEventListener("message", (e) => {
  if (!e.data) return;
  if (e.data.type === "SKIP_WAITING") self.skipWaiting();
  // Refresh-on-launch fallback for when Chrome Periodic Sync stays silent
  // (zero site engagement). Client throttles to 15 min; this in-flight guard
  // also collapses duplicate launch/online/focus messages. Public shell +
  // /api/version only — no private/chat data is fetched or cached.
  if (e.data.type === "ROCKCHAT_REFRESH_ON_LAUNCH") {
    if (!launchRefreshInFlight) {
      launchRefreshInFlight = refreshAppShell().catch(() => {}).finally(() => { launchRefreshInFlight = null; });
    }
    if (e.waitUntil) e.waitUntil(launchRefreshInFlight);
  }
});
self.addEventListener("push", () => {});
// Real background refresh: revalidate the app shell assets and check for a
// newer deployed version. No private/chat data is fetched or cached here.
async function refreshAppShell() {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.allSettled(PRECACHE.map(async (path) => {
    const res = await fetch(path, { cache: "no-cache" });
    if (res.ok) await cache.put(path, res.clone());
  }));
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    if (res.ok) {
      const info = await res.clone().json().catch(() => null);
      await cache.put("/__rockchat-last-sync", new Response(JSON.stringify({ at: new Date().toISOString(), version: (info && info.version) || null }), { headers: { "Content-Type": "application/json" } }));
      const clientsList = await clients.matchAll({ type: "window", includeUncontrolled: true });
      clientsList.forEach((c) => c.postMessage({ type: "ROCKCHAT_PERIODIC_SYNC", version: (info && info.version) || null }));
    }
  } catch {}
  await self.registration.update().catch(() => {});
}
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "rockchat-refresh") e.waitUntil(refreshAppShell());
});
self.addEventListener("sync", (e) => {
  if (e.tag === "rockchat-refresh") e.waitUntil(refreshAppShell());
});
function isCacheableStatic(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/screenshots/") || /\.(?:css|js|woff2?|png|jpg|jpeg|webp|svg|ico)$/.test(url.pathname);
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(PAGE_CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(async () => (await caches.match(req, { ignoreSearch: true })) || caches.match("/offline.html")));
    return;
  }
  if (isCacheableStatic(url)) {
    e.respondWith(caches.open(STATIC_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res; }).catch(() => cached);
      return cached || network;
    }));
  }
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  let url = (e.notification.data && e.notification.data.url) || "/"; try { const u = new URL(url, self.location.origin); url = u.origin === self.location.origin ? u.pathname + u.search + u.hash : "/"; } catch { url = "/"; }
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});

