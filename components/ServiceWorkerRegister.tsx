"use client";
import { useEffect } from "react";

/** Early inline registration is in app/layout.tsx; this keeps it updated.
 * Push registration (firebase-messaging-sw.js?config) is preserved. */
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
      } catch {}
    })();
    return () => { cancelled = true; if (onVisible) document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  return null;
}
