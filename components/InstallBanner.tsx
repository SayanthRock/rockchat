"use client";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

/**
 * Easy install on every phone:
 * - Registers the service worker needed for PWA install
 *   (leaves push registration untouched).
 * - Shows an Install app button when Chrome offers the install prompt.
 * - On iPhone Safari, explains Share → Add to Home Screen.
 * - Shows nothing inside the app (APK / standalone).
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
          if (!existing || (!script.includes("/sw.js") && !script.includes("firebase-messaging-sw"))) {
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
    <div
      role="region"
      aria-label="ROCK CHAT install"
      style={{
        position: "fixed",
        left: 12,
        right: 12,
        bottom: "calc(12px + env(safe-area-inset-bottom))",
        zIndex: 9998,
        maxWidth: 560,
        margin: "0 auto",
        maxHeight: "calc(100dvh - 24px)",
        overflow: "hidden",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
        padding: "12px 14px",
        borderRadius: 20,
        background: "rgba(11,14,20,.92)",
        color: "#fff",
        boxShadow: "0 12px 40px rgba(0,0,0,.45)",
        backdropFilter: "blur(14px)",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/192" alt="" width={44} height={44} style={{ width: 44, height: 44, maxWidth: 44, maxHeight: 44, objectFit: "cover", display: "block", borderRadius: 12, flex: "0 0 44px" }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ display: "block", fontSize: 15 }}>ROCK CHAT</strong>
        <span style={{ fontSize: 13, opacity: 0.85 }}>
          {iosHint
            ? "Tap Safari Share (⬆) → Add to Home Screen → Add"
            : "Install as an app on your phone for easy opening"}
        </span>
      </div>
      {promptEvent && (
        <button
          type="button"
          onClick={install}
          style={{
            flex: "0 0 auto",
            minHeight: 48,
            padding: "0 18px",
            border: 0,
            borderRadius: 14,
            background: "linear-gradient(135deg,#00c853,#2979ff)",
            color: "#fff",
            fontWeight: 800,
            fontSize: 15,
          }}
        >
          Install
        </button>
      )}
      <button
        type="button"
        aria-label="Later"
        onClick={dismiss}
        style={{
          flex: "0 0 auto",
          width: 44,
          height: 48,
          border: 0,
          borderRadius: 14,
          background: "rgba(255,255,255,.12)",
          color: "#fff",
          fontSize: 16,
        }}
      >
        ✕
      </button>
    </div>
  );
}
