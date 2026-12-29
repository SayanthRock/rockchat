"use client";
import { arrayUnion, doc, setDoc } from "firebase/firestore";
import { app, db, firebaseConfig, vapidKey } from "./firebase";

/**
 * Register this browser for FCM web push and save the token on the owner's
 * private profile (users/{uid}/private/profile.fcmTokens), the same place
 * the native app and functions/index.js already use.
 *
 * Honest limits: this only registers the token (free). Actually sending a
 * push needs the Cloud Functions sender deployed, which needs Blaze, so on
 * Spark no push is delivered yet. Permission is never requested here: the
 * caller must already have Notification.permission === "granted".
 */
export async function registerWebPush(uid: string): Promise<boolean> {
  try {
    if (!app || !db || !vapidKey || !uid) return false;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return false;
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
    if (!(await isSupported().catch(() => false))) return false;
    const q = new URLSearchParams(
      Object.entries(firebaseConfig).filter(([, v]) => !!v) as [string, string][],
    );
    const registration = await navigator.serviceWorker.register(
      `/firebase-messaging-sw.js?${q.toString()}`,
      { scope: "/firebase-cloud-messaging-push-scope", updateViaCache: "none" },
    );
    const token = await getToken(getMessaging(app), {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) return false;
    await setDoc(
      doc(db, "users", uid, "private", "profile"),
      { fcmTokens: arrayUnion(token) },
      { merge: true },
    );
    return true;
  } catch {
    return false;
  }
}
