"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Send, ShieldCheck, LogOut, Info, Settings, Users, Search, Trash2, Ban, X, Paperclip, Bell, Download, FileText, Sparkles } from "lucide-react";
import RockAi from "../components/RockAi";
import { onAuthStateChanged, signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, updateProfile, type User } from "firebase/auth";
import { addDoc, arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, type Timestamp } from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { app, auth, db, storage, firebaseConfigured, firebaseConfig, googleProvider, missingConfig, vapidKey } from "../lib/firebase";
type Attachment = { name: string; url: string; type: string; size: number; path: string };
type Msg = { id: string; text: string; senderId: string; senderName?: string; attachment?: Attachment; createdAt?: Timestamp | null };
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
  const [panel, setPanel] = useState<"chats" | "contacts" | "settings" | "ai">("chats");
  const [search, setSearch] = useState("");
  const [formName, setFormName] = useState(""); const [formPhoto, setFormPhoto] = useState(""); const [formBio, setFormBio] = useState(""); const [showEmail, setShowEmail] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [notifState, setNotifState] = useState("");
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
  useEffect(() => {
    if (!app || !user || !vapidKey || typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    let unsub = () => {};
    import("firebase/messaging").then(async ({ getMessaging, isSupported, onMessage }) => {
      if (!(await isSupported())) return;
      unsub = onMessage(getMessaging(app!), payload => setNotice(payload.notification?.title ? `${payload.notification.title}: ${payload.notification.body || ""}` : "New ROCK CHAT notification"));
    }).catch(() => {});
    return () => unsub();
  }, [user]);
  async function enableNotifications() {
    if (!app || !db || !user) return;
    if (!vapidKey) { setNotifState("Push setup needed: add NEXT_PUBLIC_FIREBASE_VAPID_KEY (Firebase Console > Project settings > Cloud Messaging > Web Push certificates) in Vercel, then redeploy."); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setNotifState("Notifications permission was not granted in this browser."); return; }
      const params = new URLSearchParams(Object.entries(firebaseConfig).filter(([, v]) => !!v) as [string, string][]);
      const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params.toString()}`);
      const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
      if (!(await isSupported())) { setNotifState("Push notifications are not supported in this browser."); return; }
      const token = await getToken(getMessaging(app!), { vapidKey, serviceWorkerRegistration: registration });
      if (!token) { setNotifState("No push token was returned. Check the VAPID key."); return; }
      await updateDoc(doc(db, "users", user.uid), { fcmTokens: arrayUnion(token), updatedAt: serverTimestamp() });
      setNotifState("Push notifications enabled on this device.");
    } catch (e) { setNotifState(e instanceof Error ? e.message : "Could not enable notifications"); }
  }
  async function uploadFile(file: File) {
    if (!storage || !db || !user) return;
    const max = 25 * 1024 * 1024;
    const okType = /^(image\/|video\/|application\/pdf$|text\/plain$|application\/zip$|application\/x-zip-compressed$)/.test(file.type);
    if (!okType) { setError("Only image, video, PDF, text or ZIP files are allowed."); return; }
    if (file.size > max) { setError("File is too large. Maximum size is 25 MB."); return; }
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const path = `uploads/${user.uid}/${Date.now()}-${safe}`;
    setError(""); setUploadPct(0);
    try {
      const task = uploadBytesResumable(ref(storage, path), file, { contentType: file.type });
      await new Promise<void>((resolve, reject) => task.on("state_changed", snap => setUploadPct(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)), reject, () => resolve()));
      const url = await getDownloadURL(task.snapshot.ref);
      await addDoc(collection(db, "rooms", room.id, "messages"), { text: text.trim().slice(0, 2000), senderId: user.uid, senderName: myProfile?.displayName || user.displayName || "ROCK CHAT user", senderPhoto: myProfile?.photoURL || user.photoURL || "", attachment: { name: file.name.slice(0, 200), url, type: file.type, size: file.size, path }, createdAt: serverTimestamp() });
      setText(""); setNotice("File shared.");
    } catch (e) { setError(e instanceof Error ? `${e.message} (Is Firebase Storage enabled and storage.rules published?)` : "Upload failed"); }
    finally { setUploadPct(null); if (fileRef.current) fileRef.current.value = ""; }
  }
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
      <button className={`rail-btn ${panel === "ai" ? "selected" : ""}`} aria-label="ROCK AI" title="ROCK AI" onClick={() => setPanel("ai")}><Sparkles /></button>
      <button className={`rail-btn ${panel === "settings" ? "selected" : ""}`} aria-label="Settings" onClick={() => setPanel("settings")}><Settings /></button>
      <div className="rail-spacer" />
      <button className="rail-btn" aria-label="Sign out" onClick={() => auth && signOut(auth)}><LogOut /></button>
      <div className="mini-avatar">{(myProfile?.displayName || user.displayName || "R").slice(0, 2).toUpperCase()}</div></aside>
    {panel === "ai" && <RockAi user={user} />}
    {panel === "contacts" && <section className="conversation-panel">
      <header className="conversation-header"><div className="contact-heading"><strong>Contacts</strong><span>Tap a person to start a direct message</span></div></header>
      <div style={{ padding: 16, display: "grid", gap: 10 }}>
        <div className="search-box"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search contacts" /></div>
        <button className="conversation" onClick={() => setPanel("ai")}><span className="avatar blue">AI</span><span className="conversation-copy"><strong>ROCK AI ✨</strong><span>Chat, image &amp; video — ask anything</span></span></button>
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
        <h3>Push notifications</h3>
        <button className="send-btn" style={{ width: "auto", height: 44, fontWeight: 800 }} onClick={enableNotifications}><Bell size={16} /> Enable notifications on this device</button>
        {notifState && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>{notifState}</p>}
        {!vapidKey && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Setup needed: NEXT_PUBLIC_FIREBASE_VAPID_KEY is not set yet, so push cannot be enabled until it is added in Vercel and redeployed.</p>}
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
            <div className="bubble">{m.text}
              {m.attachment && <div style={{ marginTop: m.text ? 8 : 0, display: "grid", gap: 6 }}>
                {m.attachment.type.startsWith("image/") && <img src={m.attachment.url} alt={m.attachment.name} style={{ maxWidth: "100%", borderRadius: 12 }} />}
                {m.attachment.type.startsWith("video/") && <video src={m.attachment.url} controls style={{ maxWidth: "100%", borderRadius: 12 }} />}
                <a href={m.attachment.url} target="_blank" rel="noreferrer" download={m.attachment.name} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><FileText size={15} /> {m.attachment.name} ({(m.attachment.size / 1024 / 1024).toFixed(2)} MB) <Download size={15} /></a>
              </div>}
            </div>
            <div className="message-meta"><time>{m.createdAt?.toDate().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) || "Sending…"}</time>
              {m.senderId === user.uid && <button aria-label="Delete my message" title="Delete my message" onClick={() => deleteOwn(m)}><Trash2 size={13} /></button>}</div></div></div>)}
        <div ref={endRef} /></div>
      <div className="composer-wrap">
        {uploadPct !== null && <div role="status" style={{ padding: "6px 14px", color: "var(--muted)" }}>Uploading… {uploadPct}%<div style={{ height: 6, background: "rgba(255,255,255,.12)", borderRadius: 99 }}><div style={{ height: 6, width: `${uploadPct}%`, background: "var(--accent, #6ea8fe)", borderRadius: 99 }} /></div></div>}
        <div className="composer">
        <input ref={fileRef} type="file" accept="image/*,video/*,application/pdf,text/plain,application/zip" style={{ display: "none" }} aria-label="Attach image, video or file" onChange={e => { const f = e.target.files?.[0]; if (f) uploadFile(f); }} />
        <button aria-label="Attach image, video or file (max 25 MB)" title="Attach image, video or file (max 25 MB)" onClick={() => fileRef.current?.click()} disabled={uploadPct !== null}><Paperclip size={18} /></button>
        <input value={text} maxLength={2000} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") send(); }} placeholder="Write a message..." aria-label="Write a message" />
        <button className="send-btn" onClick={send} aria-label="Send message"><Send size={17} /></button></div>
        <div className="composer-hint"><span>Enter to send</span><span>Firestore real-time</span></div></div>
    </section>}
    {error && <div className="toast" role="alert"><Info size={15} />{error}<button onClick={() => setError("")}>×</button></div>}
    {notice && <div className="toast" role="status"><Info size={15} />{notice}<button onClick={() => setNotice("")}>×</button></div>}
  </main>;
}
