"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Check, Copy, MessageCircle, Share2 } from "lucide-react";

/** Share target: മറ്റൊരു app-ൽ നിന്ന് share ചെയ്ത text/link ഇവിടെ വരും.
 * Copy ചെയ്യാം, അല്ലെങ്കിൽ ROCK AI-യോട് ചോദിക്കാൻ തുറക്കാം. */
export default function SharePage() {
  const [shared, setShared] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const title = (q.get("title") || "").trim();
    const text = (q.get("text") || "").trim();
    const url = (q.get("url") || "").trim();
    // Many apps put the link inside text and again in url; keep it once.
    const parts = [title && title !== text ? title : "", text, url && !text.includes(url) ? url : ""].filter(Boolean);
    const value = parts.join("\n").trim();
    setShared(value);
    try { if (value) localStorage.setItem("rockchat-shared", JSON.stringify({ value, at: Date.now() })); } catch {}
  }, []);

  async function copyShared() {
    if (!shared.trim()) return;
    try {
      await navigator.clipboard.writeText(shared);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {}
  }

  return (
    <main className="share-shell">
      <div className="share-card">
        <div className="share-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/192" width={56} height={56} alt="ROCK CHAT" className="share-logo" />
          <div>
            <h1>
              <Share2 size={20} aria-hidden="true" />
              <span>ROCK CHAT-ലേക്ക് share ചെയ്തത്</span>
            </h1>
            <p className="share-sub">Shared to ROCK CHAT</p>
          </div>
        </div>
        <textarea
          value={shared}
          onChange={(e) => { setShared(e.target.value); try { if (e.target.value.trim()) localStorage.setItem("rockchat-shared", JSON.stringify({ value: e.target.value, at: Date.now() })); else localStorage.removeItem("rockchat-shared"); } catch {} }}
          rows={6}
          aria-label="Shared text"
          placeholder="Nothing shared yet…"
        />
        <div className="share-actions">
          <button type="button" className="profile-btn profile-btn-primary" onClick={() => void copyShared()}>
            {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
            <span>{copied ? "Copy ആയി" : "Copy ചെയ്യൂ"}</span>
          </button>
          <Link href="/?panel=ai" className="profile-btn share-link">
            <Bot size={17} aria-hidden="true" />
            <span>ROCK AI തുറക്കൂ</span>
          </Link>
          <Link href="/?panel=chats" className="profile-btn share-link">
            <MessageCircle size={17} aria-hidden="true" />
            <span>Chats തുറക്കൂ</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
