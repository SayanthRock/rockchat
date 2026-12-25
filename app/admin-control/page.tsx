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
    const iv = setInterval(() => { if (Date.now() - lastActive.current > 10 * 60 * 1000) { setUnlocked(false); setMsg("⏰ Session timeout — PIN വീണ്ടും ഇടൂ."); } }, 15000);
    window.addEventListener("pointerdown", bump); window.addEventListener("keydown", bump);
    return () => { clearInterval(iv); window.removeEventListener("pointerdown", bump); window.removeEventListener("keydown", bump); };
  }, [unlocked]);
  useEffect(() => {
    if (!db || !unlocked || !isAdmin) return;
    const u1 = onSnapshot(doc(db, "appConfig", "public"), s => setConfig((s.data() || {}) as AppConfig), () => setMsg("⚠️ appConfig വായിക്കാൻ പറ്റിയില്ല — പുതിയ firestore.rules Firebase Console-ൽ publish ചെയ്യൂ."));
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
      if (pin.length < 4) { setMsg("കുറഞ്ഞത് 4 അക്ക PIN ഉണ്ടാക്കൂ."); return; }
      localStorage.setItem("rockchat-admin-pin", btoa(pin)); setPin(""); setUnlocked(true); setMsg("✅ Admin PIN ഈ phone/browser-ൽ set ചെയ്തു."); return;
    }
    if (btoa(pin) === saved) { setPin(""); setUnlocked(true); setMsg(""); } else setMsg("❌ PIN തെറ്റാണ്.");
  }
  async function log(action: string, detail: string) {
    if (!db || !user) return;
    try { await addDoc(collection(db, "adminActions"), { action, detail: detail.slice(0, 300), by: user.uid, byName: user.displayName || "Owner", createdAt: serverTimestamp() }); } catch { /* rules not published yet */ }
  }
  async function saveConfig(patch: Partial<AppConfig>, label: string) {
    if (!db) return;
    try { await setDoc(doc(db, "appConfig", "public"), { ...patch, updatedAt: serverTimestamp() }, { merge: true }); await log("config", label); setMsg(`✅ ${label}`); }
    catch (e) { setMsg(`❌ പറ്റിയില്ല: ${e instanceof Error ? e.message : "error"} — പുതിയ firestore.rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ.`); }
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
        <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: "8px 0 0" }}>ROCK CHAT പൂർണ്ണ നിയന്ത്രണം — owner-ക്ക് മാത്രം. Google login + Admin അനുമതി + PIN + 10 മിനിറ്റ് timeout. Private DM (E2EE), private profile, ROCK AI history admin-നും വായിക്കാൻ പറ്റില്ല.</p>
      </header>
      {msg && <p role="status" style={{ lineHeight: 1.6 }}>{msg}</p>}
      {children}
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.7 }}>Safety layers വേറെയും ഉണ്ട്: Firebase Console (database/rules), Vercel (website deploy/env), GitHub (code) — ഓരോന്നും owner login കൊണ്ട് മാത്രം. ഈ page free ആണ്, secret key ഒന്നും ഇവിടെ ഇല്ല.</p>
      <Link href="/" style={{ fontWeight: 800 }}>← ROCK CHAT-ലേക്ക് തിരികെ</Link>
    </div></main>;

  const generic = (children: React.ReactNode) => <main style={{ minHeight: "100dvh", padding: 24, display: "grid", placeItems: "center" }}>
    <div style={{ width: "min(420px,100%)", display: "grid", gap: 14, textAlign: "center" }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>ROCK CHAT</h1>
      {msg && <p role="status" style={{ lineHeight: 1.6 }}>{msg}</p>}
      {children}
      <Link href="/" style={{ fontWeight: 800 }}>← ROCK CHAT</Link>
    </div></main>;
  if (!ready) return generic(<p>⏳ തുറക്കുന്നു… / Loading…</p>);
  if (!user) return generic(<>
    <p style={{ color: "var(--muted)", lineHeight: 1.65 }}>തുടരാൻ login ചെയ്യൂ. / Sign in to continue.</p>
    <button className="profile-btn profile-btn-primary" style={{ minHeight: 56, fontWeight: 900 }} onClick={() => auth && signInWithPopup(auth, googleProvider).catch(e => setMsg(e instanceof Error ? e.message : "Login failed"))}>🔐 Google login</button>
  </>);
  if (isAdmin === null) return generic(<p>⏳ തുറക്കുന്നു… / Loading…</p>);
  if (!isAdmin) return generic(<>
    <p style={{ color: "var(--muted)", lineHeight: 1.65 }}>ഈ page ലഭ്യമല്ല. / This page is not available.</p>
    <button className="profile-btn" onClick={() => auth && signOut(auth)}>Logout</button>
  </>);
  if (!unlocked) return shell(<>
    <h2>🔒 PIN ഇടൂ</h2>
    <p style={{ color: "var(--muted)", lineHeight: 1.65 }}>{hasPin ? "Admin PIN (അല്ലെങ്കിൽ App Lock PIN) ഇടൂ." : "ആദ്യ തവണ: ഈ phone/browser-ന് ഒരു Admin PIN ഉണ്ടാക്കൂ (കുറഞ്ഞത് 4 അക്കം)."}</p>
    <input type="password" inputMode="numeric" autoComplete="off" aria-label="Admin PIN" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => { if (e.key === "Enter") tryUnlock(); }} placeholder="PIN" style={{ minHeight: 58, fontSize: 22, textAlign: "center", borderRadius: 20 }} />
    <button className="profile-btn profile-btn-primary" style={{ minHeight: 56, fontWeight: 900 }} onClick={tryUnlock}>തുറക്കൂ · Unlock</button>
  </>);

  const toggle = (key: "maintenance" | "aiEnabled" | "feedEnabled" | "storiesEnabled" | "turnEnabled", label: string, invert = false) => {
    const on = invert ? config[key] === true : config[key] !== false;
    const stateText = key === "maintenance" ? (on ? "🔴 ON — BLOCKED (users cannot open the app)" : "🟢 OFF — OPEN (everyone can use the app)") : (on ? "✅ ON" : "⛔ OFF");
    return <button key={key} type="button" className="profile-btn" aria-pressed={on} style={{ minHeight: 54, fontWeight: 800 }} onClick={() => saveConfig({ [key]: invert ? !on : !on } as Partial<AppConfig>, `${label}: ${!on ? "ON" : "OFF"}`)}>{label}: {stateText}</button>;
  };
  return shell(<>
    <section style={{ display: "grid", gap: 10, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>📊 ഇപ്പോഴത്തെ അവസ്ഥ · Live counts</h2>
      <p style={{ margin: 0, lineHeight: 1.8 }}>👥 Users {counts.users ?? "…"} · 💬 Rooms {counts.rooms ?? "…"} · ⭕ Stories {counts.statuses ?? "…"} · 📰 Posts {counts.posts ?? "…"} · 🚨 Reports {counts.reports ?? "…"} · 💬 Feedback {counts.feedback ?? "…"} · 🚫 Banned {counts.bannedUsers ?? "…"}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link className="profile-btn profile-btn-primary" href="/?panel=admin" style={{ display: "inline-flex", alignItems: "center", minHeight: 54, fontWeight: 900, textDecoration: "none" }}>👥 Users / Ban / Delete / Reports — Full Admin തുറക്കൂ</Link>
        <button type="button" className="profile-btn" onClick={exportMeta}>⬇️ Metadata export (JSON)</button>
        <button type="button" className="profile-btn" onClick={checkAi}>🤖 ROCK AI status check</button>
      </div>
      {aiStatus && <p style={{ margin: 0, wordBreak: "break-word", fontSize: 13 }}>{aiStatus}</p>}
    </section>
    <section style={{ display: "grid", gap: 10, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>📢 Announcement · Maintenance · Features</h2>
      <label>എല്ലാവർക്കും കാണുന്ന അറിയിപ്പ് · Broadcast announcement
        <input value={config.announcement || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, announcement: e.target.value }))} placeholder="ഉദാ: പുതിയ update വന്നു!" style={{ width: "100%", minHeight: 54, borderRadius: 18, marginTop: 6 }} /></label>
      <button type="button" className="profile-btn profile-btn-primary" onClick={() => saveConfig({ announcement: (config.announcement || "").trim() }, "Announcement saved")}>📢 Announcement save ചെയ്യൂ</button>
      <label>Update notice (APK/website)
        <input value={config.updateNotice || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, updateNotice: e.target.value }))} placeholder="ഉദാ: APK v23 install ചെയ്യൂ" style={{ width: "100%", minHeight: 54, borderRadius: 18, marginTop: 6 }} /></label>
      <button type="button" className="profile-btn" onClick={() => saveConfig({ updateNotice: (config.updateNotice || "").trim() }, "Update notice saved")}>Update notice save ചെയ്യൂ</button>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {toggle("maintenance", "🛠️ Maintenance mode", true)}
        {toggle("aiEnabled", "🤖 ROCK AI")}
        {toggle("feedEnabled", "📰 Feed")}
        {toggle("storiesEnabled", "⭕ Stories")}
        {toggle("turnEnabled", "📞 Call relay (TURN)")}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>
        📞 ഈ മാസത്തെ free relay usage: ExpressTURN {((turnUsage.expressBytes || 0) / 1073741824).toFixed(2)} / 800 GB cap ·
        Metered {((turnUsage.meteredBytes || 0) / 1073741824).toFixed(2)} / 15 GB cap.
        Cap കഴിഞ്ഞാൽ relay സ്വയം നിൽക്കും, direct call മാത്രം — bill വരില്ല (card ഇടരുത്). Setup: docs/TURN.md.
      </p>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>Maintenance ON = 🔴 BLOCKED: admin അല്ലാത്തവർക്ക് app തുറക്കില്ല (അറിയിപ്പ് കാണും). Maintenance OFF = 🟢 OPEN: എല്ലാവർക്കും app ഉപയോഗിക്കാം. Feature OFF ആയാൽ ആ screen എല്ലാവർക്കും നിൽക്കും.</p>
    </section>
    <section style={{ display: "grid", gap: 8, borderRadius: 28, padding: 18, border: "1px solid var(--glass-line,var(--line))", background: "var(--glass-strong,var(--panel))" }}>
      <h2 style={{ margin: 0 }}>🧾 Audit log · ആര് എന്ത് ചെയ്തു</h2>
      {audit.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>ഇതുവരെ admin action log ഇല്ല.</p>}
      {audit.map(a => <p key={a.id} style={{ margin: 0, lineHeight: 1.6 }}><strong>{a.action}</strong> · {a.detail} · {a.byName}{a.createdAt ? ` · ${new Date(a.createdAt.toMillis()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>)}
      <button type="button" className="profile-btn" onClick={() => { setUnlocked(false); if (auth) signOut(auth); }}>🔒 Lock + Logout</button>
    </section>
  </>);
}
