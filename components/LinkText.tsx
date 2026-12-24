"use client";
import React from "react";

// Links in chat/feed/story/bio/AI text must really open, also inside the
// Android app (WebView). Plain text was shown before, so a shared link did
// nothing when tapped. External links try a new tab/window first; inside the
// app WebView window.open returns null (no multiple-window support), so we
// fall back to opening in place — the app Back button returns to the chat.
// ROCK CHAT's own links stay inside the app.
const LINK_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d)/g;
const OWN_HOSTS = new Set(["rockchat-app.vercel.app", "rockchat-sigma.vercel.app"]);

function trimTail(raw: string): [string, string] {
  let core = raw;
  let tail = "";
  while (core && /[.,!?;:'"]$/.test(core)) { tail = core.slice(-1) + tail; core = core.slice(0, -1); }
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
    while (core.endsWith(close) && core.split(close).length > core.split(open).length) {
      tail = close + tail; core = core.slice(0, -1);
    }
  }
  return [core, tail];
}

function hrefFor(core: string): string {
  if (/^https?:\/\//i.test(core)) return core;
  if (/^www\./i.test(core)) return `https://${core}`;
  if (core.includes("@")) return `mailto:${core}`;
  return `tel:${core.replace(/[\s-]/g, "")}`;
}

function isOwnLink(href: string): boolean {
  try {
    const u = new URL(href);
    return OWN_HOSTS.has(u.hostname) || (typeof window !== "undefined" && u.origin === window.location.origin);
  } catch { return false; }
}

function openLink(event: React.MouseEvent<HTMLAnchorElement>, href: string) {
  event.stopPropagation();
  if (!/^https?:/i.test(href) || isOwnLink(href)) return; // mailto/tel/own: normal navigation
  const bridge = (window as unknown as { RockAndroid?: { openExternal?: (url: string) => void } }).RockAndroid;
  if (bridge?.openExternal) { event.preventDefault(); try { bridge.openExternal(href); return; } catch { /* fall through */ } }
  event.preventDefault();
  const opened = window.open(href, "_blank", "noopener,noreferrer");
  if (!opened) window.location.assign(href); // app WebView: open in place so the link works
}


// Existing target="_blank" links (GitHub follow, open source, admin file
// links) also do nothing inside the app WebView. One global fallback makes
// every such link open: native bridge if present, else new window, else
// in place. Downloads and blob/data URLs are left alone.
if (typeof window !== "undefined" && !(window as unknown as { __rockLinkFallback?: boolean }).__rockLinkFallback) {
  (window as unknown as { __rockLinkFallback?: boolean }).__rockLinkFallback = true;
  document.addEventListener("click", event => {
    const anchor = (event.target as HTMLElement | null)?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute("download")) return;
    const href = anchor.href || "";
    if (!/^https?:/i.test(href)) return;
    const bridge = (window as unknown as { RockAndroid?: { openExternal?: (url: string) => void } }).RockAndroid;
    if (bridge?.openExternal) { event.preventDefault(); try { bridge.openExternal(href); return; } catch { /* fall through */ } }
    event.preventDefault();
    const opened = window.open(href, "_blank", "noopener,noreferrer");
    if (!opened) window.location.assign(href);
  });
}

export default function LinkText({ text }: { text?: string | null }) {
  const value = text || "";
  if (!value) return null;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of value.matchAll(LINK_RE)) {
    const start = match.index ?? 0;
    const [core, tail] = trimTail(match[0]);
    if (!core) continue;
    if (start > last) parts.push(value.slice(last, start));
    const href = hrefFor(core);
    const own = isOwnLink(href);
    parts.push(
      <a key={key++} href={href} className="msg-link" {...(own || !/^https?:/i.test(href) ? {} : { target: "_blank", rel: "noopener noreferrer" })} onClick={e => openLink(e, href)}>{core}</a>
    );
    if (tail) parts.push(tail);
    last = start + match[0].length;
  }
  if (!parts.length) return <>{value}</>;
  if (last < value.length) parts.push(value.slice(last));
  return <>{parts}</>;
}
