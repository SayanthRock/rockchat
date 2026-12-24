"use client";
import { useEffect } from "react";

type PeriodicSyncManager = {
  register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
  getTags: () => Promise<string[]>;
};

/** Early inline registration is in app/layout.tsx; this keeps it updated,
 * registers real Periodic Background Sync where the browser supports it
 * (installed PWA + permission), and preserves the push registration
 * (firebase-messaging-sw.js?config). */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    let onVisible: (() => void) | null = null;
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
        reg.update().catch(() => {});
        onVisible = () => { if (!document.hidden) reg.update().catch(() => {}); };
        document.addEventListener("visibilitychange", onVisible);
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
        // Periodic Sync above is the intended background refresh.
      } catch {}
    })();
    return () => { cancelled = true; if (onVisible) document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  return null;
}
