"use client";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";

type SMsg = { id: string; senderId: string; senderName?: string; text: string; fromAdmin?: boolean; createdAt?: Timestamp | null };
type Thread = { id: string; name?: string; username?: string; lastText?: string; lastAt?: Timestamp | null };

const FAQ: [string, string][] = [
  ["👤 Account", "Account: Google ഉപയോഗിച്ച് login ചെയ്യൂ. പേര്/@username Settings → Edit profile-ൽ മാറ്റാം. / Login with Google; edit name/@username in Settings."],
  ["📞 Calls", "Call: ആളുടെ chat തുറന്ന് മുകളിലെ Voice/Video button തൊടൂ. Camera/mic permission Allow ചെയ്യൂ. / Open a chat, tap Voice/Video, allow camera/mic."],
  ["⭕ Story", "Story: Story page-ൽ photo/text post ചെയ്യൂ. നിങ്ങളുടെ story തുറന്നാൽ 👁️ കണ്ടവർ button-ൽ ആര് കണ്ടു എന്ന് കാണാം. / Post in Story; open your story to see viewers."],
  ["🚨 Report / Photo leak", "തെറ്റായ message/photo: message-ന്റെ ⋯ menu → 🚨 Report. Photo leak ആണെങ്കിൽ ആ reason തിരഞ്ഞെടുക്കൂ, Admin എല്ലായിടത്തും delete ചെയ്യും. / Use ⋯ → Report; choose Photo leak and admin deletes it everywhere in the app."],
  ["⬇️ Download app", "App: Settings-ൽ ⬇️ Download app button ഉണ്ട്, അല്ലെങ്കിൽ /rockchat.apk. Install ചെയ്യുമ്പോൾ phone 'Allow' ചോദിക്കും. / Download from Settings; allow install on your phone."],
];

export default function TeamSupport({ user, myName, admin = false }: { user: User; myName: string; admin?: boolean }) {
  const [msgs, setMsgs] = useState<SMsg[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [openUid, setOpenUid] = useState<string>("");
  const [text, setText] = useState("");
  const [faq, setFaq] = useState("");
  const [err, setErr] = useState("");
  const threadUid = admin ? openUid : user.uid;

  useEffect(() => {
    if (!db || !admin) return;
    return onSnapshot(query(collection(db, "supportThreads"), orderBy("lastAt", "desc"), limit(50)),
      s => setThreads(s.docs.map(d => ({ id: d.id, ...(d.data() as object) } as Thread))), () => {});
  }, [admin]);

  useEffect(() => {
    if (!db || !threadUid) { setMsgs([]); return; }
    return onSnapshot(query(collection(db, "supportThreads", threadUid, "messages"), orderBy("createdAt", "asc"), limit(100)),
      s => setMsgs(s.docs.map(d => ({ id: d.id, ...(d.data() as object) } as SMsg))),
      () => setErr("Support load ആയില്ല — പുതിയ firestore.rules publish ചെയ്യണം. / Publish latest firestore.rules."));
  }, [threadUid]);

  async function send() {
    const t = text.trim().slice(0, 1000);
    if (!db || !t || !threadUid) return;
    try {
      await setDoc(doc(db, "supportThreads", threadUid), { uid: threadUid, name: admin ? (threads.find(x => x.id === threadUid)?.name || "User") : myName, lastText: t.slice(0, 120), lastAt: serverTimestamp() }, { merge: true });
      await addDoc(collection(db, "supportThreads", threadUid, "messages"), { senderId: user.uid, senderName: admin ? "Team Support" : myName, text: t, fromAdmin: admin, createdAt: serverTimestamp() });
      setText(""); setErr("");
    } catch { setErr("അയയ്ക്കാൻ പറ്റിയില്ല — പുതിയ firestore.rules publish ചെയ്യണം. / Could not send; publish latest firestore.rules."); }
  }

  if (admin && !openUid) return (
    <div style={{ display: "grid", gap: 6 }}>
      <strong>🛟 Team Support inbox ({threads.length})</strong>
      {threads.length === 0 && <span style={{ color: "var(--muted)", fontSize: 13 }}>ഇതുവരെ support message ഇല്ല. / No support messages yet.</span>}
      {threads.map(th => <button key={th.id} type="button" className="profile-btn" style={{ minHeight: 44, textAlign: "left" }} onClick={() => setOpenUid(th.id)}>🛟 {th.name || th.id.slice(0, 8)} — {(th.lastText || "").slice(0, 60)}</button>)}
    </div>
  );

  return (
    <section className="conversation-panel" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
      <header className="conversation-header"><div className="contact-heading"><strong>🛟 Team Support</strong><span>സഹായം · Help — Admin reply ചെയ്യും</span></div>
        {admin && <button type="button" className="profile-btn" style={{ minHeight: 40 }} onClick={() => setOpenUid("")}>← Inbox</button>}</header>
      <div style={{ overflowY: "auto", flex: 1, padding: 12, display: "grid", gap: 8, alignContent: "start" }}>
        {!admin && <div className="bubble" style={{ padding: "10px 12px", lineHeight: 1.6, fontSize: 14 }}>👋 <strong>ROCK CHAT-ലേക്ക് സ്വാഗതം! / Welcome!</strong><br />Chat, call, story, ROCK AI — എല്ലാം free. തെറ്റായ message/photo കണ്ടാൽ ⋯ → 🚨 Report ചെയ്യൂ. എന്ത് സഹായം വേണമെങ്കിലും താഴെ എഴുതൂ, Team Support reply ചെയ്യും.</div>}
        {!admin && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{FAQ.map(([label, ans]) => <button key={label} type="button" className="profile-btn" style={{ minHeight: 40, fontSize: 13 }} onClick={() => setFaq(ans)}>{label}</button>)}</div>}
        {faq && <div className="bubble" style={{ padding: "10px 12px", lineHeight: 1.6, fontSize: 14 }}>{faq}</div>}
        {msgs.map(m => <div key={m.id} style={{ justifySelf: m.senderId === user.uid ? "end" : "start", maxWidth: "85%", padding: "8px 12px", borderRadius: 16, background: m.fromAdmin ? "var(--accent)" : "var(--glass-strong, rgba(127,127,127,.18))", color: m.fromAdmin ? "#111" : "inherit", lineHeight: 1.55, fontSize: 14 }}>
          <small style={{ opacity: .75 }}>{m.fromAdmin ? "🛟 Team Support" : (m.senderName || "You")}</small><br />{m.text}</div>)}
        {err && <p role="alert" style={{ color: "#ff9a9a", margin: 0, fontSize: 13 }}>{err}</p>}
      </div>
      <div style={{ display: "flex", gap: 8, padding: 10 }}>
        <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void send(); }} placeholder="സഹായം ചോദിക്കൂ… / Ask for help…" aria-label="Support message" maxLength={1000} style={{ flex: 1, minHeight: 44, minWidth: 0 }} />
        <button type="button" className="profile-btn profile-btn-primary" style={{ minHeight: 44 }} onClick={() => void send()}>അയയ്ക്കൂ · Send</button>
      </div>
    </section>
  );
}
