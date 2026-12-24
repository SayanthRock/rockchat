// ROCK CHAT service worker: PWA install + push notifications.
// Push config query params ഉണ്ടെങ്കിൽ മാത്രം Firebase messaging തുടങ്ങും;
// ഇല്ലെങ്കിലും install-ന് വേണ്ട fetch handler പ്രവർത്തിക്കും.
const q = new URLSearchParams(self.location.search);
if (q.get("apiKey")) {
  importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
  firebase.initializeApp({ apiKey: q.get("apiKey"), authDomain: q.get("authDomain"), projectId: q.get("projectId"), storageBucket: q.get("storageBucket"), messagingSenderId: q.get("messagingSenderId"), appId: q.get("appId") });
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = (payload.notification && payload.notification.title) || "ROCK CHAT";
    const body = (payload.notification && payload.notification.body) || "പുതിയ സന്ദേശം / New message";
    const data = payload.data || {};
    self.registration.showNotification(title, { body, icon: "/icons/192", badge: "/icons/192", tag: data.roomId || "rockchat", data: { url: data.url || "/" } });
  });
}
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(clients.claim()); });
// Network മാത്രം: പഴയ cache കാണിക്കില്ല, പക്ഷേ install criteria പൂർത്തിയാകും.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).catch(() => {
      if (e.request.mode === "navigate") {
        return new Response(
          "<!doctype html><html lang=\"ml\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>ROCK CHAT</title><body style=\"font-family:sans-serif;background:#0b0e14;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px\"><div><h1>ROCK CHAT</h1><p>Internet കിട്ടുന്നില്ല. പരിശോധിച്ച് വീണ്ടും try ചെയ്യൂ.</p><button onclick=\"location.reload()\" style=\"min-height:48px;padding:0 22px;border:0;border-radius:14px;background:linear-gradient(135deg,#00c853,#2979ff);color:#fff;font-weight:800\">വീണ്ടും try ചെയ്യൂ / Retry</button></div>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }
      return Response.error();
    })
  );
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); const url = (e.notification.data && e.notification.data.url) || "/"; e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => { for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } } return clients.openWindow(url); })); });
