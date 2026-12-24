"use client";
import Link from "next/link";
// Owner-only Admin Control Center (separate route, same site/app).
// Safety layers: Google login -> admins/{uid} or admin claim (Firestore
// rules enforce) -> device PIN gate -> 10-minute session timeout.
// No secrets here. Private E2EE DM text, private profiles and ROCK AI
// history cannot be read by admin — rules keep them owner-only.
import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, type Timestamp } from "firebase/firestore";
import { auth, db, googleProvider } from "../../lib/firebase";

type AppConfig = { announcement?: string; maintenance?: boolean; aiEnabled?: boolean; feedEnabled?: boolean; storiesEnabled?: boolean; turnEnabled?: boolean; updateNotice?: string; appVersion?: string };
type TurnUsage = { expressBytes?: number; meteredBytes?: number; totalBytes?: number };
type Audit = { id: string; action?: string; detail?: string; byName?: string; createdAt?: Timestamp | null };

export default function AdminControl() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");
  const [config, setConfig] = useState<AppConfig>({});
  const [audit, setAudit] = useState<Audit[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [aiStatus, setAiStatus] = useState("");
  const [turnUsage, setTurnUsage] = useState<TurnUsage>({});
  const lastActive = useRef(Date.now());

  useEffect(() => { if (!auth) { setReady(true); return; } return onAuthStateChanged(auth, u => { setUser(u); setReady(true); setUnlocked(false); }); }, []);
  useEffect(() => {
    if (!db || !user) { setIsAdmin(null); return; }
    let claim = false, docAdmin = false;
    const sync = () => setIsAdmin(claim || docAdmin);
    user.getIdTokenResult().then(r => { claim = r.claims.admin === true; sync(); }).catch(() => sync());
    return onSnapshot(doc(db, "admins", user.uid), s => { docAdmin = s.exists(); sync(); }, () => sync());
  }, [user]);
  // 10-minute inactivity timeout -> PIN again
  useEffect(() => {
    if (!unlocked) return;
    lastActive.current = Date.now();
    const bump = () => { lastActive.current = Date.now(); };
    const iv = setInterval(() => { if (Date.now() - lastActive.current > 10 * 60 * 1000) { setUnlocked(false); setMsg("⏰ Session timeout — enter the PIN again."); } }, 15000);
    window.addEventListener("pointerdown", bump); window.addEventListener("keydown", bump);
    return () => { clearInterval(iv); window.removeEventListener("pointerdown", bump); window.removeEventListener("keydown", bump); };
  }, [unlocked]);
  useEffect(() => {
    if (!db || !unlocked || !isAdmin) return;
    const u1 = onSnapshot(doc(db, "appConfig", "public"), s => setConfig((s.data() || {}) as AppConfig), () => setMsg("⚠️ Could not read appConfig — publish the new firestore.rules in Firebase Console."));
    const u2 = onSnapshot(query(collection(db, "adminActions"), orderBy("createdAt", "desc"), limit(30)), s => setAudit(s.docs.map(d => ({ id: d.id, ...d.data() } as Audit))), () => {});
    const subs = ["users", "rooms", "statuses", "posts", "reports", "feedback", "bannedUsers"].map(name =>
      onSnapshot(query(collection(db!, name), limit(200)), s => setCounts(c => ({ ...c, [name]: s.size })), () => {}));
    const now = new Date();
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const u3 = onSnapshot(doc(db, "turnUsage", month), s => setTurnUsage((s.data() || {}) as TurnUsage), () => {});
    return () => { u1(); u2(); u3(); subs.forEach(u => u()); };
  }, [unlocked, isAdmin]);

  const hasPin = typeof window !== "undefined" && !!(localStorage.getItem("rockchat-admin-pin") || localStorage.getItem("rockchat-lock-pin"));
  function tryUnlock() {
    const saved = localStorage.getItem("rockchat-admin-pin") || localStorage.getItem("rockchat-lock-pin");
    if (!saved) {
      if (pin.length < 4) { setMsg("Create a PIN of at least 4 digits."); return; }
      localStorage.setItem("rockchat-admin-pin", btoa(pin)); setPin(""); setUnlocked(true); setMsg("✅ Admin PIN set on this phone/browser."); return;
    }
    if (btoa(pin) === saved) { setPin(""); setUnlocked(true); setMsg(""); } else setMsg("❌ Wrong PIN.");
  }
  async function log(action: string, detail: string) {
    if (!db || !user) return;
    try { await addDoc(collection(db, "adminActions"), { action, detail: detail.slice(0, 300), by: user.uid, byName: user.displayName || "Owner", createdAt: serverTimestamp() }); } catch { /* rules not published yet */ }
  }
  async function saveConfig(patch: Partial<AppConfig>, label: string) {
    if (!db) return;
    try { await setDoc(doc(db, "appConfig", "public"), { ...patch, updatedAt: serverTimestamp() }, { merge: true }); await log("config", label); setMsg(`✅ ${label}`); }
    catch (e) { setMsg(`❌ Failed: ${e instanceof Error ? e.message : "error"} — check the new firestore.rules are published.`); }
  }
  async function checkAi() {
    if (!user) return;
    try { const token = await user.getIdToken(); const r = await fetch("/api/ai/status", { headers: { Authorization: `Bearer ${token}` } }); const j = await r.json(); setAiStatus(r.ok ? JSON.stringify(j) : `Error: ${j.error || r.status}`); }
    catch { setAiStatus("AI status check failed (network)."); }
  }
  function exportMeta() {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), counts, config }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "rockchat-admin-metadata.json"; a.click(); URL.revokeObjectURL(a.href);
    void log("export", "metadata JSON");
  }

  const shell = (children: React.ReactNode) => <main style={{ minHeight: "100dvh", padding: "24px 16px calc(24px + env(safe-area-inset-bottom))", display: "grid", placeItems: "start center" }}>
    <div style={{ width: "min(720px,100%)", display: "grid", gap: 14 }}>
      <header style={{ borderRadius: 32, padding: "20px 22px", border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
        <h1 style={{ margin: 0, fontSize: 26 }}>🛡️ Owner Admin Control</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: "8px 0 0" }}>Full ROCK CHAT control — owner only. Google login + Admin permission + PIN + 10-minute timeout. Private DMs (E2EE), private profiles and ROCK AI history cannot be read even by Admin.</p>
      </header>
      {msg && <p role="status" style={{ lineHeight: 1.6 }}>{msg}</p>}
      {children}
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.7 }}>More safety layers: Firebase Console (database/rules), Vercel (website deploy/env) and GitHub (code) — each needs the owner login. This page is free and holds no secret keys.</p>
      <Link href="/" style={{ fontWeight: 800 }}>← Back to ROCK CHAT</Link>
    </div></main>;

  if (!ready) return shell(<p>⏳ Opening…</p>);
  if (!user) return shell(<>
    <p>First sign in with the owner Google account.</p>
    <button className="profile-btn profile-btn-primary" style={{ minHeight: 56, fontWeight: 900 }} onClick={() => auth && signInWithPopup(auth, googleProvider).catch(e => setMsg(e instanceof Error ? e.message : "Login failed"))}>🔐 Google login (owner)</button>
  </>);
  if (isAdmin === null) return shell(<p>⏳ Checking admin permission…</p>);
  if (!isAdmin) return shell(<>
    <h2>Access denied</h2>
    <p style={{ lineHeight: 1.7 }}>This Google account is not the owner/admin. Access is granted only when the owner creates <code>admins/{"{uid}"}</code> in Firebase Console. Your UID: <code style={{ wordBreak: "break-all" }}>{user.uid}</code></p>
    <button className="profile-btn" onClick={() => auth && signOut(auth)}>Logout</button>
  </>);
  if (!unlocked) return shell(<>
    <h2>🔒 Enter PIN</h2>
    <p style={{ color: "var(--muted)", lineHeight: 1.65 }}>{hasPin ? "Enter the Admin PIN (or App Lock PIN)." : "First time: create an Admin PIN for this phone/browser (at least 4 digits)."}</p>
    <input type="password" inputMode="numeric" autoComplete="off" aria-label="Admin PIN" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => { if (e.key === "Enter") tryUnlock(); }} placeholder="PIN" style={{ minHeight: 58, fontSize: 22, textAlign: "center", borderRadius: 20 }} />
    <button className="profile-btn profile-btn-primary" style={{ minHeight: 56, fontWeight: 900 }} onClick={tryUnlock}>Unlock</button>
  </>);

  const toggle = (key: "maintenance" | "aiEnabled" | "feedEnabled" | "storiesEnabled" | "turnEnabled", label: string, invert = false) => {
    const on = invert ? config[key] === true : config[key] !== false;
    const stateText = key === "maintenance" ? (on ? "🔴 ON — BLOCKED (users cannot open the app)" : "🟢 OFF — OPEN (everyone can use the app)") : (on ? "✅ ON" : "⛔ OFF");
    return <button key={key} type="button" className="profile-btn" aria-pressed={on} style={{ minHeight: 54, fontWeight: 800 }} onClick={() => saveConfig({ [key]: invert ? !on : !on } as Partial<AppConfig>, `${label}: ${!on ? "ON" : "OFF"}`)}>{label}: {stateText}</button>;
  };
  return shell(<>
    <section style={{ display: "grid", gap: 10, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>📊 Live counts</h2>
      <p style={{ margin: 0, lineHeight: 1.8 }}>👥 Users {counts.users ?? "…"} · 💬 Rooms {counts.rooms ?? "…"} · ⭕ Stories {counts.statuses ?? "…"} · 📰 Posts {counts.posts ?? "…"} · 🚨 Reports {counts.reports ?? "…"} · 💬 Feedback {counts.feedback ?? "…"} · 🚫 Banned {counts.bannedUsers ?? "…"}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link className="profile-btn profile-btn-primary" href="/?panel=admin" style={{ display: "inline-flex", alignItems: "center", minHeight: 54, fontWeight: 900, textDecoration: "none" }}>👥 Users · Ban · Delete</Link>
        <button type="button" className="profile-btn" onClick={exportMeta}>⬇️ Metadata export (JSON)</button>
        <button type="button" className="profile-btn" onClick={checkAi}>🤖 ROCK AI status check</button>
      </div>
      {aiStatus && <p style={{ margin: 0, wordBreak: "break-word", fontSize: 13 }}>{aiStatus}</p>}
    </section>
    <section style={{ display: "grid", gap: 10, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>📢 Announcement · Maintenance · Features</h2>
      <label>Broadcast announcement
        <input value={config.announcement || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, announcement: e.target.value }))} placeholder="Example: New update is here!" style={{ width: "100%", minHeight: 54, borderRadius: 18, marginTop: 6 }} /></label>
      <button type="button" className="profile-btn profile-btn-primary" onClick={() => saveConfig({ announcement: (config.announcement || "").trim() }, "Announcement saved")}>📢 Save announcement</button>
      <label>Update notice (APK/website)
        <input value={config.updateNotice || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, updateNotice: e.target.value }))} placeholder="Example: Install APK v23" style={{ width: "100%", minHeight: 54, borderRadius: 18, marginTop: 6 }} /></label>
      <button type="button" className="profile-btn" onClick={() => saveConfig({ updateNotice: (config.updateNotice || "").trim() }, "Update notice saved")}>Save update notice</button>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {toggle("maintenance", "🛠️ Maintenance mode", true)}
        {toggle("aiEnabled", "🤖 ROCK AI")}
        {toggle("feedEnabled", "📰 Feed")}
        {toggle("storiesEnabled", "⭕ Stories")}
        {toggle("turnEnabled", "📞 Call relay (TURN)")}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>
        📞 Free relay usage this month: ExpressTURN {((turnUsage.expressBytes || 0) / 1073741824).toFixed(2)} / 800 GB cap ·
        Metered {((turnUsage.meteredBytes || 0) / 1073741824).toFixed(2)} / 15 GB cap.
        When the cap is reached the relay stops by itself and only direct calls are tried - no bill (never add a card). Setup: docs/TURN.md.
      </p>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>Maintenance ON = BLOCKED: non-admins cannot open the app (they see a notice). Maintenance OFF = OPEN: everyone can use the app. With a feature OFF, that screen stops for everyone.</p>
    </section>
    <section style={{ display: "grid", gap: 8, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>Audit log</h2>
      {audit.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>No admin action log yet.</p>}
      {audit.map(a => <p key={a.id} style={{ margin: 0, lineHeight: 1.6 }}><strong>{a.action}</strong> · {a.detail} · {a.byName}{a.createdAt ? ` · ${new Date(a.createdAt.toMillis()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>)}
      <button type="button" className="profile-btn" onClick={() => { setUnlocked(false); if (auth) signOut(auth); }}>🔒 Lock + Logout</button>
    </section>
  </>);
}
