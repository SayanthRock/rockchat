/* ROCK CHAT FCM service worker. Public Firebase web config is passed as query
   parameters when registering, because service workers cannot read Vercel env vars.
   No secrets and no VAPID private key are in this file. */
importScripts("https://www.gstatic.com/firebasejs/10.13.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.13.2/firebase-messaging-compat.js");
const params = new URL(self.location.href).searchParams;
const config = {
  apiKey: params.get("apiKey") || undefined,
  authDomain: params.get("authDomain") || undefined,
  projectId: params.get("projectId") || undefined,
  storageBucket: params.get("storageBucket") || undefined,
  messagingSenderId: params.get("messagingSenderId") || undefined,
  appId: params.get("appId") || undefined,
};
if (config.apiKey && config.projectId && config.messagingSenderId && config.appId) {
  firebase.initializeApp(config);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = (payload.notification && payload.notification.title) || "ROCK CHAT";
    const body = (payload.notification && payload.notification.body) || "You have a new message";
    self.registration.showNotification(title, { body, icon: "/favicon.ico", data: payload.data || {} });
  });
}
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("/"));
});
