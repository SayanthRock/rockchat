"use client";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Bot,
  Check,
  CircleDot,
  Copy,
  Download,
  HardDrive,
  Lock,
  MessageCircle,
  NotebookPen,
  Palette,
  Phone,
  QrCode,
  Share2,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Users,
  Wifi,
  WifiOff,
  Wrench,
  Zap,
} from "lucide-react";
import { APP_VERSION } from "../lib/version";
import { THEME_PRESETS, applyThemeToDocument, type ThemePreset } from "../lib/themes";

type Reminder = { id: string; text: string; at: number };
type Note = { id: string; text: string; done: boolean };

async function hashPin(pin: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rockchat:" + pin));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export default function RockExtras({ username, lockOnly }: { username?: string; lockOnly?: boolean }) {
  const [msg, setMsg] = useState("");
  const [pin, setPin] = useState("");
  const [locked, setLocked] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [qrName, setQrName] = useState(username || "");
  const [remText, setRemText] = useState("");
  const [remMins, setRemMins] = useState("10");
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [easy, setEasy] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteText, setNoteText] = useState("");
  const [installEvt, setInstallEvt] = useState<Event | null>(null);
  const [online, setOnline] = useState(true);
  const [conn, setConn] = useState("");
  const [textSize, setTextSize] = useState(100);
  const [lite, setLite] = useState(false);
  const [storageInfo, setStorageInfo] = useState("");
  const [activePreset, setActivePreset] = useState<string>("sapphire");
  const restoreRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (username) setQrName(username); }, [username]);

  // App lock check runs in both instances; reminder polling only runs in lockOnly
  // (always mounted) so reminders never fire duplicate notifications when Settings is open.
  useEffect(() => {
    const ez = localStorage.getItem("rockchat-easy-mode") === "1";
    setEasy(ez);
    document.documentElement.dataset.easy = ez ? "1" : "";
    const savedPreset = localStorage.getItem("rockchat-preset") || document.documentElement.dataset.preset || "sapphire";
    setActivePreset(savedPreset);
    const onThemeEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ presetId?: string }>).detail;
      if (detail?.presetId) setActivePreset(detail.presetId);
    };
    window.addEventListener("rockchat-theme-change", onThemeEvt);
    const h = localStorage.getItem("rockchat-app-lock");
    setHasPin(!!h);
    if (h && sessionStorage.getItem("rockchat-unlocked") !== "1") setLocked(true);
    try { setReminders(JSON.parse(localStorage.getItem("rockchat-reminders") || "[]")); } catch { setReminders([]); }

    const syncReminders = () => {
      try { setReminders(JSON.parse(localStorage.getItem("rockchat-reminders") || "[]")); } catch {}
    };
    window.addEventListener("rockchat-reminders-change", syncReminders);

    if (!lockOnly) {
      return () => {
        window.removeEventListener("rockchat-reminders-change", syncReminders);
        window.removeEventListener("rockchat-theme-change", onThemeEvt);
      };
    }

    const tick = () => {
      try {
        const list: Reminder[] = JSON.parse(localStorage.getItem("rockchat-reminders") || "[]");
        const due = list.filter(r => r.at <= Date.now());
        if (due.length) {
          due.forEach(r => {
            try {
              if ("Notification" in window && Notification.permission === "granted") {
                new Notification("ROCK CHAT ഓർമ്മപ്പെടുത്തൽ", { body: r.text });
              }
            } catch { /* ignore */ }
          });
          setMsg("ഓർമ്മപ്പെടുത്തൽ: " + due.map(r => r.text).join(" · "));
          const left = list.filter(r => r.at > Date.now());
          localStorage.setItem("rockchat-reminders", JSON.stringify(left));
          setReminders(left);
          window.dispatchEvent(new Event("rockchat-reminders-change"));
        }
      } catch { /* ignore */ }
    };
    tick();
    const id = setInterval(tick, 20000);
    return () => {
      clearInterval(id);
      window.removeEventListener("rockchat-reminders-change", syncReminders);
      window.removeEventListener("rockchat-theme-change", onThemeEvt);
    };
  }, [lockOnly]);

  const applyTheme = (preset: ThemePreset) => {
    const commit = () => {
      localStorage.setItem("rockchat-accent", preset.accent);
      localStorage.setItem("rockchat-theme", preset.mode);
      localStorage.setItem("rockchat-preset", preset.id);
      setActivePreset(preset.id);
      applyThemeToDocument({ mode: preset.mode, resolved: preset.mode, presetId: preset.id, accent: preset.accent });
      window.dispatchEvent(new CustomEvent("rockchat-theme-change", { detail: { mode: preset.mode, accent: preset.accent, presetId: preset.id } }));
      setMsg(`${preset.name} theme set ചെയ്തു. വീണ്ടും തുറക്കുമ്പോഴും ഇതുതന്നെ വരും.`);
    };
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const docWithVT = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reduce && typeof docWithVT.startViewTransition === "function") {
      docWithVT.startViewTransition(commit);
    } else {
      commit();
    }
  };
  const savePin = async () => {
    if (!/^\d{4,8}$/.test(pin)) { setMsg("PIN 4–8 അക്കങ്ങൾ വേണം."); return; }
    localStorage.setItem("rockchat-app-lock", await hashPin(pin));
    sessionStorage.setItem("rockchat-unlocked", "1"); setHasPin(true); setPin("");
    setMsg("App Lock PIN set ചെയ്തു. അടുത്ത തവണ തുറക്കുമ്പോൾ PIN ചോദിക്കും.");
  };
  const unlock = async () => {
    if (await hashPin(pin) === localStorage.getItem("rockchat-app-lock")) {
      sessionStorage.setItem("rockchat-unlocked", "1"); setLocked(false); setPin(""); setMsg("");
    } else setMsg("PIN തെറ്റാണ്, വീണ്ടും ശ്രമിക്കൂ.");
  };
  const addReminder = async () => {
    if (!remText.trim()) { setMsg("ഓർമ്മപ്പെടുത്തേണ്ടത് എഴുതൂ."); return; }
    const mins = Math.min(10080, Math.max(1, Number.parseInt(remMins, 10) || 10));
    try { if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission(); } catch { /* ignore */ }
    const list = [...reminders, { id: String(Date.now()), text: remText.trim().slice(0, 200), at: Date.now() + mins * 60000 }];
    localStorage.setItem("rockchat-reminders", JSON.stringify(list));
    setReminders(list);
    setRemText("");
    setRemMins(String(mins));
    window.dispatchEvent(new Event("rockchat-reminders-change"));
    setMsg(`${mins} മിനിറ്റിൽ ഓർമ്മപ്പെടുത്തും.`);
  };
  const qrData = qrName.trim() ? `https://rockchat-app.vercel.app/?user=${encodeURIComponent(qrName.trim().replace(/^@/, ""))}` : "";

  useEffect(() => {
    try { setNotes(JSON.parse(localStorage.getItem("rockchat-notes") || "[]")); } catch { setNotes([]); }
    const ts = Number(localStorage.getItem("rockchat-text-size") || 100);
    if (ts >= 90 && ts <= 130) { setTextSize(ts); document.documentElement.style.fontSize = ts + "%"; }
    const lt = localStorage.getItem("rockchat-lite-mode") === "1"; setLite(lt); applyLite(lt);
    const upd = () => {
      setOnline(navigator.onLine);
      const c = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }).connection;
      setConn(c?.effectiveType ? `${c.effectiveType}${c.downlink ? ` · ~${c.downlink} Mbps` : ""}` : "");
    };
    upd(); window.addEventListener("online", upd); window.addEventListener("offline", upd);
    const bip = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener("beforeinstallprompt", bip);
    return () => { window.removeEventListener("online", upd); window.removeEventListener("offline", upd); window.removeEventListener("beforeinstallprompt", bip); };
  }, []);

  function applyLite(on: boolean) {
    document.documentElement.dataset.lite = on ? "1" : "";
    let el = document.getElementById("rock-lite-css");
    if (on && !el) {
      el = document.createElement("style"); el.id = "rock-lite-css";
      el.textContent = "*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;animation:none!important;transition-duration:.001s!important}";
      document.head.appendChild(el);
    }
    if (!on && el) el.remove();
  }
  const saveNotes = (list: Note[]) => { setNotes(list); localStorage.setItem("rockchat-notes", JSON.stringify(list)); };
  const addNote = () => {
    if (!noteText.trim()) { setMsg("കുറിപ്പ് എഴുതൂ."); return; }
    saveNotes([{ id: String(Date.now()), text: noteText.trim().slice(0, 300), done: false }, ...notes].slice(0, 100));
    setNoteText(""); setMsg("കുറിപ്പ് സേവ് ചെയ്തു. ഈ phone-ൽ മാത്രം.");
  };
  const shareApp = async () => {
    const data = { title: "ROCK CHAT", text: "ROCK CHAT — chat, call, story, ROCK AI. സൗജന്യം!", url: "https://rockchat-sigma.vercel.app/" };
    try { if (navigator.share) { await navigator.share(data); setMsg("Share ചെയ്തു."); return; } throw new Error("no-share"); }
    catch { try { await navigator.clipboard.writeText(data.url); setMsg("App link copy ചെയ്തു. സുഹൃത്തിന് അയക്കൂ."); } catch { setMsg(data.url); } }
  };
  const installApp = async () => {
    const e = installEvt as (Event & { prompt?: () => Promise<void> }) | null;
    if (e?.prompt) { await e.prompt(); setInstallEvt(null); setMsg("Install ചോദ്യം കാണിച്ചു. Install അമർത്തൂ."); }
    else setMsg("Install ചെയ്യാൻ: browser menu → Add to Home screen / Install app അമർത്തൂ. APK ഉള്ളവർക്ക് അതും ഉപയോഗിക്കാം.");
  };
  // Never back up or restore PIN/lock secrets, unsent drafts, device id,
  // seen/cleared markers, or the DM encryption key (rock-e2ee-* is not a
  // rockchat- key and stays out; it has its own passphrase backup).
  const isSecretKey = (k: string) => /pin|lock|draft|device-id|seen-|cleared-|e2ee/i.test(k);
  const backupSettings = () => {
    const out: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (k.startsWith("rockchat-") && !isSecretKey(k)) out[k] = localStorage.getItem(k) || "";
    }
    const blob = new Blob([JSON.stringify({ app: "ROCK CHAT", version: APP_VERSION, settings: out }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rockchat-settings-backup.json";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg("Settings backup download ആയി. PIN ഇതിൽ ഇല്ല, സുരക്ഷിതം.");
  };
  const restoreSettings = async (f: File) => {
    try {
      if (f.size > 2097152) throw new Error("big");
      const j = JSON.parse(await f.text()) as { settings?: Record<string, string> };
      if (!j.settings || typeof j.settings !== "object") throw new Error("bad");
      Object.entries(j.settings).forEach(([k, v]) => {
        if (k.startsWith("rockchat-") && !isSecretKey(k) && typeof v === "string") localStorage.setItem(k, v);
      });
      setMsg("Settings restore ആയി. App വീണ്ടും തുറക്കുന്നു…"); setTimeout(() => location.reload(), 900);
    } catch { setMsg("ഈ file ശരിയല്ല. ROCK CHAT backup file തന്നെ തിരഞ്ഞെടുക്കൂ."); }
  };
  const checkStorage = async () => {
    try {
      const est = await navigator.storage?.estimate?.();
      const mb = est?.usage ? (est.usage / 1048576).toFixed(1) : "?";
      setStorageInfo(`ഈ phone-ൽ ROCK CHAT ഉപയോഗിക്കുന്നത് ഏകദേശം ${mb} MB.`);
    } catch { setStorageInfo("Storage വിവരം ഈ browser തരുന്നില്ല."); }
  };
  const clearCache = async () => {
    try {
      if ("caches" in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
      setMsg("പഴയ cache മായ്ച്ചു. Login-ഉം settings-ഉം പോയിട്ടില്ല. പുതിയ version കിട്ടാൻ app വീണ്ടും തുറക്കൂ.");
    } catch { setMsg("Cache മായ്ക്കാൻ പറ്റിയില്ല, വീണ്ടും ശ്രമിക്കൂ."); }
  };

  if (locked) return (
    <div className="rock-lock" role="dialog" aria-label="App Lock">
      <div className="rock-lock-card">
        <div className="rock-lock-logo" aria-hidden="true"><Lock size={30} /></div>
        <h2>ROCK CHAT Lock</h2>
        <p>PIN അടിച്ച് തുറക്കൂ · Enter your PIN</p>
        <input aria-label="App Lock PIN" inputMode="numeric" type="password" value={pin} maxLength={8}
          onChange={e => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={e => e.key === "Enter" && unlock()} placeholder="••••" />
        <button className="profile-btn profile-btn-primary" onClick={unlock}><Lock size={16} aria-hidden="true" /> തുറക്കൂ · Unlock</button>
        {msg && <p role="status">{msg}</p>}
      </div>
    </div>
  );

  if (lockOnly) return null;
  return (
    <section className="profile-section rock-extras">
      <h3 className="inline-icon"><Sliders size={17} aria-hidden="true" /> പുതിയ options · New options</h3>
      {msg && <p className="rock-extras-msg" role="status">{msg}</p>}

      <h4 className="inline-icon"><Sparkles size={16} aria-hidden="true" /> Easy Mode · എളുപ്പ രീതി</h4>
      <p className="profile-note">വലിയ അക്ഷരം, വലിയ button, കൂടുതൽ വ്യക്തത. പ്രായമായവർക്കും ആദ്യമായി ഉപയോഗിക്കുന്നവർക്കും എളുപ്പം.</p>
      <button className="profile-btn profile-btn-primary" aria-pressed={easy} onClick={() => {
        const v = !easy; setEasy(v); localStorage.setItem("rockchat-easy-mode", v ? "1" : "0");
        document.documentElement.dataset.easy = v ? "1" : "";
        setMsg(v ? "Easy Mode ON — അക്ഷരവും button-ഉം വലുതായി." : "Easy Mode OFF.");
      }}>{easy ? "Easy Mode OFF ചെയ്യൂ" : "Easy Mode ON ചെയ്യൂ"}</button>
      <ol className="rock-help">
        <li><MessageCircle size={15} aria-hidden="true" /> <strong>Chats</strong> — സുഹൃത്തിനെ തൊട്ട് message അയക്കൂ</li>
        <li><Users size={15} aria-hidden="true" /> <strong>Contacts</strong> — പുതിയ ആളെ കണ്ടെത്തൂ</li>
        <li><CircleDot size={15} aria-hidden="true" /> <strong>Story</strong> — photo അല്ലെങ്കിൽ എഴുത്ത് ഇടൂ</li>
        <li><Bot size={15} aria-hidden="true" /> <strong>ROCK AI</strong> — എന്തും ചോദിക്കൂ, മലയാളത്തിലും</li>
        <li><Phone size={15} aria-hidden="true" /> Chat തുറന്ന് മുകളിലെ phone button — voice/video call</li>
      </ol>

      <h4 className="inline-icon"><Palette size={16} aria-hidden="true" /> Theme Store</h4>
      <div className="rock-theme-grid" role="group" aria-label="Theme presets">
        {THEME_PRESETS.map(tp => {
          const isActive = activePreset === tp.id;
          return (
            <button
              key={tp.id}
              type="button"
              className={`rock-theme-card${isActive ? " is-active" : ""}`}
              aria-pressed={isActive}
              onClick={() => applyTheme(tp)}
            >
              <span className="theme-preview-stage" style={{ background: tp.canvasBg }}>
                <span className="theme-preview-pill" style={{ background: tp.bubbleIn }} />
                <span className="theme-preview-pill is-out" style={{ background: tp.swatch }} />
                <span className="theme-preview-chrome" style={{ background: tp.panel }} />
                {isActive && (
                  <span className="theme-preview-check" aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="theme-card-meta">
                <strong>{tp.name}</strong>
                <span className="theme-card-badge">{tp.mode}</span>
              </span>
              <span className="theme-card-sub">{tp.ml} · {tp.tagline}</span>
            </button>
          );
        })}
      </div>

      <h4 className="inline-icon"><Lock size={16} aria-hidden="true" /> App Lock PIN</h4>
      <p className="profile-note">{hasPin ? "App Lock ON ആണ്. മാറ്റാൻ പുതിയ PIN അടിക്കൂ, നീക്കാൻ Remove അമർത്തൂ." : "App തുറക്കുമ്പോൾ PIN ചോദിക്കാൻ 4–8 അക്ക PIN set ചെയ്യൂ. PIN ഈ phone-ൽ മാത്രം, hash ആയി സൂക്ഷിക്കും."}</p>
      <span className="rock-inline">
        <input aria-label="Set App Lock PIN" inputMode="numeric" type="password" value={pin} maxLength={8} placeholder="4–8 അക്ക PIN"
          onChange={e => setPin(e.target.value.replace(/\D/g, ""))} />
        <button className="profile-btn" onClick={savePin}>PIN set ചെയ്യൂ</button>
        {hasPin && <button className="profile-btn" onClick={() => { localStorage.removeItem("rockchat-app-lock"); setHasPin(false); setMsg("App Lock നീക്കി."); }}>Remove</button>}
        {hasPin && <button className="profile-btn" onClick={() => { sessionStorage.removeItem("rockchat-unlocked"); setLocked(true); }}><Lock size={14} aria-hidden="true" /> ഇപ്പോൾ lock ചെയ്യൂ</button>}
      </span>

      <h4 className="inline-icon"><QrCode size={16} aria-hidden="true" /> Profile QR</h4>
      <span className="rock-inline">
        <input aria-label="Username for QR" value={qrName} onChange={e => setQrName(e.target.value)} placeholder="@username" maxLength={30} />
        {qrData && <button className="profile-btn" onClick={() => navigator.clipboard?.writeText(qrData).then(() => setMsg("Profile link copy ചെയ്തു."))}><Copy size={14} aria-hidden="true" /> Link copy</button>}
      </span>
      {qrData
        ? <div className="rock-qr"><img alt={`Profile QR @${qrName}`} width={180} height={180}
            src={`https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=${encodeURIComponent(qrData)}`} />
            <small>Scan ചെയ്താൽ @{qrName.replace(/^@/, "")} profile link തുറക്കും</small></div>
        : <p className="profile-note">Username set ചെയ്താൽ QR ഇവിടെ വരും.</p>}

      <h4 className="inline-icon"><Bell size={16} aria-hidden="true" /> Message Reminder</h4>
      <span className="rock-inline">
        <input aria-label="Reminder text" value={remText} onChange={e => setRemText(e.target.value)} placeholder="ഓർമ്മപ്പെടുത്തേണ്ടത് എഴുതൂ" maxLength={200} />
        <input aria-label="Reminder minutes" type="number" min={1} max={10080} value={remMins}
          onChange={e => setRemMins(e.target.value)} style={{ width: 92 }} />
        <button className="profile-btn" onClick={addReminder}>മിനിറ്റിൽ ഓർമ്മപ്പെടുത്തൂ</button>
      </span>
      {reminders.map(r => (
        <p key={r.id} className="rock-reminder">
          <Bell size={14} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>{r.text} · {new Date(r.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span>
          <button className="profile-btn" onClick={() => {
            const l = reminders.filter(x => x.id !== r.id);
            localStorage.setItem("rockchat-reminders", JSON.stringify(l));
            setReminders(l);
            window.dispatchEvent(new Event("rockchat-reminders-change"));
          }}><Trash2 size={14} aria-hidden="true" /> Delete</button>
        </p>
      ))}

      <h4 className="inline-icon"><Wrench size={16} aria-hidden="true" /> Rock Tools · പുതിയ സൗകര്യങ്ങൾ</h4>
      <p className="profile-note inline-icon">
        {online ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
        <span>{online ? "Online ആണ്" : "Offline ആണ് — internet വന്നാൽ message പോകും"}{conn ? ` · ${conn}` : ""}</span>
      </p>
      <span className="rock-inline">
        <button className="profile-btn profile-btn-primary" onClick={installApp}><Smartphone size={16} aria-hidden="true" /> App install ചെയ്യൂ</button>
        <button className="profile-btn" onClick={shareApp}><Share2 size={16} aria-hidden="true" /> സുഹൃത്തിന് share ചെയ്യൂ</button>
      </span>

      <h4 className="inline-icon"><NotebookPen size={16} aria-hidden="true" /> എന്റെ കുറിപ്പുകൾ · Notes &amp; To-do</h4>
      <p className="profile-note">സ്വകാര്യ കുറിപ്പുകൾ ഈ phone-ൽ മാത്രം സൂക്ഷിക്കും. ആർക്കും കാണാൻ പറ്റില്ല.</p>
      <span className="rock-inline">
        <input aria-label="New note" value={noteText} onChange={e => setNoteText(e.target.value)} maxLength={300}
          placeholder="കുറിപ്പ് എഴുതൂ…" onKeyDown={e => e.key === "Enter" && addNote()} />
        <button className="profile-btn" onClick={addNote}>ചേർക്കൂ</button>
      </span>
      {notes.map(n => (
        <p key={n.id} className="rock-reminder">
          <button
            type="button"
            className={`note-check${n.done ? " checked" : ""}`}
            aria-label={n.done ? "Mark note incomplete" : "Mark note done"}
            aria-pressed={n.done}
            onClick={() => saveNotes(notes.map(x => x.id === n.id ? { ...x, done: !x.done } : x))}
          >
            {n.done && <Check size={14} strokeWidth={3} aria-hidden="true" />}
          </button>
          <span style={{ flex: 1, minWidth: 0, textDecoration: n.done ? "line-through" : "none", opacity: n.done ? 0.65 : 1 }}>{n.text}</span>
          <button className="profile-btn" onClick={() => saveNotes(notes.filter(x => x.id !== n.id))}><Trash2 size={14} aria-hidden="true" /> Delete</button>
        </p>
      ))}

      <h4 className="inline-icon"><Type size={16} aria-hidden="true" /> അക്ഷര വലുപ്പം · Text size</h4>
      <span className="rock-inline">
        {[90, 100, 110, 120, 130].map(v => (
          <button key={v} className="profile-btn" aria-pressed={textSize === v} onClick={() => {
            setTextSize(v); localStorage.setItem("rockchat-text-size", String(v));
            document.documentElement.style.fontSize = v + "%"; setMsg(`അക്ഷര വലുപ്പം ${v}% ആക്കി.`);
          }}>{v}%</button>
        ))}
      </span>

      <h4 className="inline-icon"><Zap size={16} aria-hidden="true" /> Lite Mode · വേഗത</h4>
      <p className="profile-note">പഴയ phone-ലും വേഗത്തിൽ ഓടാൻ animation-ഉം blur-ഉം കുറയ്ക്കും. ഒന്നും നഷ്ടപ്പെടില്ല.</p>
      <button className="profile-btn" aria-pressed={lite} onClick={() => {
        const v = !lite; setLite(v); localStorage.setItem("rockchat-lite-mode", v ? "1" : "0"); applyLite(v);
        setMsg(v ? "Lite Mode ON — app വേഗത്തിലാകും." : "Lite Mode OFF.");
      }}><Zap size={15} aria-hidden="true" /> {lite ? "Lite Mode OFF ചെയ്യൂ" : "Lite Mode ON ചെയ്യൂ"}</button>

      <h4 className="inline-icon"><Download size={16} aria-hidden="true" /> Settings Backup</h4>
      <p className="profile-note">Theme, Easy Mode, കുറിപ്പുകൾ, reminders എന്നിവ ഒരു file ആയി സൂക്ഷിക്കൂ. പുതിയ phone-ൽ restore ചെയ്യാം. PIN backup-ൽ വരില്ല.</p>
      <span className="rock-inline">
        <button className="profile-btn" onClick={backupSettings}><Download size={15} aria-hidden="true" /> Backup download</button>
        <button className="profile-btn" onClick={() => restoreRef.current?.click()}><Upload size={15} aria-hidden="true" /> Backup restore</button>
        <input ref={restoreRef} type="file" accept="application/json,.json" hidden aria-label="Restore backup file"
          onChange={e => { const f = e.target.files?.[0]; if (f) restoreSettings(f); e.target.value = ""; }} />
      </span>

      <h4 className="inline-icon"><HardDrive size={16} aria-hidden="true" /> Storage</h4>
      {storageInfo && <p className="profile-note">{storageInfo}</p>}
      <span className="rock-inline">
        <button className="profile-btn" onClick={checkStorage}><HardDrive size={15} aria-hidden="true" /> Storage നോക്കൂ</button>
        <button className="profile-btn" onClick={clearCache}><Trash2 size={15} aria-hidden="true" /> പഴയ cache മായ്ക്കൂ</button>
      </span>
    </section>
  );
}
