importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
const q = new URLSearchParams(self.location.search);
firebase.initializeApp({ apiKey: q.get("apiKey"), authDomain: q.get("authDomain"), projectId: q.get("projectId"), storageBucket: q.get("storageBucket"), messagingSenderId: q.get("messagingSenderId"), appId: q.get("appId") });
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = (payload.notification && payload.notification.title) || "ROCK CHAT";
  const body = (payload.notification && payload.notification.body) || "പുതിയ സന്ദേശം / New message";
  self.registration.showNotification(title, { body, icon: "/icon.svg", badge: "/icon.svg", tag: "rockchat" });
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil(clients.openWindow("/")); });
