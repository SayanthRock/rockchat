"use client";
import { arrayRemove, arrayUnion, doc, setDoc, updateDoc } from "firebase/firestore";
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
 *
 * Registration runs on every sign-in/page load, so an unchanged token for
 * the same account is not re-written to Firestore for 7 days (the cache
 * holds only a SHA-256 of the token, never the token itself). Logout must
 * call unregisterWebPush BEFORE sign-out: afterwards the owner-only rules
 * make removal impossible and the token would keep pointing at this
 * device for the signed-out account.
 */
const CACHE_KEY = "rockchat-web-push";
const REWRITE_AFTER_MS = 7 * 24 * 3600 * 1000;

async function tokenHash(token: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function currentToken(): Promise<string> {
  if (!app || !vapidKey) return "";
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return "";
  if (!("Notification" in window) || Notification.permission !== "granted") return "";
  const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
  if (!(await isSupported().catch(() => false))) return "";
  const q = new URLSearchParams(
    Object.entries(firebaseConfig).filter(([, v]) => !!v) as [string, string][],
  );
  const registration = await navigator.serviceWorker.register(
    `/firebase-messaging-sw.js?${q.toString()}`,
    { scope: "/firebase-cloud-messaging-push-scope", updateViaCache: "none" },
  );
  return (await getToken(getMessaging(app), {
    vapidKey,
    serviceWorkerRegistration: registration,
  })) || "";
}

export async function registerWebPush(uid: string): Promise<boolean> {
  try {
    if (!db || !uid) return false;
    const token = await currentToken();
    if (!token) return false;
    const hash = await tokenHash(token).catch(() => "");
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null") as
        { uid?: string; hash?: string; at?: number } | null;
      if (cached?.uid === uid && hash && cached.hash === hash
          && typeof cached.at === "number" && Date.now() - cached.at < REWRITE_AFTER_MS) return true;
    } catch { /* cache is best-effort */ }
    await setDoc(
      doc(db, "users", uid, "private", "profile"),
      { fcmTokens: arrayUnion(token) },
      { merge: true },
    );
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ uid, hash, at: Date.now() })); } catch {}
    return true;
  } catch {
    return false;
  }
}

export async function unregisterWebPush(uid: string): Promise<void> {
  try {
    if (!db || !uid) return;
    const token = await currentToken().catch(() => "");
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null") as { uid?: string } | null;
      if (cached?.uid === uid) localStorage.removeItem(CACHE_KEY);
    } catch {}
    if (!token) return;
    // Never let a slow/offline removal hang logout.
    await Promise.race([
      updateDoc(doc(db, "users", uid, "private", "profile"), { fcmTokens: arrayRemove(token) }),
      new Promise(resolve => setTimeout(resolve, 3000)),
    ]).catch(() => {});
  } catch { /* logout must always proceed */ }
}
