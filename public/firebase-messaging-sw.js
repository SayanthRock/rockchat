importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
const q = new URLSearchParams(self.location.search);
firebase.initializeApp({ apiKey: q.get("apiKey"), authDomain: q.get("authDomain"), projectId: q.get("projectId"), storageBucket: q.get("storageBucket"), messagingSenderId: q.get("messagingSenderId"), appId: q.get("appId") });
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = (payload.notification && payload.notification.title) || "ROCK CHAT";
  const body = (payload.notification && payload.notification.body) || "പുതിയ സന്ദേശം / New message";
  const data = payload.data || {};
  self.registration.showNotification(title, { body, icon: "/icon.svg", badge: "/icon.svg", tag: data.roomId || "rockchat", data: { url: data.url || "/" } });
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); const url = (e.notification.data && e.notification.data.url) || "/"; e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => { for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } } return clients.openWindow(url); })); });
