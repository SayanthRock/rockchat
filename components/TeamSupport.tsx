"use client";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { addDoc, collection, doc, limit, limitToLast, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import { LifeBuoy, Send } from "lucide-react";

type SMsg = { id: string; senderId: string; senderName?: string; text: string; fromAdmin?: boolean; createdAt?: Timestamp | null };
type Thread = { id: string; name?: string; username?: string; lastText?: string; lastAt?: Timestamp | null };

const FAQ: [string, string][] = [
  [" Account", "Account: Google ഉപയോഗിച്ച് login ചെയ്യൂ. പേര്/@username Settings → Edit profile-ൽ മാറ്റാം. / Login with Google; edit name/@username in Settings."],
  [" Calls", "Call: ആളുടെ chat തുറന്ന് മുകളിലെ Voice/Video button തൊടൂ. Camera/mic permission Allow ചെയ്യൂ. / Open a chat, tap Voice/Video, allow camera/mic."],
  [" Story", "Story: Story page-ൽ photo/text post ചെയ്യൂ. നിങ്ങളുടെ story തുറന്നാൽ  കണ്ടവർ button-ൽ ആര് കണ്ടു എന്ന് കാണാം. / Post in Story; open your story to see viewers."],
  [" Report / Photo leak", "തെറ്റായ message/photo: message-ന്റെ ⋯ menu →  Report. Photo leak ആണെങ്കിൽ ആ reason തിരഞ്ഞെടുക്കൂ, Admin എല്ലായിടത്തും delete ചെയ്യും. / Use ⋯ → Report; choose Photo leak and admin deletes it everywhere in the app."],
  [" Download app", "App: Settings-ൽ  Download app button ഉണ്ട്, അല്ലെങ്കിൽ /rockchat.apk. Install ചെയ്യുമ്പോൾ phone 'Allow' ചോദിക്കും. / Download from Settings; allow install on your phone."],
];

export default function TeamSupport({ user, myName, admin = false }: { user: User; myName: string; admin?: boolean }) {
  const [msgs, setMsgs] = useState<SMsg[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [openUid, setOpenUid] = useState<string>("");
  const [text, setText] = useState("");
  const [faq, setFaq] = useState("");
  const [err, setErr] = useState(""); const [sending, setSending] = useState(false);
  const threadUid = admin ? openUid : user.uid;

  useEffect(() => {
    if (!db || !admin) return;
    return onSnapshot(query(collection(db, "supportThreads"), orderBy("lastAt", "desc"), limit(50)),
      s => setThreads(s.docs.map(d => ({ id: d.id, ...(d.data() as object) } as Thread))), () => {});
  }, [admin]);

  useEffect(() => {
    if (!db || !threadUid) { setMsgs([]); return; }
    return onSnapshot(query(collection(db, "supportThreads", threadUid, "messages"), orderBy("createdAt", "asc"), limitToLast(100)),
      s => setMsgs(s.docs.map(d => ({ id: d.id, ...(d.data() as object) } as SMsg))),
      () => setErr("Support load ആയില്ല, വീണ്ടും ശ്രമിക്കൂ / Could not load, try again"));
  }, [threadUid]);

  async function send() {
    const t = text.trim().slice(0, 1000);
    if (!db || !t || !threadUid || sending) return; setSending(true);
    try {
      await setDoc(doc(db, "supportThreads", threadUid), { uid: threadUid, name: admin ? (threads.find(x => x.id === threadUid)?.name || "User") : myName, lastText: t.slice(0, 120), lastAt: serverTimestamp() }, { merge: true });
      await addDoc(collection(db, "supportThreads", threadUid, "messages"), { senderId: user.uid, senderName: admin ? "Team Support" : myName, text: t, fromAdmin: admin, createdAt: serverTimestamp() });
      setText(""); setErr("");
    } catch { setErr("അയയ്ക്കാൻ പറ്റിയില്ല, വീണ്ടും ശ്രമിക്കൂ / Could not send, try again"); } finally { setSending(false); }
  }

  if (admin && !openUid) return (
 <div style={{ display: "grid", gap: 6 }}>
 <strong><LifeBuoy size={16} /> Team Support inbox ({threads.length})</strong>
      {threads.length === 0 && <span style={{ color: "var(--muted)", fontSize: 13 }}>ഇതുവരെ support message ഇല്ല. / No support messages yet.</span>}
      {threads.map(th => <button key={th.id} type="button" className="profile-btn" style={{ minHeight: 44, textAlign: "left" }} onClick={() => setOpenUid(th.id)}> {th.name || th.id.slice(0, 8)} — {(th.lastText || "").slice(0, 60)}</button>)}
 </div>
  );

  return (
 <section className="conversation-panel support-panel">
 <header className="support-head"><span className="support-head-icon" aria-hidden="true"><LifeBuoy size={20} /></span><div className="contact-heading"><strong>Team Support</strong><span>Admin reply ചെയ്യും / Admin will reply</span></div>
        {admin && <button type="button" className="profile-btn support-inbox-btn" onClick={() => setOpenUid("")}>← Inbox</button>}</header>
 <div className="support-scroll">
        {!admin && <div className="support-welcome"> <strong>സ്വാഗതം / Welcome!</strong><span>Chat, call, story, ROCK AI — എല്ലാം free ആണ് / everything is free. തെറ്റായ message/photo കണ്ടാൽ Report ചെയ്യൂ / Report bad messages or photos. താഴെ Admin-ന് message അയക്കൂ / Message the admin below.</span></div>}
        {!admin && <div className="support-faq">{FAQ.map(([label, ans]) => <button key={label} type="button" className="support-chip" onClick={() => setFaq(ans)}>{label}</button>)}</div>}
        {faq && <div className="support-welcome">{faq}</div>}
        {msgs.map(m => <div key={m.id} data-user-content className={m.senderId === user.uid ? "support-msg mine" : "support-msg"}>
 <small>{m.fromAdmin ? " Team Support" : (m.senderName || "You")}</small>{m.text}</div>)}
        {err && <p role="alert" className="support-err">{err}</p>}
 </div>
 <div className="support-composer">
 <label className="support-composer-label" htmlFor="support-admin-input"> Admin-ന് message അയക്കൂ / Message admin</label>
 <div className="support-composer-row">
 <input id="support-admin-input" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void send(); }} placeholder="Admin-ന് എഴുതൂ… / Write to admin…" aria-label="Message admin / Admin-ന് message അയക്കൂ" maxLength={1000} />
 <button type="button" className="profile-btn profile-btn-primary support-send" disabled={!text.trim() || sending} onClick={() => void send()}><Send size={15} /> അയയ്ക്കൂ / Send</button>
 </div>
 </div>
 </section>
  );
}
