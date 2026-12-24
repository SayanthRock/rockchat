"use client";
import { useEffect } from "react";

/** PWA service worker എപ്പോഴും register ചെയ്യും (install/offline/update).
 * Push registration (query params ഉള്ളത്) ഉണ്ടെങ്കിൽ അതിനെ തൊടില്ല —
 * ഒരേ file ആയതിനാൽ cache/offline അതിലും ഉണ്ട്. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    (async () => {
      try {
        const existing = await navigator.serviceWorker.getRegistration("/");
        const script = existing?.active?.scriptURL || existing?.installing?.scriptURL || existing?.waiting?.scriptURL || "";
        const reg = existing && script.includes("firebase-messaging-sw")
          ? existing
          : await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/", updateViaCache: "none" });
        if (cancelled) return;
        reg.update().catch(() => {});
        const onVisible = () => { if (!document.hidden) reg.update().catch(() => {}); };
        document.addEventListener("visibilitychange", onVisible);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, []);
  return null;
}
