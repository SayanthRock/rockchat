"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

/** Share target: മറ്റൊരു app-ൽ നിന്ന് share ചെയ്ത text/link ഇവിടെ വരും.
 * Copy ചെയ്യാം, അല്ലെങ്കിൽ ROCK AI-യോട് ചോദിക്കാൻ തുറക്കാം. */
export default function SharePage() {
  const [shared, setShared] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const parts = [q.get("title"), q.get("text"), q.get("url")].filter(Boolean);
    const value = parts.join("\n").trim();
    setShared(value);
    try { if (value) localStorage.setItem("rockchat-shared", value); } catch {}
  }, []);
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 20, background: "#0b0e14", color: "#fff", fontFamily: "system-ui,sans-serif" }}>
      <div style={{ width: "min(520px,100%)", background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 28, padding: 24 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/192" width={64} height={64} alt="ROCK CHAT" style={{ borderRadius: 16 }} />
        <h1 style={{ margin: "14px 0 6px", fontSize: 24 }}>ROCK CHAT-ലേക്ക് share ചെയ്തത്</h1>
        <p style={{ opacity: .8, marginTop: 0 }}>Shared to ROCK CHAT</p>
        <textarea value={shared} onChange={(e) => setShared(e.target.value)} rows={6}
          style={{ width: "100%", boxSizing: "border-box", borderRadius: 16, border: "1px solid rgba(255,255,255,.2)", background: "rgba(0,0,0,.35)", color: "#fff", padding: 14, fontSize: 16 }} />
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
          <button type="button" style={{ minHeight: 52, padding: "0 20px", border: 0, borderRadius: 16, background: "linear-gradient(135deg,#00c853,#2979ff)", color: "#fff", fontWeight: 800 }}
            onClick={async () => { try { await navigator.clipboard.writeText(shared); setCopied(true); } catch {} }}>
            {copied ? "Copy ആയി ✅" : "Copy ചെയ്യൂ"}
          </button>
          <Link href="/?panel=ai" style={{ minHeight: 52, padding: "0 20px", borderRadius: 16, background: "rgba(255,255,255,.12)", color: "#fff", fontWeight: 800, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>ROCK AI തുറക്കൂ</Link>
          <Link href="/?panel=chats" style={{ minHeight: 52, padding: "0 20px", borderRadius: 16, background: "rgba(255,255,255,.12)", color: "#fff", fontWeight: 800, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Chats തുറക്കൂ</Link>
        </div>
      </div>
    </main>
  );
}
