"use client";
import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

/**
 * എല്ലാ phone-ലും എളുപ്പത്തിൽ install ചെയ്യാൻ:
 * - PWA install-ന് വേണ്ട service worker register ചെയ്യുന്നു
 *   (push registration ഉണ്ടെങ്കിൽ അതിനെ തൊടില്ല).
 * - Chrome install prompt വന്നാൽ "App install ചെയ്യൂ" button കാണിക്കുന്നു.
 * - iPhone Safari-യിൽ Share -> Add to Home Screen എന്ന് പറയുന്നു.
 * - App-നുള്ളിൽ (APK / standalone) ഒന്നും കാണിക്കില്ല.
 */
export default function InstallBanner() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true ||
        navigator.userAgent.includes("RockChatApp") ||
        new URLSearchParams(window.location.search).get("app") === "1";
      if (standalone) return;
      const dismissedAt = Number(localStorage.getItem("rockchat-install-dismissed-at") || 0);
      if (dismissedAt && Date.now() - dismissedAt < 14 * 24 * 60 * 60 * 1000) return;
    } catch {}

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistration("/")
        .then((existing) => {
          const script = existing?.active?.scriptURL || existing?.installing?.scriptURL || existing?.waiting?.scriptURL || "";
          // An existing registration with no worker yet (mid-update) must
          // not be replaced: that could drop the push worker's config.
          if (!existing || (script && !script.includes("/sw.js") && !script.includes("firebase-messaging-sw"))) {
            return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
          }
          return undefined;
        })
        .catch(() => {});
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
      setHidden(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    const ua = navigator.userAgent;
    const isIpadOs = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    const isIos = /iPhone|iPad|iPod/.test(ua) || isIpadOs;
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    if (isIos && isSafari) {
      setIosHint(true);
      setHidden(false);
    }
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (hidden || (!promptEvent && !iosHint)) return null;

  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem("rockchat-install-dismissed-at", String(Date.now())); localStorage.removeItem("rockchat-install-dismissed"); } catch {}
  };

  const install = async () => {
    if (!promptEvent) return;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {}
    setPromptEvent(null);
    setHidden(true);
  };

  return (
    <div role="region" aria-label="ROCK CHAT install" className="install-banner">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/192" alt="" width={44} height={44} className="install-banner-icon" />
      <div className="install-banner-copy">
        <strong>ROCK CHAT</strong>
        <span>
          {iosHint
            ? <span className="inline-icon">Safari Share <Share size={13} aria-hidden="true" /> <span aria-hidden="true">&rarr;</span> Add to Home Screen <span aria-hidden="true">&rarr;</span> Add</span>
            : "Phone-ൽ app ആയി install ചെയ്യൂ, എളുപ്പത്തിൽ തുറക്കാം"}
        </span>
      </div>
      {promptEvent && (
        <button type="button" className="install-banner-cta" onClick={install}>
          <Download size={16} aria-hidden="true" />
          <span>Install</span>
        </button>
      )}
      <button type="button" className="install-banner-close" aria-label="പിന്നീട് / Dismiss" onClick={dismiss}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
