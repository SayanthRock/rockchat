"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Minimize2, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import type { User } from "firebase/auth";
import { addDoc, collection, doc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, type Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";

// Free small-group mesh call (max 6 people). Every pair gets its own
// RTCPeerConnection; Firestore is only the signalling channel. This is
// separate from the existing 1-1 call in app/page.tsx, which is untouched.
// TURN/NAT limit: STUN only unless NEXT_PUBLIC_TURN_* is configured, so some
// VPN / strict-NAT networks may fail to connect media (chat still works).
export const GROUP_CALL_MAX = 6;
type CallDoc = { id: string; roomId: string; title: string; host: string; hostName: string; video: boolean; status: string; members: string[]; createdAt?: Timestamp | null };
type Peer = { pc: RTCPeerConnection; queue: RTCIceCandidateInit[]; remoteSet: boolean };

function iceServers(): RTCIceServer[] {
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  return [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
    ...(turnUrl ? [{ urls: turnUrl, username: process.env.NEXT_PUBLIC_TURN_USERNAME || "", credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || "" }] : []),
  ];
}
function RemoteVideo({ stream, name, video }: { stream?: MediaStream; name: string; video: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && stream && ref.current.srcObject !== stream) { ref.current.srcObject = stream; ref.current.play().catch(() => {}); } }, [stream]);
  return (
    <div className="gcall-tile">
      <video ref={ref} autoPlay playsInline style={video && stream ? undefined : { display: "none" }} />
      {(!video || !stream) && <div className="gcall-avatar" aria-hidden="true">{(name || "R").slice(0, 1).toUpperCase()}</div>}
      <span className="gcall-name">{name}</span>
    </div>
  );
}

export default function GroupCall({ user, roomId, roomTitle, members, myName, nameOf, disabled, onNotice, onError }: {
  user: User; roomId: string; roomTitle: string; members: string[]; myName: string;
  nameOf: (uid: string) => string; disabled?: boolean;
  onNotice: (s: string) => void; onError: (s: string) => void;
}) {
  const [active, setActive] = useState<CallDoc | null>(null); // active call in this room (joinable)
  const [inCall, setInCall] = useState<CallDoc | null>(null);
  const [peers, setPeers] = useState<Record<string, MediaStream>>({});
  const [joined, setJoined] = useState<string[]>([]);
  const [muted, setMuted] = useState(false); const [camOff, setCamOff] = useState(false);
  const [secs, setSecs] = useState(0); const [busy, setBusy] = useState(false); const [mini, setMini] = useState(false);
  const localRef = useRef<MediaStream | null>(null); const localVideoRef = useRef<HTMLVideoElement>(null);
  const peersRef = useRef(new Map<string, Peer>()); const unsubsRef = useRef<(() => void)[]>([]);
  const inCallRef = useRef<CallDoc | null>(null); inCallRef.current = inCall;

  // Watch for an active group call I am invited to (members snapshot).
  useEffect(() => {
    if (!db) return;
    return onSnapshot(query(collection(db, "groupCalls"), where("members", "array-contains", user.uid), limit(20)), s => {
      const now = Date.now();
      const found = s.docs.map(d => ({ id: d.id, ...d.data() } as CallDoc))
        .filter(c => c.roomId === roomId && c.status === "active" && now - (c.createdAt?.toMillis() || now) < 4 * 3600 * 1000)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))[0] || null;
      setActive(found);
      if (found && inCallRef.current?.id === found.id && found.status !== "active") void leave(false);
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid, roomId]);

  useEffect(() => { if (!inCall) return; const iv = setInterval(() => setSecs(x => x + 1), 1000); return () => clearInterval(iv); }, [inCall]);
  useEffect(() => () => { void leave(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cleanup = useCallback(() => {
    unsubsRef.current.forEach(u => u()); unsubsRef.current = [];
    peersRef.current.forEach(p => p.pc.close()); peersRef.current.clear();
    localRef.current?.getTracks().forEach(t => t.stop()); localRef.current = null;
    setPeers({}); setJoined([]); setMuted(false); setCamOff(false); setSecs(0); setInCall(null);
  }, []);

  async function leave(mark = true) {
    const call = inCallRef.current;
    if (mark && db && call) await setDoc(doc(db, "groupCalls", call.id, "participants", user.uid), { name: myName, left: true }, { merge: true }).catch(() => {});
    cleanup();
  }
  async function endForAll() {
    const call = inCallRef.current;
    if (db && call) await updateDoc(doc(db, "groupCalls", call.id), { status: "ended" }).catch(() => {});
    await leave(true); onNotice("Group call അവസാനിപ്പിച്ചു. / Group call ended for everyone.");
  }

  function makePeer(call: CallDoc, otherUid: string): Peer {
    const existing = peersRef.current.get(otherUid); if (existing) return existing;
    const pc = new RTCPeerConnection({ iceTransportPolicy: "all", bundlePolicy: "max-bundle", rtcpMuxPolicy: "require", iceCandidatePoolSize: 4, iceServers: iceServers() });
    const peer: Peer = { pc, queue: [], remoteSet: false };
    peersRef.current.set(otherUid, peer);
    localRef.current?.getTracks().forEach(t => pc.addTrack(t, localRef.current!)); pc.getSenders().forEach(sender => { if (sender.track?.kind === "video") { const params = sender.getParameters(); params.degradationPreference = "maintain-framerate"; params.encodings = [{ ...(params.encodings?.[0] || {}), maxBitrate: 800000, maxFramerate: 30 }]; sender.setParameters(params).catch(() => {}); } });
    pc.ontrack = e => setPeers(prev => ({ ...prev, [otherUid]: e.streams[0] }));
    pc.onicecandidate = e => { if (e.candidate && db) addDoc(collection(db, "groupCalls", call.id, "candidates"), { from: user.uid, to: otherUid, candidate: e.candidate.toJSON(), createdAt: serverTimestamp() }).catch(() => {}); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === "disconnected") pc.restartIce?.(); };
    return peer;
  }
  async function flush(peer: Peer) {
    peer.remoteSet = true; const q = peer.queue; peer.queue = [];
    for (const c of q) await peer.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
  }
  async function offerTo(call: CallDoc, otherUid: string) {
    if (!db || otherUid === user.uid) return;
    const peer = makePeer(call, otherUid);
    const offer = await peer.pc.createOffer(); await peer.pc.setLocalDescription(offer);
    await addDoc(collection(db, "groupCalls", call.id, "signals"), { from: user.uid, to: otherUid, type: "offer", sdp: { type: offer.type, sdp: offer.sdp }, createdAt: serverTimestamp() });
  }

  async function join(call: CallDoc) {
    if (!db || busy || inCall) return;
    if (disabled) { onError("ആദ്യം നിലവിലെ 1-1 call അവസാനിപ്പിക്കൂ. / End the current 1-1 call first."); return; }
    setBusy(true);
    try {
      const parts = await getDocs(collection(db, "groupCalls", call.id, "participants"));
      const present = parts.docs.map(d => ({ uid: d.id, ...(d.data() as { left?: boolean }) })).filter(p => !p.left && p.uid !== user.uid);
      if (present.length >= GROUP_CALL_MAX) { onError(`Group call നിറഞ്ഞു (പരമാവധി ${GROUP_CALL_MAX} പേർ). / Group call is full (max ${GROUP_CALL_MAX}).`); return; }
      localRef.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: call.video ? { facingMode: "user", width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30, max: 30 } } : false }); localRef.current.getVideoTracks().forEach(t => { t.contentHint = "motion"; });
      await setDoc(doc(db, "groupCalls", call.id, "participants", user.uid), { name: myName, left: false, joinedAt: serverTimestamp() });
      setInCall(call); setJoined([user.uid, ...present.map(p => p.uid)]);
      // Newcomer offers to everyone already present (deterministic, no glare).
      for (const p of present) await offerTo(call, p.uid).catch(() => {});
      unsubsRef.current.push(onSnapshot(query(collection(db, "groupCalls", call.id, "signals"), where("to", "==", user.uid)), s => {
        s.docChanges().filter(c => c.type === "added").forEach(async c => {
          const d = c.doc.data() as { from: string; type: string; sdp: RTCSessionDescriptionInit };
          if (!db || d.from === user.uid) return;
          const peer = makePeer(call, d.from);
          if (d.type === "offer") {
            await peer.pc.setRemoteDescription(new RTCSessionDescription(d.sdp)).catch(() => {}); await flush(peer);
            const answer = await peer.pc.createAnswer(); await peer.pc.setLocalDescription(answer);
            await addDoc(collection(db, "groupCalls", call.id, "signals"), { from: user.uid, to: d.from, type: "answer", sdp: { type: answer.type, sdp: answer.sdp }, createdAt: serverTimestamp() }).catch(() => {});
          } else if (d.type === "answer" && peer.pc.signalingState !== "stable") {
            await peer.pc.setRemoteDescription(new RTCSessionDescription(d.sdp)).catch(() => {}); await flush(peer);
          }
        });
      }, () => {}));
      unsubsRef.current.push(onSnapshot(query(collection(db, "groupCalls", call.id, "candidates"), where("to", "==", user.uid)), s => {
        s.docChanges().filter(c => c.type === "added").forEach(c => {
          const d = c.doc.data() as { from: string; candidate: RTCIceCandidateInit };
          const peer = makePeer(call, d.from);
          if (peer.remoteSet) peer.pc.addIceCandidate(new RTCIceCandidate(d.candidate)).catch(() => {}); else peer.queue.push(d.candidate);
        });
      }, () => {}));
      unsubsRef.current.push(onSnapshot(collection(db, "groupCalls", call.id, "participants"), s => {
        const presentNow = s.docs.map(d => ({ uid: d.id, ...(d.data() as { left?: boolean }) })).filter(p => !p.left).map(p => p.uid);
        setJoined(presentNow);
        peersRef.current.forEach((peer, uid) => { if (!presentNow.includes(uid)) { peer.pc.close(); peersRef.current.delete(uid); setPeers(prev => { const n = { ...prev }; delete n[uid]; return n; }); } });
      }, () => {}));
      unsubsRef.current.push(onSnapshot(doc(db, "groupCalls", call.id), s => {
        if (s.data()?.status === "ended") { cleanup(); onNotice("Group call അവസാനിച്ചു. / Group call ended."); }
      }, () => {}));
    } catch (e) {
      cleanup();
      onError(e instanceof Error && /permission|denied|NotAllowed/i.test(e.message + e.name)
        ? "Camera/mic permission വേണം. / Camera/mic permission is needed for group call."
        : "Group call തുടങ്ങാൻ പറ്റിയില്ല. Rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ. / Could not start group call — check the published Firestore rules.");
    } finally { setBusy(false); }
  }

  async function start(video: boolean) {
    if (!db || busy || inCall) return;
    if (members.length < 2) { onError("Group-ൽ വേറെ ആളില്ല. / No one else in this group."); return; }
    setBusy(true);
    try {
      const ref = doc(collection(db, "groupCalls"));
      const call: CallDoc = { id: ref.id, roomId, title: roomTitle, host: user.uid, hostName: myName, video, status: "active", members: members.slice(0, 100) };
      await setDoc(ref, { roomId, title: roomTitle, host: user.uid, hostName: myName, video, status: "active", members: call.members, createdAt: serverTimestamp() });
      setBusy(false);
      await join(call);
      onNotice(video ? "Group video call തുടങ്ങി — അംഗങ്ങൾക്ക് Join കാണാം." : "Group voice call തുടങ്ങി — അംഗങ്ങൾക്ക് Join കാണാം.");
    } catch { setBusy(false); onError("Group call തുടങ്ങാൻ പറ്റിയില്ല. / Could not start group call."); }
  }

  const mm = String(Math.floor(secs / 60)).padStart(2, "0"); const ss = String(secs % 60).padStart(2, "0");
  return (
    <>
      {!inCall && !active && <>
        <button className="call-btn call-btn-labelled" aria-label="Group voice call / ഗ്രൂപ്പ് വോയ്സ് കോൾ" title="Group voice call" disabled={busy} onClick={() => start(false)}><Phone size={20} /><span>Group</span></button>
        <button className="call-btn call-btn-labelled" aria-label="Group video call / ഗ്രൂപ്പ് വീഡിയോ കോൾ" title="Group video call" disabled={busy} onClick={() => start(true)}><Video size={21} /><span>Group</span></button>
      </>}
      {!inCall && active && (
        <button className="profile-btn" style={{ minHeight: 48, fontWeight: 800, background: "#57d6a0", color: "#06281a" }} disabled={busy} onClick={() => join(active)}>
          {active.video ? "📹" : "📞"} {active.hostName} group call-ൽ ഉണ്ട് · Join ചെയ്യൂ / Join group call
        </button>
      )}
      {inCall && <div role="dialog" aria-label="Group call" className={`call-screen gcall-screen ${mini ? "gcall-mini" : ""}`}>
        <div className="call-inner" style={{ pointerEvents: "auto" }}>
          {mini && <button type="button" className="profile-btn" style={{ fontWeight: 900 }} onClick={() => setMini(false)}>📞 {inCall.title} · {mm}:{ss} — തൊട്ട് വലുതാക്കൂ</button>}{!mini && <strong style={{ fontSize: 24 }}>{inCall.title}</strong>}
          <span style={{ color: "var(--muted)" }}>{inCall.video ? "Group video" : "Group voice"} · {joined.length}/{GROUP_CALL_MAX} പേർ · {mm}:{ss}</span>
          <div className="gcall-grid">
            <div className="gcall-tile">
              <video ref={el => { localVideoRef.current = el; if (el && localRef.current && el.srcObject !== localRef.current) { el.srcObject = localRef.current; el.play().catch(() => {}); } }} autoPlay playsInline muted style={inCall.video && !camOff ? { transform: "scaleX(-1)" } : { display: "none" }} />
              {(!inCall.video || camOff) && <div className="gcall-avatar" aria-hidden="true">{(myName || "R").slice(0, 1).toUpperCase()}</div>}
              <span className="gcall-name">നിങ്ങൾ / You{muted ? " · muted" : ""}</span>
            </div>
            {joined.filter(uid => uid !== user.uid).map(uid => <RemoteVideo key={uid} stream={peers[uid]} name={nameOf(uid)} video={inCall.video} />)}
            {joined.length <= 1 && <div className="gcall-tile"><div className="gcall-avatar" aria-hidden="true">…</div><span className="gcall-name">മറ്റുള്ളവർ Join ചെയ്യാൻ കാത്തിരിക്കുന്നു / Waiting for others to join</span></div>}
          </div>
          <div className="call-controls">
            <button className="send-btn call-ctl" aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"} onClick={() => { const t = localRef.current?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; setMuted(!t.enabled); } }}>{muted ? <MicOff size={24} /> : <Mic size={24} />}<span>{muted ? "Unmute" : "Mute"}</span></button>
            {inCall.video && <button className="send-btn call-ctl" aria-label={camOff ? "Camera on" : "Camera off"} title={camOff ? "Camera on" : "Camera off"} onClick={() => { const t = localRef.current?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; setCamOff(!t.enabled); } }}>{camOff ? <VideoOff size={24} /> : <Video size={24} />}<span>{camOff ? "Cam on" : "Cam off"}</span></button>}
            {!mini && <button className="send-btn call-ctl" aria-label="Minimize group call" title="ചെറുതാക്കൂ · Minimize — chat ഉപയോഗിക്കാം" onClick={() => setMini(true)}><Minimize2 size={24} /><span>Minimize</span></button>}<button className="send-btn call-end" aria-label="Leave group call" title="Leave / വിടൂ" onClick={() => leave(true)}><PhoneOff size={24} /></button>
          </div>
          {inCall.host === user.uid && <button className="profile-btn" onClick={endForAll}>എല്ലാവർക്കും അവസാനിപ്പിക്കൂ / End for everyone</button>}
          <span style={{ color: "var(--muted)", fontSize: 11, maxWidth: 440 }}>പരമാവധി {GROUP_CALL_MAX} പേർ, free mesh call. ചില VPN/NAT network-ൽ TURN server ഇല്ലാതെ media connect ആകാതിരിക്കാം; chat എവിടെ നിന്നും work ചെയ്യും.</span>
        </div>
      </div>}
    </>
  );
}
