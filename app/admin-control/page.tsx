"use client";
import Link from "next/link";
// Owner-only Admin Control Center (separate route, same site/app).
// Safety layers: Google login -> admins/{uid} or admin claim (Firestore
// rules enforce) -> device PIN gate -> 10-minute session timeout.
// No secrets here. Private E2EE DM text, private profiles and ROCK AI
// history cannot be read by admin — rules keep them owner-only.
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Bot,
  Clock,
  Download,
  History,
  Lock,
  LogIn,
  LogOut,
  Megaphone,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { addDoc, collection, doc, getCountFromServer, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, type Timestamp } from "firebase/firestore";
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
  const [countsAt, setCountsAt] = useState("");
  const [countsError, setCountsError] = useState("");
  const [aiStatus, setAiStatus] = useState("");
  const [turnUsage, setTurnUsage] = useState<TurnUsage>({});
  const [ga, setGa] = useState<{ activeUsers30m?: number; views30m?: number; events30m?: number; updatedAt?: string } | null>(null);
  const [gaError, setGaError] = useState("");
  const lastActive = useRef(Date.now());
  const gaBusy = useRef(false);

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
    const iv = setInterval(() => { if (Date.now() - lastActive.current > 10 * 60 * 1000) { setUnlocked(false); setMsg("Session timeout — PIN വീണ്ടും ഇടൂ."); } }, 15000);
    window.addEventListener("pointerdown", bump); window.addEventListener("keydown", bump);
    return () => { clearInterval(iv); window.removeEventListener("pointerdown", bump); window.removeEventListener("keydown", bump); };
  }, [unlocked]);
  useEffect(() => {
    if (!db || !unlocked || !isAdmin) return;
    const u1 = onSnapshot(doc(db, "appConfig", "public"), s => setConfig((s.data() || {}) as AppConfig), () => setMsg("appConfig വായിക്കാൻ പറ്റിയില്ല — പുതിയ firestore.rules Firebase Console-ൽ publish ചെയ്യൂ."));
    const u2 = onSnapshot(query(collection(db, "adminActions"), orderBy("createdAt", "desc"), limit(30)), s => setAudit(s.docs.map(d => ({ id: d.id, ...d.data() } as Audit))), () => {});
    void refreshCounts();
    void refreshGa();
    const iv = setInterval(() => { if (!document.hidden) { void refreshCounts(); void refreshGa(); } }, 30_000);
    const now = new Date();
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const u3 = onSnapshot(doc(db, "turnUsage", month), s => setTurnUsage((s.data() || {}) as TurnUsage), () => {});
    return () => { u1(); u2(); u3(); clearInterval(iv); };
  }, [unlocked, isAdmin]);

  async function refreshCounts() {
    if (!db) return;
    const names = ["users", "rooms", "communities", "statuses", "posts", "reports", "feedback", "bannedUsers"];
    const results = await Promise.allSettled(names.map(async name => [name, (await getCountFromServer(collection(db!, name))).data().count] as const));
    const next: Record<string, number> = {}; let failed = 0;
    results.forEach(r => { if (r.status === "fulfilled") next[r.value[0]] = r.value[1]; else failed++; });
    setCounts(c => ({ ...c, ...next }));
    setCountsAt(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }));
    setCountsError(failed ? `${failed} count വായിക്കാൻ പറ്റിയില്ല — പുതിയ firestore.rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ.` : "");
  }
  async function refreshGa() {
    if (!user || gaBusy.current) return;
    gaBusy.current = true;
    try {
      const token = await user.getIdToken();
      const r = await fetch("/api/admin/analytics", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setGa(null); setGaError(j.error || `GA sync error ${r.status}`); return; }
      setGa(j); setGaError("");
    } catch { setGaError("Google Analytics sync check പറ്റിയില്ല."); }
    finally { gaBusy.current = false; }
  }
  const hasPin = typeof window !== "undefined" && !!(localStorage.getItem("rockchat-admin-pin") || localStorage.getItem("rockchat-lock-pin"));
  async function pinHash(value: string) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rockchat-admin:${value}`));
    return "sha256:" + [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  async function tryUnlock() {
    const saved = localStorage.getItem("rockchat-admin-pin") || localStorage.getItem("rockchat-lock-pin");
    if (!saved) {
      if (pin.length < 4) { setMsg("കുറഞ്ഞത് 4 അക്ക PIN ഉണ്ടാക്കൂ."); return; }
      localStorage.setItem("rockchat-admin-pin", await pinHash(pin)); setPin(""); setUnlocked(true); setMsg("Admin PIN ഈ phone/browser-ൽ set ചെയ്തു."); return;
    }
    const ok = saved.startsWith("sha256:") ? (await pinHash(pin)) === saved : btoa(pin) === saved;
    if (ok) { if (!saved.startsWith("sha256:")) localStorage.setItem("rockchat-admin-pin", await pinHash(pin)); setPin(""); setUnlocked(true); setMsg(""); } else setMsg("PIN തെറ്റാണ്.");
  }
  async function log(action: string, detail: string) {
    if (!db || !user) return;
    try { await addDoc(collection(db, "adminActions"), { action, detail: detail.slice(0, 300), by: user.uid, byName: user.displayName || "Owner", createdAt: serverTimestamp() }); } catch { /* rules not published yet */ }
  }
  async function saveConfig(patch: Partial<AppConfig>, label: string) {
    if (!db) return;
    try { await setDoc(doc(db, "appConfig", "public"), { ...patch, updatedAt: serverTimestamp() }, { merge: true }); await log("config", label); setMsg(label); }
    catch (e) { setMsg(`പറ്റിയില്ല: ${e instanceof Error ? e.message : "error"} — പുതിയ firestore.rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ.`); }
  }
  async function checkAi() {
    if (!user) return;
    try { const token = await user.getIdToken(); const r = await fetch("/api/ai/status", { headers: { Authorization: `Bearer ${token}` } }); const j = await r.json(); setAiStatus(r.ok ? JSON.stringify(j) : `Error: ${j.error || r.status}`); }
    catch { setAiStatus("AI status check failed (network)."); }
  }
  function exportMeta() {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), counts, config }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rockchat-admin-metadata.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    void log("export", "metadata JSON");
  }

  const shell = (children: React.ReactNode) => (
    <main className="admin-shell">
      <div className="admin-shell-inner">
        <header className="admin-card">
          <h1 className="inline-icon" style={{ margin: 0, fontSize: 24 }}>
            <ShieldCheck size={24} aria-hidden="true" />
            <span>Owner Admin Control</span>
          </h1>
          <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: "8px 0 0" }}>ROCK CHAT പൂർണ്ണ നിയന്ത്രണം — owner-ക്ക് മാത്രം. Google login + Admin അനുമതി + PIN + 10 മിനിറ്റ് timeout. Private DM (E2EE), private profile, ROCK AI history admin-നും വായിക്കാൻ പറ്റില്ല.</p>
        </header>
        {msg && <p role="status" className="rock-extras-msg inline-icon" style={{ margin: 0 }}><Clock size={15} aria-hidden="true" /> <span>{msg}</span></p>}
        {children}
        <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.7, margin: 0 }}>Safety layers വേറെയും ഉണ്ട്: Firebase Console (database/rules), Vercel (website deploy/env), GitHub (code) — ഓരോന്നും owner login കൊണ്ട് മാത്രം. ഈ page free ആണ്, secret key ഒന്നും ഇവിടെ ഇല്ല.</p>
        <Link href="/" className="inline-icon" style={{ fontWeight: 750, color: "var(--accent)", textDecoration: "none" }}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>ROCK CHAT-ലേക്ക് തിരികെ</span>
        </Link>
      </div>
    </main>
  );

  const generic = (children: React.ReactNode) => (
    <main className="admin-shell" style={{ placeItems: "center" }}>
      <div className="auth-glass-card" style={{ maxWidth: 420 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>ROCK CHAT</h1>
        {msg && <p role="status" style={{ lineHeight: 1.6, margin: 0 }}>{msg}</p>}
        {children}
        <Link href="/" className="inline-icon" style={{ fontWeight: 750, color: "var(--accent)", textDecoration: "none" }}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>ROCK CHAT</span>
        </Link>
      </div>
    </main>
  );

  if (!ready) return generic(<p style={{ margin: 0, color: "var(--muted)" }}>തുറക്കുന്നു… / Loading…</p>);
  if (!user) return generic(<>
    <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: 0 }}>തുടരാൻ login ചെയ്യൂ. / Sign in to continue.</p>
    <button className="profile-btn profile-btn-primary" style={{ minHeight: 52, fontWeight: 800 }} onClick={() => auth && signInWithPopup(auth, googleProvider).catch(e => setMsg(e instanceof Error ? e.message : "Login failed"))}>
      <LogIn size={18} aria-hidden="true" /> Google login
    </button>
  </>);
  if (isAdmin === null) return generic(<p style={{ margin: 0, color: "var(--muted)" }}>തുറക്കുന്നു… / Loading…</p>);
  if (!isAdmin) return generic(<>
    <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: 0 }}>ഈ page ലഭ്യമല്ല. / This page is not available.</p>
    <button className="profile-btn" onClick={() => auth && signOut(auth)}>
      <LogOut size={16} aria-hidden="true" /> Logout
    </button>
  </>);
  if (!unlocked) return shell(
    <section className="admin-card">
      <h2 className="inline-icon" style={{ margin: 0 }}><Lock size={19} aria-hidden="true" /> PIN ഇടൂ</h2>
      <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: 0 }}>{hasPin ? "Admin PIN (അല്ലെങ്കിൽ App Lock PIN) ഇടൂ." : "ആദ്യ തവണ: ഈ phone/browser-ന് ഒരു Admin PIN ഉണ്ടാക്കൂ (കുറഞ്ഞത് 4 അക്കം)."}</p>
      <input type="password" inputMode="numeric" autoComplete="off" aria-label="Admin PIN" value={pin} onChange={e => setPin(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void tryUnlock(); }} placeholder="PIN" style={{ minHeight: 54, fontSize: 22, textAlign: "center", letterSpacing: 6 }} />
      <button className="profile-btn profile-btn-primary" style={{ minHeight: 52, fontWeight: 800 }} onClick={() => void tryUnlock()}>
        <Lock size={17} aria-hidden="true" /> തുറക്കൂ · Unlock
      </button>
    </section>
  );

  const toggle = (key: "maintenance" | "aiEnabled" | "feedEnabled" | "storiesEnabled" | "turnEnabled", label: string, invert = false) => {
    const on = invert ? config[key] === true : config[key] !== false;
    const stateText = key === "maintenance" ? (on ? "ON — BLOCKED" : "OFF — OPEN") : (on ? "ON" : "OFF");
    return (
      <button key={key} type="button" className="profile-btn" aria-pressed={on} style={{ minHeight: 46, fontWeight: 750 }} onClick={() => saveConfig({ [key]: !on } as Partial<AppConfig>, `${label}: ${!on ? "ON" : "OFF"}`)}>
        {label}: {stateText}
      </button>
    );
  };
  return shell(<>
    <section className="admin-card">
      <h2 className="inline-icon" style={{ margin: 0 }}><Activity size={19} aria-hidden="true" /> ഇപ്പോഴത്തെ അവസ്ഥ · Live counts</h2>
      <div className="stat-grid">
        {([
          ["Users", counts.users ?? "…"],
          ["Rooms", counts.rooms ?? "…"],
          ["Communities", counts.communities ?? "…"],
          ["Stories", counts.statuses ?? "…"],
          ["Posts", counts.posts ?? "…"],
          ["Reports", counts.reports ?? "…"],
          ["Feedback", counts.feedback ?? "…"],
          ["Banned", counts.bannedUsers ?? "…"],
        ] as const).map(([label, val]) => (
          <div key={label} className="stat-chip">
            <span>{label}</span>
            <strong>{val}</strong>
          </div>
        ))}
      </div>
      <div className="stat-grid">
        {([["GA active users (30m)", ga?.activeUsers30m ?? "—"], ["GA views (30m)", ga?.views30m ?? "—"], ["GA events (30m)", ga?.events30m ?? "—"]] as const).map(([label, val]) => (
          <div key={label} className="stat-chip"><span>{label}</span><strong>{val}</strong></div>
        ))}
      </div>
      {ga?.updatedAt && <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>Google Analytics sync · {new Date(ga.updatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST · 30s auto-refresh</p>}
      {gaError && <p role="alert" style={{ color: "var(--danger, #c0392b)", fontSize: 13, margin: 0 }}>{gaError}</p>}
      {countsAt && <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>ശരിയായ ആകെ എണ്ണം · Updated {countsAt} IST</p>}
      {countsError && <p role="alert" style={{ color: "var(--danger, #c0392b)", fontSize: 13, margin: 0 }}>{countsError}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="profile-btn" onClick={() => void refreshCounts()}>Counts refresh ചെയ്യൂ</button>
        <Link className="profile-btn profile-btn-primary" href="/?panel=admin" style={{ display: "inline-flex", alignItems: "center", minHeight: 48, fontWeight: 800, textDecoration: "none", width: "auto" }}>
          <ShieldCheck size={17} aria-hidden="true" /> Full Admin തുറക്കൂ
        </Link>
        <button type="button" className="profile-btn" onClick={exportMeta}>
          <Download size={16} aria-hidden="true" /> Metadata export (JSON)
        </button>
        <button type="button" className="profile-btn" onClick={checkAi}>
          <Bot size={16} aria-hidden="true" /> ROCK AI status check
        </button>
      </div>
      {aiStatus && <p style={{ margin: 0, wordBreak: "break-word", fontSize: 13 }}>{aiStatus}</p>}
    </section>
    <section className="admin-card">
      <h2 className="inline-icon" style={{ margin: 0 }}><Sliders size={19} aria-hidden="true" /> Announcement · Maintenance · Features</h2>
      <label style={{ display: "grid", gap: 6, fontWeight: 650 }}>എല്ലാവർക്കും കാണുന്ന അറിയിപ്പ് · Broadcast announcement
        <input value={config.announcement || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, announcement: e.target.value }))} placeholder="ഉദാ: പുതിയ update വന്നു!" style={{ width: "100%", minHeight: 48 }} />
      </label>
      <button type="button" className="profile-btn profile-btn-primary" onClick={() => saveConfig({ announcement: (config.announcement || "").trim() }, "Announcement saved")}>
        <Megaphone size={16} aria-hidden="true" /> Announcement save ചെയ്യൂ
      </button>
      <label style={{ display: "grid", gap: 6, fontWeight: 650 }}>Update notice (APK/website)
        <input value={config.updateNotice || ""} maxLength={300} onChange={e => setConfig(c => ({ ...c, updateNotice: e.target.value }))} placeholder="ഉദാ: APK v23 install ചെയ്യൂ" style={{ width: "100%", minHeight: 48 }} />
      </label>
      <button type="button" className="profile-btn" onClick={() => saveConfig({ updateNotice: (config.updateNotice || "").trim() }, "Update notice saved")}>Update notice save ചെയ്യൂ</button>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {toggle("maintenance", "Maintenance mode", true)}
        {toggle("aiEnabled", "ROCK AI")}
        {toggle("feedEnabled", "Feed")}
        {toggle("storiesEnabled", "Stories")}
        {toggle("turnEnabled", "Call relay (TURN)")}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>
        ഈ മാസത്തെ free relay usage: ExpressTURN {((turnUsage.expressBytes || 0) / 1073741824).toFixed(2)} / 800 GB cap ·
        Metered {((turnUsage.meteredBytes || 0) / 1073741824).toFixed(2)} / 15 GB cap.
        Cap കഴിഞ്ഞാൽ relay സ്വയം നിൽക്കും, direct call മാത്രം — bill വരില്ല (card ഇടരുത്). Setup: docs/TURN.md.
      </p>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: 0 }}>Maintenance ON = BLOCKED: admin അല്ലാത്തവർക്ക് app തുറക്കില്ല (അറിയിപ്പ് കാണും). Maintenance OFF = OPEN: എല്ലാവർക്കും app ഉപയോഗിക്കാം. Feature OFF ആയാൽ ആ screen എല്ലാവർക്കും നിൽക്കും.</p>
    </section>
    <section className="admin-card">
      <h2 className="inline-icon" style={{ margin: 0 }}><History size={19} aria-hidden="true" /> Audit log · ആര് എന്ത് ചെയ്തു</h2>
      {audit.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>ഇതുവരെ admin action log ഇല്ല.</p>}
      {audit.map(a => <p key={a.id} style={{ margin: 0, lineHeight: 1.6 }}><strong>{a.action}</strong> · {a.detail} · {a.byName}{a.createdAt ? ` · ${new Date(a.createdAt.toMillis()).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>)}
      <button type="button" className="profile-btn" onClick={() => { setUnlocked(false); if (auth) signOut(auth); }}>
        <LogOut size={16} aria-hidden="true" /> Lock + Logout
      </button>
    </section>
  </>);
}
