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
    w.gtag = (...args: unknown[]) => {
      w.dataLayer!.push(args);
    };
    w.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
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
    document.head.appendChild(script);
  }
  return w.gtag;
}

export default function GoogleAnalytics() {
  const pathname = usePathname();
  const [choice, setChoice] = useState<"unknown" | "granted" | "denied" | "hidden">("hidden");
  const lastPath = useRef<string>("");

  useEffect(() => {
    if (!VALID_ID || privacySignalOn()) return;
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      setChoice(saved === "granted" || saved === "denied" ? saved : "unknown");
    } catch {
      setChoice("unknown");
    }
  }, []);

  useEffect(() => {
    if (choice !== "granted" || !VALID_ID) return;
    const gtag = loadGtag();
    gtag("consent", "update", { analytics_storage: "granted" });
    const path = pathname && pathname.startsWith("/") ? pathname : "/";
    if (lastPath.current === path) return;
    lastPath.current = path;
    gtag("event", "page_view", {
      page_path: path,
      page_location: `${window.location.origin}${path}`,
      page_title: "ROCK CHAT",
    });
  }, [choice, pathname]);

  if (!VALID_ID || choice !== "unknown") return null;

  const decide = (value: "granted" | "denied") => {
    try {
      localStorage.setItem(CONSENT_KEY, value);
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
        bottom: "calc(12px + env(safe-area-inset-bottom))",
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
        Analytics അനുവദിക്കാമോ? Allow Google Analytics to count visits?
        Chat, message, email ഒന്നും അയക്കില്ല.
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

/**
 * Settings toggle so consent can be withdrawn (or given) at any time,
 * not only by clearing site data. Changing it reloads the page so a
 * withdrawn consent stops Google loading at all on the next load, and a
 * fresh grant starts from a clean page. With no measurement ID in the
 * Vercel env this honestly says analytics is not set up yet.
 */
export function AnalyticsConsentSetting() {
  const [choice, setChoice] = useState<"granted" | "denied" | "unknown">("unknown");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      setChoice(saved === "granted" || saved === "denied" ? saved : "unknown");
    } catch {}
  }, []);
  if (!VALID_ID) {
    return (
      <p className="profile-note">
        Analytics (Google Analytics) ഇപ്പോൾ setup ചെയ്തിട്ടില്ല — ഒന്നും അയക്കുന്നില്ല. /
        Analytics is not set up yet, so nothing is sent. The owner adds the
        free GA measurement ID in Vercel env only (never in chat or code).
      </p>
    );
  }
  const decide = (value: "granted" | "denied") => {
    try { localStorage.setItem(CONSENT_KEY, value); } catch {}
    setChoice(value);
    window.location.reload();
  };
  return (
    <div>
      <p className="profile-note">
        Analytics: {choice === "granted" ? "ON — page visits മാത്രം എണ്ണുന്നു, chat/message/email അയക്കില്ല" : choice === "denied" ? "OFF — Google-ലേക്ക് ഒന്നും അയക്കില്ല" : "ഇതുവരെ തിരഞ്ഞെടുത്തിട്ടില്ല"} /
        Google Analytics counts page visits only; chat, messages and email are never sent.
      </p>
      <span className="invite-share-row">
        <button type="button" className="profile-btn" aria-pressed={choice === "granted"} onClick={() => decide("granted")}>Analytics ON ചെയ്യൂ · Allow</button>
        <button type="button" className="profile-btn" aria-pressed={choice === "denied"} onClick={() => decide("denied")}>Analytics OFF ചെയ്യൂ · No thanks</button>
      </span>
    </div>
  );
}
