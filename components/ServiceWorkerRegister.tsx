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
        const reg = existing && (script.includes("/sw.js") || script.includes("firebase-messaging-sw"))
          ? existing
          : await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        if (cancelled) return;
        reg.update().catch(() => {});
        onVisible = () => { if (!document.hidden) reg.update().catch(() => {}); };
        document.addEventListener("visibilitychange", onVisible);
        // Periodic Background Sync: refresh app shell/version in background.
        // Chrome requires an installed PWA and granted permission; every
        // unsupported/denied path is a silent no-op.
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
        // One-off Background Sync fallback registration (same refresh tag).
        const syncManager = (reg as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }).sync;
        if (syncManager) syncManager.register("rockchat-refresh").catch(() => {});
      } catch {}
    })();
    return () => { cancelled = true; if (onVisible) document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  return null;
}
