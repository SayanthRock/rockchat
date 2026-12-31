"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// Google Analytics 4 (free) — privacy-safe by design:
// - The measurement ID comes ONLY from the NEXT_PUBLIC_GA_MEASUREMENT_ID
//   environment variable (set it in Vercel). No ID is hard-coded, and with
//   no valid ID this component renders nothing and loads nothing.
// - Nothing is loaded or sent until the visitor taps "Allow" (opt-in).
//   Declining is remembered and Google is never contacted.
// - Do Not Track / Global Privacy Control are honoured: no banner, no load.
// - Consent Mode v2: ad storage/personalisation stay denied forever;
//   Google Signals and ad personalisation are off; IPs are anonymised.
// - Only a sanitised page path is sent (pathname only — never the query
//   string or hash, which can carry invite links/usernames). No user id,
//   email, chat, message, or profile data is ever sent.

const CONSENT_KEY = "rockchat-ga-consent";
const CONSENT_AT_KEY = "rockchat-ga-consent-at";
// A "No thanks" is respected, but not forever with no way back: ask again
// after 30 days. Older builds stored no timestamp, so those visitors are
// asked once more — tapping No again restarts the 30 days.
const REASK_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const MEASUREMENT_ID = (process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "").trim();
const VALID_ID = /^G-[A-Z0-9]{4,}$/.test(MEASUREMENT_ID);

type Gtag = (...args: unknown[]) => void;

function privacySignalOn(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

function loadGtag(): Gtag {
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: Gtag };
  w.dataLayer = w.dataLayer || [];
  if (!w.gtag) {
    // gtag.js only processes the `arguments` object (the official snippet
    // pushes `arguments`, not an array). Pushing a plain array left every
    // queued consent/config/page_view unprocessed, so no hit was sent.
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    } as Gtag;
    w.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    // loadGtag only runs after the visitor tapped Allow, so grant analytics
    // storage BEFORE config. Configuring while still denied left the first
    // hit cookieless/unattributed, so Realtime could stay at zero.
    w.gtag("consent", "update", { analytics_storage: "granted" });
    w.gtag("js", new Date());
    w.gtag("config", MEASUREMENT_ID, {
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: false,
    });
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`;
    script.onerror = () => {
      // Blocked/offline load: forget the stub so a later visit/path change
      // can retry instead of queueing hits into a dead dataLayer forever.
      script.remove();
      delete w.gtag;
      w.dataLayer = [];
      window.dispatchEvent(new Event("rockchat-ga-load-failed"));
    };
    document.head.appendChild(script);
  }
  return w.gtag;
}

export default function GoogleAnalytics() {
  const pathname = usePathname();
  const [choice, setChoice] = useState<"unknown" | "granted" | "denied" | "hidden">("hidden");
  const lastPath = useRef<string>("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const onFail = () => {
      lastPath.current = "";
      setRetry((n) => n + 1);
    };
    window.addEventListener("rockchat-ga-load-failed", onFail);
    return () => window.removeEventListener("rockchat-ga-load-failed", onFail);
  }, []);

  useEffect(() => {
    if (!VALID_ID || privacySignalOn()) return;
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      if (saved === "granted") {
        setChoice("granted");
      } else if (saved === "denied") {
        const at = Number(localStorage.getItem(CONSENT_AT_KEY) || 0);
        setChoice(at && Date.now() - at < REASK_AFTER_MS ? "denied" : "unknown");
      } else {
        setChoice("unknown");
      }
    } catch {
      setChoice("unknown");
    }
  }, []);

  useEffect(() => {
    if (choice !== "granted" || !VALID_ID || retry > 2) return;
    const gtag = loadGtag();
    gtag("consent", "update", { analytics_storage: "granted" });
    const path = pathname && pathname.startsWith("/") ? pathname : "/";
    if (lastPath.current === path) return;
    lastPath.current = path;
    gtag("event", "page_view", {
      send_to: MEASUREMENT_ID,
      page_path: path,
      page_location: `${window.location.origin}${path}`,
      page_title: "ROCK CHAT",
    });
  }, [choice, pathname, retry]);

  if (!VALID_ID || choice !== "unknown") return null;

  const decide = (value: "granted" | "denied") => {
    try {
      localStorage.setItem(CONSENT_KEY, value);
      localStorage.setItem(CONSENT_AT_KEY, String(Date.now()));
    } catch {}
    setChoice(value);
  };

  return (
    <div
      role="dialog"
      aria-label="Analytics consent"
      style={{
        position: "fixed",
        left: 12,
        right: 12,
        bottom: "calc(88px + env(safe-area-inset-bottom))",
        zIndex: 9999,
        maxWidth: 520,
        margin: "0 auto",
        padding: "12px 14px",
        borderRadius: 16,
        background: "rgba(17, 24, 39, 0.96)",
        color: "#f9fafb",
        boxShadow: "0 12px 32px rgba(0,0,0,0.35)",
        fontSize: 14,
        lineHeight: 1.45,
      }}
    >
      <p style={{ margin: "0 0 10px" }}>
        Google Analytics അനുവദിക്കാമോ? Allow ചെയ്താൽ മാത്രം visit
        count ചെയ്യും, അല്ലെങ്കിൽ count വരില്ല. Chat, message, email
        ഒന്നും അയക്കില്ല.
      </p>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={() => decide("denied")}
          style={{
            padding: "8px 14px",
            borderRadius: 999,
            border: "1px solid rgba(255,255,255,0.35)",
            background: "transparent",
            color: "#f9fafb",
            cursor: "pointer",
          }}
        >
          No thanks
        </button>
        <button
          type="button"
          onClick={() => decide("granted")}
          style={{
            padding: "8px 14px",
            borderRadius: 999,
            border: "none",
            background: "#22c55e",
            color: "#052e16",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Allow
        </button>
      </div>
    </div>
  );
}
