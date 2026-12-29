// Count-only Google Analytics events (user approved 2026-12-29).
// Privacy rules, enforced here:
// - Nothing is sent unless the visitor tapped "Allow" on the consent
//   banner (same localStorage key as components/GoogleAnalytics.tsx).
// - Only the event name and fixed category values below are sent.
//   Never pass message/post/story text, names, usernames, Gmail, user
//   ids, room ids, or any free-form string as a parameter.
const CONSENT_KEY = "rockchat-ga-consent";
const MEASUREMENT_ID = (process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "").trim();

export type AnalyticsEvent =
  | "login"
  | "message_sent"
  | "call_started"
  | "group_call_started"
  | "post_created"
  | "comment_created"
  | "story_created"
  | "follow"
  | "follow_request_sent"
  | "group_created"
  | "channel_created"
  | "community_created"
  | "download_apk"
  | "install_app_click"
  | "rock_ai_use";

type Category = "google" | "dm" | "group" | "channel" | "lobby" | "saved"
  | "voice" | "video" | "text" | "photo" | "chat" | "image" | "apk" | "pwa";

export function trackEvent(event: AnalyticsEvent, category?: Category): void {
  try {
    if (typeof window === "undefined") return;
    if (localStorage.getItem(CONSENT_KEY) !== "granted") return;
    const w = window as unknown as { gtag?: (...args: unknown[]) => void };
    if (!w.gtag) return; // GA not loaded yet; never load it from here.
    w.gtag("event", event, {
      ...(MEASUREMENT_ID ? { send_to: MEASUREMENT_ID } : {}),
      ...(category ? { category } : {}),
    });
  } catch {
    // Analytics must never break the app.
  }
}
