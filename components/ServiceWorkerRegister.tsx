"use client";
import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../lib/firebase";
import { registerWebPush } from "../lib/push";

type PeriodicSyncManager = {
  register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
  getTags: () => Promise<string[]>;
};

const REFRESH_THROTTLE_MS = 15 * 60 * 1000;
const REFRESH_KEY = "rockchat-last-launch-refresh";

/** Early inline registration is in app/layout.tsx; this keeps it updated,
 * registers real Periodic Background Sync where the browser supports it
 * (installed PWA + permission), and preserves the push registration
 * (firebase-messaging-sw.js?config).
 *
 * Chrome may never fire Periodic Sync when site engagement is zero, so this
 * also runs a throttled refresh-on-launch path (launch / online / visible /
 * focus / pageshow). It only asks the SW to revalidate public app-shell
 * assets and /api/version; no private/chat data is fetched or cached. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    (async () => {
      try {
        const existing = await navigator.serviceWorker.getRegistration("/");
        const script = existing?.active?.scriptURL || existing?.installing?.scriptURL || existing?.waiting?.scriptURL || "";
        // An existing registration can briefly have no active/installing/
        // waiting worker while it updates. Re-registering then could replace
        // the push worker, so only replace a known unrelated script.
        const reg = existing && (!script || script.includes("/sw.js") || script.includes("firebase-messaging-sw"))
          ? existing
          : await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        if (cancelled) return;
        let inFlight = false;
        const refreshOnLaunch = () => {
          if (cancelled || inFlight || document.hidden || !navigator.onLine) return;
          const now = Date.now();
          try {
            const last = Number(localStorage.getItem(REFRESH_KEY) || 0);
            if (now - last < REFRESH_THROTTLE_MS) return;
            localStorage.setItem(REFRESH_KEY, String(now));
          } catch {}
          inFlight = true;
          reg.update().catch(() => {}).finally(() => { inFlight = false; });
          const worker = reg.active || reg.waiting || reg.installing || navigator.serviceWorker.controller;
          worker?.postMessage({ type: "ROCKCHAT_REFRESH_ON_LAUNCH" });
        };
        const onVisible = () => { if (!document.hidden) refreshOnLaunch(); };
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("online", refreshOnLaunch);
        window.addEventListener("focus", refreshOnLaunch);
        window.addEventListener("pageshow", refreshOnLaunch);
        cleanup = () => {
          document.removeEventListener("visibilitychange", onVisible);
          window.removeEventListener("online", refreshOnLaunch);
          window.removeEventListener("focus", refreshOnLaunch);
          window.removeEventListener("pageshow", refreshOnLaunch);
        };
        refreshOnLaunch();
        // Web push token registration (free): only after the user has
        // already granted notification permission elsewhere; never prompts.
        if (auth) {
          const unsubAuth = onAuthStateChanged(auth, (user) => {
            if (user) void registerWebPush(user.uid);
          });
          const prevCleanup = cleanup;
          cleanup = () => { unsubAuth(); prevCleanup?.(); };
        }
        // Periodic Background Sync: refresh app shell/version in background.
        // Chrome requires an installed PWA and granted permission; every
        // unsupported/denied path is a silent no-op.
        if (cancelled) return;
        const periodicSync = (reg as ServiceWorkerRegistration & { periodicSync?: PeriodicSyncManager }).periodicSync;
        if (periodicSync) {
          try {
            const status = await navigator.permissions.query({ name: "periodic-background-sync" as PermissionName });
            if (status.state === "granted") {
              const tags = await periodicSync.getTags().catch(() => [] as string[]);
              if (!tags.includes("rockchat-refresh")) {
                await periodicSync.register("rockchat-refresh", { minInterval: 12 * 60 * 60 * 1000 });
              }
            }
          } catch {}
        }
        // Do not register one-off Background Sync on every page load: when
        // online it fires immediately and repeats the shell/version refresh.
        // Periodic Sync (when Chrome fires it) plus the throttled
        // refresh-on-launch path above cover background and launch refresh.
      } catch {}
    })();
    return () => { cancelled = true; cleanup?.(); };
  }, []);
  return null;
}
