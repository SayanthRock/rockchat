"use client";
import { useEffect, useRef, useState } from "react";

type Reminder = { id: string; text: string; at: number };
type Note = { id: string; text: string; done: boolean };
const THEMES = [
  { name: "Aurora", accent: "#00c853", mode: "dark" },
  { name: "Ocean", accent: "#2979ff", mode: "dark" },
  { name: "Sunset", accent: "#ff7043", mode: "dark" },
  { name: "Rose", accent: "#ec407a", mode: "light" },
  { name: "Mint Light", accent: "#00bfa5", mode: "light" },
  { name: "Violet", accent: "#7c4dff", mode: "dark" },
] as const;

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
  const [remMins, setRemMins] = useState(10);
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
  const restoreRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (username) setQrName(username); }, [username]);
  useEffect(() => {
    const ez = localStorage.getItem("rockchat-easy-mode") === "1"; setEasy(ez); document.documentElement.dataset.easy = ez ? "1" : "";
    const h = localStorage.getItem("rockchat-app-lock");
    setHasPin(!!h);
    if (h && sessionStorage.getItem("rockchat-unlocked") !== "1") setLocked(true);
    try { setReminders(JSON.parse(localStorage.getItem("rockchat-reminders") || "[]")); } catch { setReminders([]); }
    const tick = () => {
      try {
        const list: Reminder[] = JSON.parse(localStorage.getItem("rockchat-reminders") || "[]");
        const due = list.filter(r => r.at <= Date.now());
        if (due.length) {
          due.forEach(r => { try { if ("Notification" in window && Notification.permission === "granted") new Notification("ROCK CHAT reminder", { body: r.text }); } catch { /* ignore */ } });
          setMsg("⏰ Reminder: " + due.map(r => r.text).join(" · "));
          const left = list.filter(r => r.at > Date.now());
          localStorage.setItem("rockchat-reminders", JSON.stringify(left)); setReminders(left);
        }
      } catch { /* ignore */ }
    };
    tick(); const id = setInterval(tick, 20000); return () => clearInterval(id);
  }, []);

  const applyTheme = (accent: string, mode: string, name: string) => {
    localStorage.setItem("rockchat-accent", accent);
    localStorage.setItem("rockchat-theme", mode);
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.setProperty("--accent", accent);
    setMsg(`🎨 ${name} theme set. It will stay when you reopen.`);
  };
  const savePin = async () => {
    if (!/^\d{4,8}$/.test(pin)) { setMsg("PIN must be 4–8 digits."); return; }
    localStorage.setItem("rockchat-app-lock", await hashPin(pin));
    sessionStorage.setItem("rockchat-unlocked", "1"); setHasPin(true); setPin("");
    setMsg("🔐 App Lock PIN set. It will be asked when you open the app next time.");
  };
  const unlock = async () => {
    if (await hashPin(pin) === localStorage.getItem("rockchat-app-lock")) {
      sessionStorage.setItem("rockchat-unlocked", "1"); setLocked(false); setPin(""); setMsg("");
    } else setMsg("Wrong PIN, try again.");
  };
  const addReminder = async () => {
    if (!remText.trim()) { setMsg("Write what to remind you about."); return; }
    try { if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission(); } catch { /* ignore */ }
    const list = [...reminders, { id: String(Date.now()), text: remText.trim().slice(0, 200), at: Date.now() + Math.max(1, remMins) * 60000 }];
    localStorage.setItem("rockchat-reminders", JSON.stringify(list)); setReminders(list); setRemText("");
    setMsg(`⏰ Will remind you in ${remMins} minutes.`);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyLite(on: boolean) {
    document.documentElement.dataset.lite = on ? "1" : "";
    let el = document.getElementById("rock-lite-css");
    if (on && !el) {
      el = document.createElement("style"); el.id = "rock-lite-css";
      el.textContent = "*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;animation-duration:.01ms!important;transition-duration:.01ms!important}";
      document.head.appendChild(el);
    }
    if (!on && el) el.remove();
  }
  const saveNotes = (list: Note[]) => { setNotes(list); localStorage.setItem("rockchat-notes", JSON.stringify(list)); };
  const addNote = () => {
    if (!noteText.trim()) { setMsg("Write a note."); return; }
    saveNotes([{ id: String(Date.now()), text: noteText.trim().slice(0, 300), done: false }, ...notes].slice(0, 100));
    setNoteText(""); setMsg("📝 Note saved. Only on this phone.");
  };
  const shareApp = async () => {
    const data = { title: "ROCK CHAT", text: "ROCK CHAT — chat, call, story, ROCK AI. Free!", url: "https://rockchat-sigma.vercel.app/" };
    try { if (navigator.share) { await navigator.share(data); setMsg("Shared ✅"); return; } throw new Error("no-share"); }
    catch { try { await navigator.clipboard.writeText(data.url); setMsg("App link copied. Send it to a friend."); } catch { setMsg(data.url); } }
  };
  const installApp = async () => {
    const e = installEvt as (Event & { prompt?: () => Promise<void> }) | null;
    if (e?.prompt) { await e.prompt(); setInstallEvt(null); setMsg("Install prompt shown. Tap Install."); }
    else setMsg("📲 To install: browser menu (⋮) → Add to Home screen / Install app. If you have the APK, you can use that too.");
  };
  // Never back up or restore PIN/lock secrets (admin PIN, app-lock PIN, any *pin* key).
  const isSecretKey = (k: string) => /pin|lock/i.test(k);
  const backupSettings = () => {
    const out: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (k.startsWith("rockchat-") && !isSecretKey(k)) out[k] = localStorage.getItem(k) || "";
    }
    const blob = new Blob([JSON.stringify({ app: "ROCK CHAT", version: "2.8.0", settings: out }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rockchat-settings-backup.json";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg("💾 Settings backup downloaded. The PIN is not in it, so it is safe.");
  };
  const restoreSettings = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { settings?: Record<string, string> };
      if (!j.settings) throw new Error("bad");
      Object.entries(j.settings).forEach(([k, v]) => {
        if (k.startsWith("rockchat-") && !isSecretKey(k) && typeof v === "string") localStorage.setItem(k, v);
      });
      setMsg("✅ Settings restored. Reopening the app…"); setTimeout(() => location.reload(), 900);
    } catch { setMsg("This file is not valid. Choose a ROCK CHAT backup file."); }
  };
  const checkStorage = async () => {
    try {
      const est = await navigator.storage?.estimate?.();
      const mb = est?.usage ? (est.usage / 1048576).toFixed(1) : "?";
      setStorageInfo(`ROCK CHAT uses about ${mb} MB on this phone.`);
    } catch { setStorageInfo("This browser does not provide storage information."); }
  };
  const clearCache = async () => {
    try {
      if ("caches" in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
      setMsg("🧹 Old cache cleared. Login and settings are kept. Reopen the app to get the new version.");
    } catch { setMsg("Could not clear the cache, try again."); }
  };

  if (locked) return (
    <div className="rock-lock" role="dialog" aria-label="App Lock">
      <div className="rock-lock-card">
        <div className="rock-lock-logo">R</div>
        <h2>ROCK CHAT Lock</h2><p>Enter your PIN</p>
        <input aria-label="App Lock PIN" inputMode="numeric" type="password" value={pin} maxLength={8}
          onChange={e => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={e => e.key === "Enter" && unlock()} placeholder="••••" />
        <button className="profile-btn profile-btn-primary" onClick={unlock}>Unlock</button>
        {msg && <p role="status">{msg}</p>}
      </div>
    </div>
  );

  if (lockOnly) return null;
  return (
    <section className="profile-section rock-extras">
      <h3>New options</h3>
      {msg && <p className="rock-extras-msg" role="status">{msg}</p>}

      <h4>♿ Easy Mode</h4>
      <p className="profile-note">Bigger text, bigger buttons, clearer layout. Easy for older users and first-time users.</p>
      <button className="profile-btn profile-btn-primary" aria-pressed={easy} onClick={() => {
        const v = !easy; setEasy(v); localStorage.setItem("rockchat-easy-mode", v ? "1" : "0");
        document.documentElement.dataset.easy = v ? "1" : "";
        setMsg(v ? "♿ Easy Mode ON — text and buttons are bigger." : "Easy Mode OFF.");
      }}>{easy ? "Turn Easy Mode OFF" : "♿ Turn Easy Mode ON"}</button>
      <ol className="rock-help">
        <li>💬 <strong>Chats</strong> — tap a friend to send a message</li>
        <li>👥 <strong>Contacts</strong> — find new people</li>
        <li>⭕ <strong>Story</strong> — post a photo or text</li>
        <li>🤖 <strong>ROCK AI</strong> — ask anything, in any language</li>
        <li>📞 Open a chat and use the phone button at the top — voice/video call</li>
      </ol>

      <h4>🎨 Theme Store</h4>
      <div className="rock-theme-grid">
        {THEMES.map(t => (
          <button key={t.name} type="button" className="rock-theme-card" onClick={() => applyTheme(t.accent, t.mode, t.name)}>
            <span className="rock-theme-swatch" style={{ background: `linear-gradient(145deg, ${t.accent}, #2979ff)` }} />
            <strong>{t.name}</strong><small>{t.mode}</small>
          </button>
        ))}
      </div>

      <h4>🔐 App Lock PIN</h4>
      <p className="profile-note">{hasPin ? "App Lock is ON. Enter a new PIN to change it, or tap Remove." : "Set a 4–8 digit PIN to be asked when the app opens. The PIN stays only on this phone, stored as a hash."}</p>
      <span className="rock-inline">
        <input aria-label="Set App Lock PIN" inputMode="numeric" type="password" value={pin} maxLength={8} placeholder="4–8 digit PIN"
          onChange={e => setPin(e.target.value.replace(/\D/g, ""))} />
        <button className="profile-btn" onClick={savePin}>Set PIN</button>
        {hasPin && <button className="profile-btn" onClick={() => { localStorage.removeItem("rockchat-app-lock"); setHasPin(false); setMsg("App Lock removed."); }}>Remove</button>}
        {hasPin && <button className="profile-btn" onClick={() => { sessionStorage.removeItem("rockchat-unlocked"); setLocked(true); }}>Lock now</button>}
      </span>

      <h4>📷 Profile QR</h4>
      <span className="rock-inline">
        <input aria-label="Username for QR" value={qrName} onChange={e => setQrName(e.target.value)} placeholder="@username" maxLength={30} />
        {qrData && <button className="profile-btn" onClick={() => navigator.clipboard?.writeText(qrData).then(() => setMsg("Profile link copied."))}>Link copy</button>}
      </span>
      {qrData
        ? <div className="rock-qr"><img alt={`Profile QR @${qrName}`} width={180} height={180}
            src={`https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=${encodeURIComponent(qrData)}`} />
            <small>Scanning opens the @{qrName.replace(/^@/, "")} profile link</small></div>
        : <p className="profile-note">Set a username and your QR will appear here.</p>}

      <h4>⏰ Message Reminder</h4>
      <span className="rock-inline">
        <input aria-label="Reminder text" value={remText} onChange={e => setRemText(e.target.value)} placeholder="Write the reminder" maxLength={200} />
        <input aria-label="Reminder minutes" type="number" min={1} max={10080} value={remMins}
          onChange={e => setRemMins(Number(e.target.value) || 10)} style={{ width: 90 }} />
        <button className="profile-btn" onClick={addReminder}>Remind me in minutes</button>
      </span>
      {reminders.map(r => (
        <p key={r.id} className="rock-reminder">⏰ {r.text} · {new Date(r.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
          <button className="profile-btn" onClick={() => { const l = reminders.filter(x => x.id !== r.id); localStorage.setItem("rockchat-reminders", JSON.stringify(l)); setReminders(l); }}>Delete</button></p>
      ))}

      <h4>🧰 Rock Tools</h4>
      <p className="profile-note">{online ? "🟢 Online" : "🔴 Offline — messages will send when internet returns"}{conn ? ` · ${conn}` : ""}</p>
      <span className="rock-inline">
        <button className="profile-btn profile-btn-primary" onClick={installApp}>📲 Install app</button>
        <button className="profile-btn" onClick={shareApp}>📤 Share with a friend</button>
      </span>

      <h4>Notes &amp; To-do</h4>
      <p className="profile-note">Private notes are kept only on this phone. No one else can see them.</p>
      <span className="rock-inline">
        <input aria-label="New note" value={noteText} onChange={e => setNoteText(e.target.value)} maxLength={300}
          placeholder="Write a note…" onKeyDown={e => e.key === "Enter" && addNote()} />
        <button className="profile-btn" onClick={addNote}>Add</button>
      </span>
      {notes.map(n => (
        <p key={n.id} className="rock-reminder">
          <button className="profile-btn" aria-pressed={n.done} onClick={() => saveNotes(notes.map(x => x.id === n.id ? { ...x, done: !x.done } : x))}>{n.done ? "✅" : "⬜"}</button>
          <span style={{ textDecoration: n.done ? "line-through" : "none" }}>{n.text}</span>
          <button className="profile-btn" onClick={() => saveNotes(notes.filter(x => x.id !== n.id))}>Delete</button>
        </p>
      ))}

      <h4>Text size</h4>
      <span className="rock-inline">
        {[90, 100, 110, 120, 130].map(v => (
          <button key={v} className="profile-btn" aria-pressed={textSize === v} onClick={() => {
            setTextSize(v); localStorage.setItem("rockchat-text-size", String(v));
            document.documentElement.style.fontSize = v + "%"; setMsg(`Text size set to ${v}%.`);
          }}>{v}%</button>
        ))}
      </span>

      <h4>⚡ Lite Mode</h4>
      <p className="profile-note">Reduces animation and blur so it runs faster on older phones. Nothing is lost.</p>
      <button className="profile-btn" aria-pressed={lite} onClick={() => {
        const v = !lite; setLite(v); localStorage.setItem("rockchat-lite-mode", v ? "1" : "0"); applyLite(v);
        setMsg(v ? "⚡ Lite Mode ON — the app will be faster." : "Lite Mode OFF.");
      }}>{lite ? "Turn Lite Mode OFF" : "⚡ Turn Lite Mode ON"}</button>

      <h4>💾 Settings Backup</h4>
      <p className="profile-note">Keep theme, Easy Mode, notes and reminders in one file. Restore on a new phone. The PIN is not in the backup.</p>
      <span className="rock-inline">
        <button className="profile-btn" onClick={backupSettings}>Backup download</button>
        <button className="profile-btn" onClick={() => restoreRef.current?.click()}>Backup restore</button>
        <input ref={restoreRef} type="file" accept="application/json,.json" hidden aria-label="Restore backup file"
          onChange={e => { const f = e.target.files?.[0]; if (f) restoreSettings(f); e.target.value = ""; }} />
      </span>

      <h4>🧹 Storage</h4>
      {storageInfo && <p className="profile-note">{storageInfo}</p>}
      <span className="rock-inline">
        <button className="profile-btn" onClick={checkStorage}>Check storage</button>
        <button className="profile-btn" onClick={clearCache}>Clear old cache</button>
      </span>
    </section>
  );
}
