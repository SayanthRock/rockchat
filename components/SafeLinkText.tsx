"use client";
import { useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Link safety check (free, on-device — no API key, no data sent anywhere).
 * Green tick  = no danger signs found in the link itself.
 * Red tick    = danger signs found; clicking shows a warning first.
 * Honest limit: this checks the link's shape (http, hidden destination,
 * fake-brand name, IP address, app-file download, ...). It cannot prove a
 * green-tick site is 100% safe, so the warning text says to still be careful
 * with password / OTP / money.
 */

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly",
  "cutt.ly", "rb.gy", "shorturl.at", "tiny.cc", "rebrand.ly", "bl.ink",
  "s.id", "v.gd", "qr.ae", "u.to", "x.co", "yourls.org", "t.ly", "shorte.st",
]);

const RISKY_TLDS = new Set([
  "zip", "mov", "top", "click", "loan", "quest", "rest", "cfd", "sbs",
  "icu", "buzz", "monster", "gq", "tk", "ml", "cf", "ga",
]);

const BRANDS = [
  "paypal", "google", "facebook", "instagram", "whatsapp", "amazon",
  "apple", "microsoft", "netflix", "youtube", "telegram", "paytm",
  "phonepe", "sbi", "hdfc", "icici", "axisbank", "kotak", "flipkart",
];

const EXECUTABLE = /\.(apk|exe|scr|bat|cmd|msi|dmg|jar|vbs|ps1|pif)(\?|#|$)/i;

// Real service domains whose name contains a brand word — not impersonation.
const KNOWN_SERVICE_LABELS = new Set([
  "googleusercontent", "googleapis", "gstatic", "amazonaws", "youtube-nocookie",
  "facebookcdn", "fbcdn", "cdninstagram", "whatsapp", "githubusercontent",
]);

export type LinkSafety = { safe: boolean; reasons: string[]; host: string };

export function checkLinkSafety(rawUrl: string): LinkSafety {
  const reasons: string[] = [];
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    return { safe: false, reasons: ["Link is not in a valid form"], host: rawUrl };
  }
  const host = url.hostname.toLowerCase();
  const labels = host.split(".").filter(Boolean);
  const tld = labels[labels.length - 1] || "";
  const mainLabel = labels.length >= 2 ? labels[labels.length - 2] : host;

  if (url.protocol === "http:") reasons.push("Not https, connection is not secure");
  if (url.username || url.password) reasons.push("Hidden name inside the link, used to disguise the real site");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) reasons.push("Number (IP address) instead of a site name");
  if (labels.some((l) => l.startsWith("xn--"))) reasons.push("Look-alike letters in the name (punycode)");
  if (SHORTENERS.has(host) || SHORTENERS.has(labels.slice(-2).join("."))) reasons.push("Shortened link, real destination is hidden");
  if (RISKY_TLDS.has(tld)) reasons.push(`Suspicious site ending (.${tld})`);
  if (EXECUTABLE.test(url.pathname)) reasons.push("Link downloads an app or program file");
  if (url.port && url.port !== "80" && url.port !== "443") reasons.push("Uses an unusual port");
  if (labels.length >= 5) reasons.push("Very long, confusing site name");
  if ((host.match(/-/g) || []).length >= 4) reasons.push("Many dashes in the name, like a fake site");

  const hostWords = host.replace(/[^a-z0-9]+/g, " ");
  if (!KNOWN_SERVICE_LABELS.has(mainLabel)) {
    // Brand name used as a name-part, but the real site name is not the
    // brand itself (e.g. paypal-secure.com, google-login.xyz,
    // secure.paypal.com.evil-site.com) — classic impersonation shape.
    // Plain substring is not enough: pineapple.com must not flag "apple".
    const tokens = host.split(/[.-]+/).filter(Boolean);
    const lure = "(secure|login|verify|support|official|online|free|claim|update|account|help|care|service|download|converter|mp3|to|\\d+)";
    for (const brand of BRANDS) {
      const brandInHost = tokens.some(
        (tok) => tok === brand || new RegExp(`^${brand}${lure}`).test(tok) || new RegExp(`${lure}${brand}$`).test(tok),
      );
      if (brandInHost && mainLabel !== brand) {
        reasons.push(`Uses the name "${brand}" but the real site is ${host}`);
        break;
      }
    }
  }
  if (/(^|[^a-z])(otp|password|passwd|verify|verification|login-?secure|secure-?login|bank-?login|free-?money|winner|lottery|prize-?claim)([^a-z]|$)/.test(hostWords.replace(/ /g, "-"))) {
    reasons.push("Name mentions OTP, password or prize, like a scam");
  }
  if (rawUrl.length > 220) reasons.push("Very long link, may hide the real site");

  return { safe: reasons.length === 0, reasons, host };
}

const LINK_RE =
  /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d|(?:[a-z0-9-]+\.)+(?:com|in|org|net|io|app|dev|me|co|ai|xyz|top|click|zip|site|online|info|biz|gov|edu)(?:\/[^\s<>"']*)?)/gi;

// ROCK CHAT own links stay inside the app; external links open through the
// Android bridge when present, else a new window, else in place (app WebView
// has no multiple-window support, so window.open returns null there).
const OWN_HOSTS = new Set(["rockchat-app.vercel.app", "rockchat-sigma.vercel.app"]);
function isOwnLink(href: string): boolean {
  try {
    const u = new URL(href);
    return OWN_HOSTS.has(u.hostname) || (typeof window !== "undefined" && u.origin === window.location.origin);
  } catch { return false; }
}
function openExternal(href: string) {
  const bridge = (window as unknown as { RockAndroid?: { openExternal?: (url: string) => void } }).RockAndroid;
  if (bridge?.openExternal) { try { bridge.openExternal(href); return; } catch { /* fall through */ } }
  const opened = window.open(href, "_blank", "noopener,noreferrer");
  if (!opened) window.location.assign(href);
}
// Existing target="_blank" links elsewhere also do nothing inside the app
// WebView; one global fallback makes every such link open. Downloads and
// blob/data URLs are left alone.
if (typeof window !== "undefined" && !(window as unknown as { __rockLinkFallback?: boolean }).__rockLinkFallback) {
  (window as unknown as { __rockLinkFallback?: boolean }).__rockLinkFallback = true;
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    const anchor = (event.target as HTMLElement | null)?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute("download")) return;
    const href = anchor.href || "";
    if (!/^https?:/i.test(href) || isOwnLink(href)) return;
    event.preventDefault();
    openExternal(href);
  });
}

function trimLink(link: string): string {
  let out = link.replace(/[.,!?;:'"»]+$/u, "");
  while (out.endsWith(")") && (out.match(/\)/g) || []).length > (out.match(/\(/g) || []).length) out = out.slice(0, -1);
  while (out.endsWith("]") && (out.match(/\]/g) || []).length > (out.match(/\[/g) || []).length) out = out.slice(0, -1);
  return out;
}

type Warning = { url: string; host: string; reasons: string[] };

/** Renders plain text with clickable links, green/red tick, and a warning
 *  pop-up before opening a link with danger signs. */
export default function SafeLinkText({ text }: { text?: string | null }) {
  const [warning, setWarning] = useState<Warning | null>(null);
  if (!text) return null;

  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_RE.exec(text)) !== null) {
    const before = match.index > 0 ? text[match.index - 1] : "";
    if (/[\w@.-]/.test(before)) continue; // part of an email / longer word
    const raw = trimLink(match[0]);
    if (!raw || raw.length < 4) continue;
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
    const isPhone = !isEmail && /^\+\d[\d\s-]*\d$/.test(raw);
    const href = isEmail ? `mailto:${raw}` : isPhone ? `tel:${raw.replace(/[\s-]/g, "")}` : /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const safety = isEmail || isPhone ? { safe: true, reasons: [] as string[], host: raw } : checkLinkSafety(raw);
    if (match.index > last) parts.push(text.slice(last, match.index));
    const onClick = (e: MouseEvent) => {
      e.stopPropagation();
      if (!safety.safe) {
        e.preventDefault();
        setWarning({ url: href, host: safety.host, reasons: safety.reasons });
        return;
      }
      if (/^https?:/i.test(href) && !isOwnLink(href)) {
        e.preventDefault();
        openExternal(href);
      }
    };
    parts.push(
      <span key={key++}>
        <a
          href={href}
          className="msg-link"
          {...(/^https?:/i.test(href) && !isOwnLink(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          onClick={onClick}
          title={safety.safe
            ? "Link check: no danger signs found. Still never give your password or OTP."
            : `Link check: danger signs found - ${safety.reasons.join("; ")}`}
          style={{
            color: safety.safe ? "#2f9e6e" : "#e5484d",
            fontWeight: 700,
            textDecoration: "underline",
            textUnderlineOffset: 2,
            overflowWrap: "anywhere",
            wordBreak: "break-all",
          }}
        >
          {raw}
        </a>
        {!isEmail && !isPhone && <>{" "}<span
          aria-label={safety.safe ? "Link check passed, green tick" : "Link check failed, red tick"}
          title={safety.safe ? "Green tick, no danger signs" : "Red tick, danger signs found"}
          style={{
            display: "inline-grid",
            placeItems: "center",
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: safety.safe ? "#00a86b" : "#e5484d",
            color: "#fff",
            fontSize: 11,
            fontWeight: 900,
            lineHeight: 1,
            verticalAlign: "text-bottom",
          }}
        >
          {safety.safe ? "✓" : "✕"}
        </span></>}
      </span>,
    );
    last = match.index + raw.length;
    LINK_RE.lastIndex = last;
  }
  if (last < text.length) parts.push(text.slice(last));
  if (parts.length === 0) return <>{text}</>;

  return (
    <>
      {parts}
      {warning && typeof document !== "undefined" && createPortal(
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Link warning"
          onClick={(e) => { e.stopPropagation(); setWarning(null); }}
          style={{
            position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,.62)",
            display: "grid", placeItems: "center", padding: 18,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%", maxWidth: 420, borderRadius: 22, padding: "20px 18px",
              background: "var(--card, #171c26)", color: "var(--text, #f2f5fa)",
              border: "2px solid #e5484d", boxShadow: "0 18px 50px rgba(0,0,0,.5)",
              textAlign: "left", maxHeight: "86vh", overflowY: "auto",
            }}
          >
            <div style={{ fontSize: 40, textAlign: "center", lineHeight: 1 }}>⚠️</div>
            <h3 style={{ margin: "10px 0 6px", textAlign: "center", fontSize: 19 }}>
              This link may be unsafe
            </h3>
            <p style={{ margin: "8px 0", fontSize: 14, lineHeight: 1.55, textAlign: "center" }}>
              <span style={{ display: "inline-grid", placeItems: "center", width: 18, height: 18, borderRadius: "50%", background: "#e5484d", color: "#fff", fontSize: 12, fontWeight: 900, verticalAlign: "text-bottom" }}>✕</span>{" "}
              Red tick - danger signs found when checked.
            </p>
            <div style={{ background: "rgba(229,72,77,.12)", border: "1px solid rgba(229,72,77,.45)", borderRadius: 14, padding: "10px 12px", fontSize: 13.5, lineHeight: 1.6 }}>
              <strong>Site: {warning.host}</strong>
              <div style={{ overflowWrap: "anywhere", opacity: 0.85, fontSize: 12.5 }}>{warning.url}</div>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                {warning.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
            <p style={{ margin: "12px 0 0", fontSize: 14, lineHeight: 1.6, fontWeight: 700 }}>
              Never give your password, OTP, bank details or money on this site.
            </p>
            <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setWarning(null)}
                style={{
                  minHeight: 50, borderRadius: 14, border: 0, cursor: "pointer",
                  background: "#00a86b", color: "#fff", fontSize: 16, fontWeight: 800,
                }}
              >
                Cancel - do not open
              </button>
              <button
                type="button"
                onClick={() => { const u = warning.url; setWarning(null); openExternal(u); }}
                style={{
                  minHeight: 46, borderRadius: 14, cursor: "pointer",
                  background: "transparent", color: "#e5484d",
                  border: "1.5px solid #e5484d", fontSize: 14.5, fontWeight: 700,
                }}
              >
                Open anyway
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
