"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Send, ShieldCheck, LogOut, Info, Settings, Users, Search, Trash2, Ban, X } from "lucide-react";
import { onAuthStateChanged, signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, updateProfile, type User } from "firebase/auth";
import { addDoc, arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, type Timestamp } from "firebase/firestore";
import { auth, db, firebaseConfigured, googleProvider, missingConfig } from "../lib/firebase";
type Msg = { id: string; text: string; senderId: string; senderName?: string; createdAt?: Timestamp | null };
type Profile = { uid: string; displayName?: string; email?: string; photoURL?: string; bio?: string; blocked?: string[] };
type Room = { id: string; title: string };
export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!firebaseConfigured);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState(""); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [profiles, setProfiles] = useState<Profile[]>([]); const [myProfile, setMyProfile] = useState<Profile | null>(null);
  const [room, setRoom] = useState<Room>({ id: "lobby", title: "ROCK CHAT Lobby" });
  const [panel, setPanel] = useState<"chats" | "contacts" | "settings">("chats");
  const [search, setSearch] = useState("");
  const [formName, setFormName] = useState(""); const [formPhoto, setFormPhoto] = useState(""); const [formBio, setFormBio] = useState(""); const [showEmail, setShowEmail] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const blocked = useMemo(() => new Set(myProfile?.blocked || []), [myProfile]);
  useEffect(() => { if (!auth) return; return onAuthStateChanged(auth, u => { setUser(u); setReady(true); }); }, []);
  useEffect(() => {
    if (!db || !user) return;
    const ref = doc(db, "users", user.uid);
    getDoc(ref).then(async snap => { if (!snap.exists()) await setDoc(ref, { displayName: user.displayName || user.email?.split("@")[0] || "ROCK CHAT user", photoURL: user.photoURL || "", bio: "", blocked: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); }).catch(e => setError(e instanceof Error ? e.message : "Profile failed"));
    return onSnapshot(ref, s => { const p = { uid: user.uid, ...(s.data() || {}) } as Profile; setMyProfile(p); setFormName(p.displayName || ""); setFormPhoto(p.photoURL || ""); setFormBio(p.bio || ""); setShowEmail(!!p.email); }, e => setError(e.message));
  }, [user]);
  useEffect(() => {
    if (!db || !user) { setProfiles([]); return; }
    return onSnapshot(query(collection(db, "users"), limit(100)), s => setProfiles(s.docs.map(d => ({ uid: d.id, ...d.data() } as Profile)).filter(p => p.uid !== user.uid)), e => setError(e.message));
  }, [user]);
  useEffect(() => {
    if (!db || !user) { setMsgs([]); return; }
    const q = query(collection(db, "rooms", room.id, "messages"), orderBy("createdAt", "asc"), limit(200));
    return onSnapshot(q, s => setMsgs(s.docs.map(d => ({ id: d.id, ...d.data() } as Msg))), e => setError(e.message));
  }, [user, room.id]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, panel]);
  async function googleLogin() { if (!auth) return; setError(""); try { await signInWithPopup(auth, googleProvider); } catch (e) { setError(e instanceof Error ? e.message : "Login failed"); } }
  async function emailAuth() {
    if (!auth) return; setError("");
    try {
      if (mode === "signup") { const cred = await createUserWithEmailAndPassword(auth, email.trim(), password); if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() }); }
      else await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) { setError(e instanceof Error ? e.message : "Email login failed"); }
  }
  async function resetPassword() {
    if (!auth || !email.trim()) { setError("Enter your email first, then tap Forgot password."); return; }
    try { await sendPasswordResetEmail(auth, email.trim()); setNotice("Password reset email sent."); } catch (e) { setError(e instanceof Error ? e.message : "Reset failed"); }
  }
  async function send() {
    const t = text.trim(); if (!t || !db || !user) return; setText("");
    try { await addDoc(collection(db, "rooms", room.id, "messages"), { text: t.slice(0, 2000), senderId: user.uid, senderName: myProfile?.displayName || user.displayName || "ROCK CHAT user", senderPhoto: myProfile?.photoURL || user.photoURL || "", createdAt: serverTimestamp() }); }
    catch (e) { setError(e instanceof Error ? e.message : "Send failed"); setText(t); }
  }
  async function startDm(p: Profile) {
    if (!db || !user) return;
    if (blocked.has(p.uid)) { setError("You blocked this user. Unblock in Settings to message."); return; }
    const id = [user.uid, p.uid].sort().join("_");
    try { await setDoc(doc(db, "rooms", id), { type: "dm", members: [user.uid, p.uid], createdAt: serverTimestamp() }, { merge: true }); setRoom({ id, title: p.displayName || "Direct message" }); setPanel("chats"); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not open DM"); }
  }
  async function saveSettings() {
    if (!db || !user || !auth?.currentUser) return; setError("");
    try {
      await updateProfile(auth.currentUser, { displayName: formName.trim() || null, photoURL: formPhoto.trim() || null });
      await updateDoc(doc(db, "users", user.uid), { displayName: formName.trim().slice(0, 80), photoURL: formPhoto.trim().slice(0, 500), bio: formBio.trim().slice(0, 300), ...(showEmail && user.email ? { email: user.email } : { email: deleteField() }), updatedAt: serverTimestamp() });
      setNotice("Settings saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
  }
  async function toggleBlock(uid: string, block: boolean) {
    if (!db || !user) return;
    try { await updateDoc(doc(db, "users", user.uid), { blocked: block ? arrayUnion(uid) : arrayRemove(uid), updatedAt: serverTimestamp() }); }
    catch (e) { setError(e instanceof Error ? e.message : "Block failed"); }
  }
  async function deleteOwn(m: Msg) {
    if (!db || !user || m.senderId !== user.uid) return;
    try { await deleteDoc(doc(db, "rooms", room.id, "messages", m.id)); } catch (e) { setError(e instanceof Error ? e.message : "Delete failed"); }
  }
  if (!firebaseConfigured) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr" }}><div style={{ maxWidth: 560, padding: 32 }}><div className="brand-mark"><span>R</span></div><h1>ROCK CHAT setup needed</h1><p style={{ color: "var(--muted)", lineHeight: 1.7 }}>Firebase is not connected yet. Add the Firebase Web App config in Vercel Environment Variables, enable Google + Email/Password in Firebase Authentication, publish firestore.rules, then redeploy.</p><p style={{ color: "var(--muted)" }}>Missing: {missingConfig.join(", ")}</p></div></main>;
  if (!ready) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr" }}>Loading ROCK CHAT…</main>;
  if (!user) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr" }}>
    <div style={{ maxWidth: 460, width: "100%", padding: 32, textAlign: "center" }}>
      <div className="brand-mark" style={{ margin: "0 auto 20px" }}><span>R</span></div>
      <h1>ROCK CHAT</h1><p style={{ color: "var(--muted)", lineHeight: 1.7 }}>Sign in with Google or Email to use real-time messaging.</p>
      {error && <p role="alert" style={{ color: "#ff9a9a" }}>{error}</p>}{notice && <p role="status" style={{ color: "#9fe8b1" }}>{notice}</p>}
      <button className="send-btn" style={{ width: "auto", padding: "0 22px", height: 48, fontWeight: 800 }} onClick={googleLogin}>Continue with Google</button>
      <div style={{ margin: "22px 0", color: "var(--muted)" }}>or email</div>
      <div style={{ display: "grid", gap: 10, textAlign: "left" }}>
        {mode === "signup" && <input aria-label="Display name" placeholder="Display name" value={name} onChange={e => setName(e.target.value)} />}
        <input aria-label="Email" type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        <input aria-label="Password" type="password" placeholder="Password (6+ characters)" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => { if (e.key === "Enter") emailAuth(); }} />
        <button className="send-btn" style={{ width: "auto", height: 46, fontWeight: 800 }} onClick={emailAuth}>{mode === "signup" ? "Create account" : "Sign in with Email"}</button>
        <button onClick={() => setMode(mode === "signup" ? "login" : "signup")}>{mode === "signup" ? "Already have an account? Sign in" : "New here? Create account"}</button>
        {mode === "login" && <button onClick={resetPassword}>Forgot password?</button>}
      </div></div></main>;
  const visibleProfiles = profiles.filter(p => `${p.displayName || ""} ${p.email || ""}`.toLowerCase().includes(search.toLowerCase()));
  const visibleMsgs = msgs.filter(m => !blocked.has(m.senderId));
  return <main className="app-shell" style={{ gridTemplateColumns: "76px 1fr" }}>
    <aside className="rail"><a className="brand-mark" href="#"><span>R</span></a>
      <button className={`rail-btn ${panel === "chats" ? "selected" : ""}`} aria-label="Chats" onClick={() => setPanel("chats")}><MessageCircle /></button>
      <button className={`rail-btn ${panel === "contacts" ? "selected" : ""}`} aria-label="Contacts" onClick={() => setPanel("contacts")}><Users /></button>
      <button className={`rail-btn ${panel === "settings" ? "selected" : ""}`} aria-label="Settings" onClick={() => setPanel("settings")}><Settings /></button>
      <div className="rail-spacer" />
      <button className="rail-btn" aria-label="Sign out" onClick={() => auth && signOut(auth)}><LogOut /></button>
      <div className="mini-avatar">{(myProfile?.displayName || user.displayName || "R").slice(0, 2).toUpperCase()}</div></aside>
    {panel === "contacts" && <section className="conversation-panel">
      <header className="conversation-header"><div className="contact-heading"><strong>Contacts</strong><span>Tap a person to start a direct message</span></div></header>
      <div style={{ padding: 16, display: "grid", gap: 10 }}>
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search contacts" /></div>
        <button className="conversation" onClick={() => { setRoom({ id: "lobby", title: "ROCK CHAT Lobby" }); setPanel("chats"); }}><span className="avatar blue">RC</span><span className="conversation-copy"><strong>ROCK CHAT Lobby</strong><span>Everyone signed in</span></span></button>
        {visibleProfiles.length === 0 && <div className="empty-search">No other users yet. Ask a friend to sign in once, then they will appear here.</div>}
        {visibleProfiles.map(p => <div key={p.uid} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className="conversation" style={{ flex: 1 }} onClick={() => startDm(p)}><span className="avatar lavender">{(p.displayName || "U").slice(0, 2).toUpperCase()}</span><span className="conversation-copy"><strong>{p.displayName || "ROCK CHAT user"}</strong><span>{p.bio || p.email || "Tap to message"}</span></span></button>
          <button aria-label={blocked.has(p.uid) ? "Unblock" : "Block"} onClick={() => toggleBlock(p.uid, !blocked.has(p.uid))}><Ban size={17} />{blocked.has(p.uid) ? " Unblock" : ""}</button>
        </div>)}
      </div></section>}
    {panel === "settings" && <section className="conversation-panel">
      <header className="conversation-header"><div className="contact-heading"><strong>Settings &amp; Privacy</strong><span>{user.email}</span></div></header>
      <div style={{ padding: 16, display: "grid", gap: 12, maxWidth: 560 }}>
        <label>Display name<input aria-label="Display name" value={formName} onChange={e => setFormName(e.target.value)} maxLength={80} /></label>
        <label>Photo URL<input aria-label="Photo URL" value={formPhoto} onChange={e => setFormPhoto(e.target.value)} placeholder="https://…" /></label>
        <label>Bio<input aria-label="Bio" value={formBio} onChange={e => setFormBio(e.target.value)} maxLength={300} /></label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={showEmail} onChange={e => setShowEmail(e.target.checked)} /> Show my email in Contacts</label>
        <button className="send-btn" style={{ width: "auto", height: 44, fontWeight: 800 }} onClick={saveSettings}>Save settings</button>
        <h3>Blocked users</h3>
        {(myProfile?.blocked || []).length === 0 && <p style={{ color: "var(--muted)" }}>No one blocked.</p>}
        {(myProfile?.blocked || []).map(uid => { const p = profiles.find(x => x.uid === uid); return <div key={uid} style={{ display: "flex", justifyContent: "space-between" }}><span>{p?.displayName || uid}</span><button onClick={() => toggleBlock(uid, false)}>Unblock</button></div>; })}
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Blocked users&apos; messages are hidden for you. Delete your own messages with the trash button. Messages are not end-to-end encrypted.</p>
      </div></section>}
    {panel === "chats" && <section className="conversation-panel">
      <header className="conversation-header"><span className="avatar small blue">RC<i /></span>
        <div className="contact-heading"><strong>{room.title}</strong><span>Real-time · signed in as {myProfile?.displayName || user.displayName || user.email}</span></div>
        {room.id !== "lobby" && <button aria-label="Back to lobby" onClick={() => setRoom({ id: "lobby", title: "ROCK CHAT Lobby" })}><X size={17} /> Lobby</button>}
      </header>
      <div className="message-area"><div className="encryption-note"><ShieldCheck size={14} /> Authenticated Firestore room. Not end-to-end encrypted.</div>
        {visibleMsgs.length === 0 && <div className="empty-search">No messages yet. Send the first one.</div>}
        {visibleMsgs.map(m => <div key={m.id} className={`message-row ${m.senderId === user.uid ? "mine" : ""}`}>
          <div className="bubble-wrap">{m.senderId !== user.uid && <div className="message-meta">{m.senderName || "User"}</div>}
            <div className="bubble">{m.text}</div>
            <div className="message-meta"><time>{m.createdAt?.toDate().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) || "Sending…"}</time>
              {m.senderId === user.uid && <button aria-label="Delete my message" title="Delete my message" onClick={() => deleteOwn(m)}><Trash2 size={13} /></button>}</div></div></div>)}
        <div ref={endRef} /></div>
      <div className="composer-wrap"><div className="composer">
        <input value={text} maxLength={2000} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") send(); }} placeholder="Write a message..." aria-label="Write a message" />
        <button className="send-btn" onClick={send} aria-label="Send message"><Send size={17} /></button></div>
        <div className="composer-hint"><span>Enter to send</span><span>Firestore real-time</span></div></div>
    </section>}
    {error && <div className="toast" role="alert"><Info size={15} />{error}<button onClick={() => setError("")}>×</button></div>}
    {notice && <div className="toast" role="status"><Info size={15} />{notice}<button onClick={() => setNotice("")}>×</button></div>}
  </main>;
}
