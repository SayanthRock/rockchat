"use client";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { collection, doc, limit, limitToLast, onSnapshot, orderBy, query, serverTimestamp, Timestamp, writeBatch } from "firebase/firestore";
import { db } from "../lib/firebase";
import { Aperture, ArrowLeft, Download, Flag, Inbox, LifeBuoy, Mail, Phone, Send, ShieldCheck, User as UserIcon } from "lucide-react";

type SMsg = { id: string; senderId: string; senderName?: string; text: string; fromAdmin?: boolean; createdAt?: Timestamp | null };
type Thread = { id: string; name?: string; username?: string; lastText?: string; lastAt?: Timestamp | null };

const FAQ: { label: string; Icon: typeof UserIcon; answerMl: string; answerEn: string }[] = [
  {
    label: "Account",
    Icon: UserIcon,
    answerMl: "Account: Google ഉപയോഗിച്ച് login ചെയ്യൂ. പേര്/@username Settings → Edit profile-ൽ മാറ്റാം.",
    answerEn: "Login with Google, then edit your name and @username in Settings → Edit profile.",
  },
  {
    label: "Calls",
    Icon: Phone,
    answerMl: "Call: ആളുടെ chat തുറന്ന് മുകളിലെ Voice/Video button തൊടൂ. Camera/mic permission Allow ചെയ്യൂ.",
    answerEn: "Open a chat, tap Voice or Video at the top, and allow camera/mic permissions.",
  },
  {
    label: "Story",
    Icon: Aperture,
    answerMl: "Story: Story page-ൽ photo/text post ചെയ്യൂ. നിങ്ങളുടെ story തുറന്നാൽ കണ്ടവർ button-ൽ ആര് കണ്ടു എന്ന് കാണാം.",
    answerEn: "Post a photo or text on the Story page. Open your story to see who viewed it.",
  },
  {
    label: "Report / Photo leak",
    Icon: Flag,
    answerMl: "തെറ്റായ message/photo: message-ന്റെ options menu → Report. Photo leak ആണെങ്കിൽ ആ reason തിരഞ്ഞെടുക്കൂ, Admin എല്ലായിടത്തും delete ചെയ്യും.",
    answerEn: "Open the message options menu → Report. Choose Photo leak and admin will delete it everywhere in the app.",
  },
  {
    label: "Download app",
    Icon: Download,
    answerMl: "App: Settings-ൽ Download app button ഉണ്ട്, അല്ലെങ്കിൽ /rockchat.apk. Install ചെയ്യുമ്പോൾ phone 'Allow' ചോദിക്കും.",
    answerEn: "Use Download app in Settings, or get /rockchat.apk. Allow installation when prompted on your phone.",
  },
];

export default function TeamSupport({ user, myName, admin = false, lang = "en" }: { user: User; myName: string; admin?: boolean; lang?: string }) {
  const isMl = lang === "ml";
  const [msgs, setMsgs] = useState<SMsg[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [openUid, setOpenUid] = useState<string>("");
  const [text, setText] = useState("");
  const [faq, setFaq] = useState("");
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);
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
      () => setErr(isMl ? "Support load ആയില്ല, വീണ്ടും ശ്രമിക്കൂ" : "Could not load support, try again."));
  }, [threadUid, isMl]);

  async function send() {
    const t = text.trim().slice(0, 1000);
    if (!db || !t || !threadUid || sending) return;
    setSending(true);
    try {
      // Rules only accept fromAdmin=true in someone else's thread, so an
      // admin writing in their own thread must send as a normal user.
      const fromAdmin = admin && threadUid !== user.uid;
      // One batch: if the message write fails, the inbox preview must
      // not show text that was never sent.
      const batch = writeBatch(db);
      batch.set(doc(db, "supportThreads", threadUid), { uid: threadUid, name: (fromAdmin ? (threads.find(x => x.id === threadUid)?.name || "User") : myName).slice(0, 80), lastText: t.slice(0, 120), lastAt: serverTimestamp() }, { merge: true });
      batch.set(doc(collection(db, "supportThreads", threadUid, "messages")), { senderId: user.uid, senderName: (fromAdmin ? "Team Support" : myName).slice(0, 80), text: t, fromAdmin, createdAt: serverTimestamp() });
      await batch.commit();
      setText(""); setErr("");
    } catch { setErr(isMl ? "അയയ്ക്കാൻ പറ്റിയില്ല, വീണ്ടും ശ്രമിക്കൂ" : "Could not send, try again."); } finally { setSending(false); }
  }

  if (admin && !openUid) return (
    <div style={{ display: "grid", gap: 6 }}>
      <strong className="inline-icon"><Inbox size={16} aria-hidden="true" /> Team Support inbox ({threads.length})</strong>
      {threads.length === 0 && <span style={{ color: "var(--muted)", fontSize: 13 }}>{isMl ? "ഇതുവരെ support message ഇല്ല." : "No support messages yet."}</span>}
      {threads.map(th => (
        <button key={th.id} type="button" className="profile-btn" style={{ minHeight: 44, textAlign: "left", justifyContent: "flex-start" }} onClick={() => setOpenUid(th.id)}>
          <UserIcon size={15} aria-hidden="true" />
          <span>{th.name || th.id.slice(0, 8)} — {(th.lastText || "").slice(0, 60)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <section className="conversation-panel support-panel">
      <header className="support-head">
        <span className="support-head-icon" aria-hidden="true"><LifeBuoy size={19} /></span>
        <div className="contact-heading">
          <strong>Team Support</strong>
          <span>{isMl ? "Admin reply ചെയ്യും" : "Admin will reply"}</span>
        </div>
        {admin && (
          <button type="button" className="profile-btn support-inbox-btn" onClick={() => setOpenUid("")}>
            <ArrowLeft size={15} aria-hidden="true" /> Inbox
          </button>
        )}
      </header>
      <div className="support-scroll">
        {!admin && (
          <div className="support-welcome">
            <strong className="inline-icon"><ShieldCheck size={15} aria-hidden="true" /> {isMl ? "സ്വാഗതം!" : "Welcome!"}</strong>
            <span>{isMl ? "Chat, call, story, ROCK AI — എല്ലാം free ആണ്. തെറ്റായ message/photo കണ്ടാൽ Report ചെയ്യൂ. താഴെ Admin-ന് message അയക്കൂ." : "Chat, calls, stories, and ROCK AI are all free. Report bad messages or photos. Message the admin below."}</span>
          </div>
        )}
        {!admin && (
          <div className="support-faq">
            {FAQ.map(({ label, Icon, answerMl, answerEn }) => (
              <button key={label} type="button" className="support-chip" onClick={() => setFaq(isMl ? answerMl : answerEn)}>
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
        {faq && <div className="support-welcome">{faq}</div>}
        {msgs.map(m => (
          <div key={m.id} data-user-content className={m.senderId === user.uid ? "support-msg mine" : "support-msg"}>
            <small className="inline-icon">
              {m.fromAdmin && <LifeBuoy size={12} aria-hidden="true" />}
              <span>{m.fromAdmin ? "Team Support" : (m.senderName || "You")}</span>
            </small>
            {m.text}
          </div>
        ))}
        {err && <p role="alert" className="support-err">{err}</p>}
      </div>
      <div className="support-composer">
        <label className="support-composer-label inline-icon" htmlFor="support-admin-input">
          <Mail size={14} aria-hidden="true" />
          <span>{isMl ? "Admin-ന് message അയക്കൂ" : "Message admin"}</span>
        </label>
        <div className="support-composer-row">
          <input id="support-admin-input" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void send(); }} placeholder={isMl ? "Admin-ന് എഴുതൂ…" : "Write to admin…"} aria-label={isMl ? "Admin-ന് message അയക്കൂ" : "Message admin"} maxLength={1000} />
          <button type="button" className="profile-btn profile-btn-primary support-send" disabled={!text.trim() || sending} onClick={() => void send()}>
            <Send size={15} aria-hidden="true" />
            <span>{isMl ? "അയയ്ക്കൂ" : "Send"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
