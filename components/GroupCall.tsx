"use client";
import { trackEvent } from "@/lib/analytics";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Headphones, Mic, MicOff, Minimize2, PictureInPicture2, Phone, PhoneOff, Users, Video, VideoOff, Volume2 } from "lucide-react";
import type { User } from "firebase/auth";
import { addDoc, collection, doc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, type Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import { applyBitrateCaps, fetchIceServers, preferVideoCodecs, startRelayStats, startAdaptiveQuality, tuneReceiver, holdWakeLock, tunedDescription, getMediaWithFallback, audioConstraints, STUN_SERVERS } from "../lib/ice";
import { enterSmallestPip } from "../lib/pip";
import { playEndCallSound, playNetworkPing, unlockCallAudio } from "../lib/call-sounds";
import { applySpeakerToMedia } from "../lib/call-audio";

// Free small-group mesh call (max 6 people). Every pair gets its own
// RTCPeerConnection; Firestore is only the signalling channel. This is
// separate from the existing 1-1 call in app/page.tsx, which is untouched.
// TURN/NAT: free relay credentials come from /api/ice-servers (server env
// only, capped); without them calls use STUN direct only, so some VPN /
// strict-NAT networks may fail to connect media (chat still works).
export const GROUP_CALL_MAX = 6;
type CallDoc = { id: string; roomId: string; title: string; host: string; hostName: string; video: boolean; status: string; members: string[]; createdAt?: Timestamp | null };
type Peer = { pc: RTCPeerConnection; queue: RTCIceCandidateInit[]; remoteSet: boolean; stopAdaptive: () => void; restartAttempts: number; restartTimer: ReturnType<typeof setTimeout> | null };

function RemoteVideo({ stream, name, video, speaker = true, hidden = false }: { stream?: MediaStream; name: string; video: boolean; speaker?: boolean; hidden?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [liveVideo, setLiveVideo] = useState(false);
  useEffect(() => { const v = ref.current; if (!v || !stream) return; if (v.srcObject !== stream) v.srcObject = stream; v.muted = false; v.volume = speaker ? 1 : 0.3; v.play().catch(() => {}); }, [stream, speaker]);
  useEffect(() => {
    const track = stream?.getVideoTracks()[0];
    const update = () => setLiveVideo(!!track && track.readyState === "live" && !track.muted);
    update();
    track?.addEventListener("unmute", update); track?.addEventListener("mute", update); track?.addEventListener("ended", update);
    return () => { track?.removeEventListener("unmute", update); track?.removeEventListener("mute", update); track?.removeEventListener("ended", update); };
  }, [stream]);
  const showVideo = !!stream && liveVideo; void video;
  return (
 <div className="gcall-tile" style={hidden ? { position: "fixed", width: 1, height: 1, opacity: 0, pointerEvents: "none", bottom: 0, left: 0 } : undefined}>
 <video
        ref={ref}
        autoPlay
        playsInline
        style={showVideo ? undefined : { position: "fixed", width: 1, height: 1, opacity: 0, pointerEvents: "none", bottom: 0, left: 0 }}
      />
      {!showVideo && <div className="gcall-avatar" aria-hidden="true">{(name || "R").slice(0, 1).toUpperCase()}</div>}
 <span className="gcall-name">{name}</span>
 </div>
  );
}

export default function GroupCall({ user, roomId, roomTitle, members, myName, nameOf, disabled, headerSlot, onNotice, onError, onCallChange }: {
  user: User; roomId: string; roomTitle: string; members: string[]; myName: string;
  nameOf: (uid: string) => string; disabled?: boolean; headerSlot?: boolean;
  onNotice: (s: string) => void; onError: (s: string) => void;
  onCallChange?: (active: boolean, mini: boolean) => void;
}) {
  const [active, setActive] = useState<CallDoc | null>(null); // active call in this room (joinable)
  const [inCall, setInCall] = useState<CallDoc | null>(null);
  const [peers, setPeers] = useState<Record<string, MediaStream>>({});
  const [joined, setJoined] = useState<string[]>([]);
  const [muted, setMuted] = useState(false); const [camOff, setCamOff] = useState(false);
  const [secs, setSecs] = useState(0); const [busy, setBusy] = useState(false); const busyRef = useRef(false); const [mini, setMini] = useState(false);
  const [speaker, setSpeaker] = useState(true); const [miniPos, setMiniPos] = useState<{ x: number; y: number } | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null); const suppressClickRef = useRef(0);
  const localRef = useRef<MediaStream | null>(null); const localVideoRef = useRef<HTMLVideoElement>(null);
  const peersRef = useRef(new Map<string, Peer>()); const unsubsRef = useRef<(() => void)[]>([]);
  const iceRef = useRef<RTCIceServer[]>(STUN_SERVERS); const relayStopsRef = useRef<(() => Promise<void>)[]>([]);
  const inCallRef = useRef<CallDoc | null>(null); inCallRef.current = inCall;
  const wakeReleaseRef = useRef<(() => void) | null>(null);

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
  // Start/Join buttons live in the room header (portal), but this component
  // itself stays mounted at app level: navigating to a DM / another panel
  // while minimized must NOT unmount it (unmount = leave = call ends).
  useEffect(() => { setSlot(headerSlot ? document.getElementById("group-call-slot") : null); }, [headerSlot, roomId, inCall, active]);
  useEffect(() => { onCallChange?.(!!inCall, mini); }, [inCall, mini]); // eslint-disable-line react-hooks/exhaustive-deps
  // Phone/browser Back during a full-screen group call: minimize to the
  // small pop-up instead of leaving. A history guard entry is pushed while
  // full-screen so Back pops it and we shrink; chat stays usable.
  useEffect(() => {
    if (!inCall || mini) return;
    try { window.history.pushState({ rockGroupCall: true }, ""); } catch { /* ignore */ }
    const onPop = () => setMini(true);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [inCall, mini]);
  useEffect(() => () => { void leave(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cleanup = useCallback(() => {
    unsubsRef.current.forEach(u => u()); unsubsRef.current = [];
    relayStopsRef.current.forEach(stop => void stop()); relayStopsRef.current = [];
    peersRef.current.forEach(p => { p.stopAdaptive(); if (p.restartTimer) clearTimeout(p.restartTimer); p.pc.close(); }); peersRef.current.clear();
    wakeReleaseRef.current?.(); wakeReleaseRef.current = null;
    localRef.current?.getTracks().forEach(t => t.stop()); localRef.current = null;
    setPeers({}); setJoined([]); setMuted(false); setCamOff(false); setSecs(0); setMini(false); setMiniPos(null); setInCall(null);
  }, []);

  async function leave(mark = true) {
    const call = inCallRef.current;
    if (mark && call) playEndCallSound();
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
    const pc = new RTCPeerConnection({ iceTransportPolicy: "all", bundlePolicy: "max-bundle", rtcpMuxPolicy: "require", iceCandidatePoolSize: 4, iceServers: iceRef.current });
    const peer: Peer = { pc, queue: [], remoteSet: false, stopAdaptive: () => {}, restartAttempts: 0, restartTimer: null };
    peersRef.current.set(otherUid, peer);
    localRef.current?.getTracks().forEach(t => pc.addTrack(t, localRef.current!));
    if (!localRef.current?.getVideoTracks().length) { try { pc.addTransceiver("video", { direction: "sendrecv" }); } catch {} }
    preferVideoCodecs(pc); applyBitrateCaps(pc, "group");
    // Mesh uplink is shared: per-peer budget shrinks as people join.
    peer.stopAdaptive = startAdaptiveQuality(pc, "group", () => Math.max(1, peersRef.current.size));
    relayStopsRef.current.push(startRelayStats(pc, user, iceRef.current));
    pc.ontrack = e => { tuneReceiver(e.receiver); setPeers(prev => {
      const stream = e.streams[0] || prev[otherUid] || new MediaStream();
      if (!stream.getTracks().some(t => t.id === e.track.id)) stream.addTrack(e.track);
      return { ...prev, [otherUid]: stream };
    }); };
    pc.onicecandidate = e => { if (e.candidate && db) addDoc(collection(db, "groupCalls", call.id, "candidates"), { from: user.uid, to: otherUid, candidate: e.candidate.toJSON(), createdAt: serverTimestamp() }).catch(() => {}); };
    let prevConn: RTCPeerConnectionState | null = null;
    // Real ICE restart = fresh offer over signalling (restartIce() alone
    // never renegotiates). Either side may offer; the signal handler's
    // rollback resolves glare. Backoff, max 5 tries per drop.
    const scheduleRestart = (immediate: boolean) => {
      if (peer.restartTimer || peer.restartAttempts >= 5) return;
      const delay = immediate ? 0 : Math.min(8000, 2000 * 2 ** peer.restartAttempts);
      peer.restartTimer = setTimeout(() => {
        peer.restartTimer = null;
        if (pc.connectionState === "connected" || pc.connectionState === "closed") return;
        peer.restartAttempts += 1;
        void offerTo(call, otherUid, true).catch(() => scheduleRestart(false));
      }, delay);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === "disconnected" || st === "failed") {
        scheduleRestart(st === "failed");
        playNetworkPing("warning");
      } else if (st === "connected") {
        peer.restartAttempts = 0;
        if (peer.restartTimer) { clearTimeout(peer.restartTimer); peer.restartTimer = null; }
        if (prevConn === "disconnected" || prevConn === "failed") playNetworkPing("recovered");
      }
      prevConn = st;
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") scheduleRestart(true);
      else if (pc.iceConnectionState === "disconnected") scheduleRestart(false);
    };
    // Network switch (Wi-Fi -> mobile/VPN): "online" fires before ICE
    // failure is declared, so restart right away per peer.
    const onOnline = () => { if (pc.connectionState !== "connected" && pc.connectionState !== "closed") scheduleRestart(true); };
    window.addEventListener("online", onOnline);
    pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "closed") window.removeEventListener("online", onOnline); });
    return peer;
  }
  async function flush(peer: Peer) {
    peer.remoteSet = true; const q = peer.queue; peer.queue = [];
    for (const c of q) await peer.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
  }
  async function offerTo(call: CallDoc, otherUid: string, iceRestart = false) {
    if (!db || otherUid === user.uid) return;
    const peer = makePeer(call, otherUid);
    if (iceRestart && peer.pc.signalingState !== "stable") return;
    const offer = tunedDescription(await peer.pc.createOffer(iceRestart ? { iceRestart: true } : undefined), "group");
    await peer.pc.setLocalDescription(offer);
    await addDoc(collection(db, "groupCalls", call.id, "signals"), { from: user.uid, to: otherUid, type: "offer", sdp: { type: offer.type, sdp: offer.sdp }, createdAt: serverTimestamp() });
  }

  async function join(call: CallDoc, voiceOnly = false) {
    if (!db || busy || busyRef.current || inCall) return;
    if (disabled) { onError("ആദ്യം നിലവിലെ 1-1 call അവസാനിപ്പിക്കൂ. / End the current 1-1 call first."); return; }
    busyRef.current = true;
    unlockCallAudio();
    setBusy(true);
    try {
      const parts = await getDocs(collection(db, "groupCalls", call.id, "participants"));
      const present = parts.docs.map(d => ({ uid: d.id, ...(d.data() as { left?: boolean }) })).filter(p => !p.left && p.uid !== user.uid);
      if (present.length >= GROUP_CALL_MAX) { onError(`Group call നിറഞ്ഞു (പരമാവധി ${GROUP_CALL_MAX} പേർ). / Group call is full (max ${GROUP_CALL_MAX}).`); return; }
      const icePromise = fetchIceServers(user);
      try {
        localRef.current = call.video && !voiceOnly
          ? await getMediaWithFallback(true, "user", "group")
          : await navigator.mediaDevices.getUserMedia({ audio: audioConstraints() });
      } catch (e) {
        if (!(call.video && !voiceOnly)) throw e;
        localRef.current = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints() });
        onNotice(" Camera കിട്ടിയില്ല — voice ആയി join ചെയ്തു. Camera button തൊട്ട് video on ചെയ്യാം. / Camera unavailable, joined with voice; tap the camera button to add video.");
      }
      const ice = await icePromise; iceRef.current = ice.iceServers; if (ice.message) onNotice(ice.message);
      wakeReleaseRef.current?.(); wakeReleaseRef.current = holdWakeLock();
      localRef.current.getVideoTracks().forEach(t => { t.contentHint = "motion"; });
      await setDoc(doc(db, "groupCalls", call.id, "participants", user.uid), { name: myName, left: false, joinedAt: serverTimestamp() });
      setCamOff(!localRef.current.getVideoTracks().length); setInCall({ ...call, video: call.video || localRef.current.getVideoTracks().length > 0 }); setJoined([user.uid, ...present.map(p => p.uid)]);
      playNetworkPing("connected");
      // Newcomer offers to everyone already present (deterministic, no glare).
      for (const p of present) await offerTo(call, p.uid).catch(() => {});
      unsubsRef.current.push(onSnapshot(query(collection(db, "groupCalls", call.id, "signals"), where("to", "==", user.uid)), s => {
        s.docChanges().filter(c => c.type === "added").forEach(async c => {
          const d = c.doc.data() as { from: string; type: string; sdp: RTCSessionDescriptionInit };
          if (!db || d.from === user.uid) return;
          const peer = makePeer(call, d.from);
          if (d.type === "offer") {
            if (peer.pc.signalingState === "have-local-offer") await peer.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
            await peer.pc.setRemoteDescription(new RTCSessionDescription(d.sdp)).catch(() => {}); await flush(peer);
            preferVideoCodecs(peer.pc); applyBitrateCaps(peer.pc, "group");
            const answer = tunedDescription(await peer.pc.createAnswer(), "group"); await peer.pc.setLocalDescription(answer);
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
        peersRef.current.forEach((peer, uid) => { if (!presentNow.includes(uid)) { peer.stopAdaptive(); if (peer.restartTimer) clearTimeout(peer.restartTimer); peer.pc.close(); peersRef.current.delete(uid); setPeers(prev => { const n = { ...prev }; delete n[uid]; return n; }); } });
      }, () => {}));
      unsubsRef.current.push(onSnapshot(doc(db, "groupCalls", call.id), s => {
        if (s.data()?.status === "ended") { playEndCallSound(); cleanup(); onNotice("Group call അവസാനിച്ചു. / Group call ended."); }
      }, () => {}));
    } catch (e) {
      cleanup();
      onError(e instanceof Error && /permission|denied|NotAllowed/i.test(e.message + e.name)
        ? (call.video && !voiceOnly ? " Camera/mic permission വേണം — browser settings-ൽ Allow ചെയ്യൂ. / Camera and microphone permission is needed." : " Mic permission വേണം — browser settings-ൽ Allow ചെയ്യൂ. / Microphone permission is needed.")
        : "Group call തുടങ്ങാൻ പറ്റിയില്ല. Rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ. / Could not start group call — check the published Firestore rules.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  async function start(video: boolean) {
    if (!db || busy || busyRef.current || inCall) return;
    if (members.length < 2) { onError("Group-ൽ വേറെ ആളില്ല. / No one else in this group."); return; }
    busyRef.current = true; setBusy(true);
    try {
      const ref = doc(collection(db, "groupCalls"));
      const call: CallDoc = { id: ref.id, roomId, title: roomTitle, host: user.uid, hostName: myName, video, status: "active", members: members.slice(0, 100) };
      await setDoc(ref, { roomId, title: roomTitle, host: user.uid, hostName: myName, video, status: "active", members: call.members, createdAt: serverTimestamp() });
      busyRef.current = false; setBusy(false);
      await join(call); trackEvent("group_call_started", video ? "video" : "voice");
      onNotice(video ? "Group video call started — members can tap Join." : "Group voice call started — members can tap Join.");
    } catch { busyRef.current = false; setBusy(false); onError("Group call തുടങ്ങാൻ പറ്റിയില്ല. / Could not start group call."); }
  }

  // Camera button = voice <-> video switch for the whole mesh.
  async function toggleGroupVideo() {
    const call = inCallRef.current;
    if (!db || !call || !localRef.current) return;
    if (!camOff && localRef.current.getVideoTracks().length) {
      peersRef.current.forEach(peer => {
        const tr = peer.pc.getTransceivers().find(x => x.sender.track?.kind === "video" || x.receiver.track?.kind === "video");
        void tr?.sender.replaceTrack(null).catch(() => {});
      });
      localRef.current.getVideoTracks().forEach(t => { localRef.current?.removeTrack(t); t.stop(); });
      setCamOff(true); onNotice(" Voice ആയി / Back to voice");
      return;
    }
    let track: MediaStreamTrack | undefined;
    try {
      const cam = await getMediaWithFallback(false, "user", "group");
      track = cam.getVideoTracks()[0];
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      onError(/NotAllowed|Permission/i.test(name) ? " Camera permission വേണം — browser settings-ൽ Allow ചെയ്യൂ. / Camera permission is needed." : " Camera തുടങ്ങാൻ പറ്റിയില്ല — വീണ്ടും try ചെയ്യൂ. / Could not start the camera.");
      return;
    }
    if (!track) return;
    track.contentHint = "motion";
    const audio = localRef.current.getAudioTracks();
    localRef.current = new MediaStream([...audio, track]);
    if (localVideoRef.current) { localVideoRef.current.srcObject = localRef.current; localVideoRef.current.play().catch(() => {}); }
    for (const [uid, peer] of peersRef.current) {
      const tr = peer.pc.getTransceivers().find(x => x.sender.track?.kind === "video" || x.receiver.track?.kind === "video");
      if (tr) { tr.direction = "sendrecv"; await tr.sender.replaceTrack(track).catch(() => {}); }
      else {
        peer.pc.addTrack(track, localRef.current);
        preferVideoCodecs(peer.pc);
        const offer = await peer.pc.createOffer().then(o => tunedDescription(o, "group")).catch(() => null);
        if (offer) { await peer.pc.setLocalDescription(offer).catch(() => {}); await addDoc(collection(db, "groupCalls", call.id, "signals"), { from: user.uid, to: uid, type: "offer", sdp: { type: offer.type, sdp: offer.sdp }, createdAt: serverTimestamp() }).catch(() => {}); }
      }
      preferVideoCodecs(peer.pc); applyBitrateCaps(peer.pc, "group");
    }
    setCamOff(false);
    setInCall(c => c ? { ...c, video: true } : c);
    onNotice(" Video ON ആയി / Video is on");
  }
  const toggleSpeaker = async () => {
    const next = !speaker; setSpeaker(next);
    const isIos = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    const routed = await applySpeakerToMedia(document.querySelectorAll<HTMLVideoElement>(".gcall-screen .gcall-tile:not(.local) video, .gcall-screen .gcall-remote video"), next, 1);
    onNotice(isIos
      ? "iPhone: side volume buttons അല്ലെങ്കിൽ Control Center / AirPods ഉപയോഗിച്ച് speaker മാറ്റൂ / Use iPhone volume buttons or Control Center for audio."
      : next ? "Speaker ON  — ശബ്ദം ഉച്ചത്തിൽ" : routed ? "Speaker OFF  — earpiece" : "Speaker OFF — ശബ്ദം കുറച്ചു (ഈ phone browser-ൽ earpiece മാറ്റാൻ പറ്റില്ല, volume മാത്രം മാറും)");
  };
  const mm = String(Math.floor(secs / 60)).padStart(2, "0"); const ss = String(secs % 60).padStart(2, "0");
  const headerButtons = !inCall && (!active ? <>
 <button type="button" className="call-btn call-btn-labelled" aria-label="Group voice call" title="Group voice call — normal call, no camera" disabled={busy} onClick={() => start(false)} style={{ minWidth: 52, flexDirection: "column", gap: 0, padding: "3px 5px" }}><Phone size={19} /><span style={{ display: "block", fontSize: 9.5, lineHeight: 1.1 }}>Voice</span></button>
 <button type="button" className="call-btn call-btn-labelled" aria-label="Group video call" title="Group video call" disabled={busy} onClick={() => start(true)} style={{ minWidth: 52, flexDirection: "column", gap: 0, padding: "3px 5px" }}><Video size={20} /><span style={{ display: "block", fontSize: 9.5, lineHeight: 1.1 }}>Video</span></button>
 </> : (
 <span className="group-join-actions">
 <button type="button" className="profile-btn group-join-btn group-join-btn-primary" style={{ fontWeight: 800, background: "#57d6a0", color: "#06281a", gap: 6 }} disabled={busy} onClick={() => join(active, !active.video)} aria-label={active.video ? "Join group video call" : "Join group voice call"}>
            {active.video ? <><Video size={15} aria-hidden="true" /> Join video</> : <><Phone size={15} aria-hidden="true" /> Join voice</>}
 </button>
          {active.video && <button type="button" className="profile-btn group-join-btn" style={{ fontWeight: 800, gap: 6 }} disabled={busy} onClick={() => join(active, true)} aria-label="Join group call with voice only, camera off"><Phone size={14} aria-hidden="true" /> Voice only</button>}
 </span>
      ));
  const totalTiles = Math.max(1, joined.length + (joined.length <= 1 ? 1 : 0));
  return (
 <>
      {slot && headerButtons ? createPortal(headerButtons, slot) : null}
      {inCall && !mini && (
 <div role="dialog" aria-label="Group call" className="call-screen gcall-screen ios-call-screen ios-gcall-screen">
 <header className="ios-call-top">
 <button
              type="button"
              className="ios-top-btn"
              onClick={() => setMini(true)}
              aria-label="Minimize group call"
              title="ചെറുതാക്കൂ · Minimize — chat ഉപയോഗിക്കാം"
            >
 <ChevronDown size={24} aria-hidden="true" />
 </button>
 <div className="ios-call-identity">
 <strong className="ios-call-name">{inCall.title}</strong>
 <span className="ios-call-status" role="status" aria-live="polite">
 <i className="ios-live-dot" aria-hidden="true" />
                {inCall.video && !camOff ? "Group video" : "Group voice"} · {mm}:{ss} · {joined.length}/{GROUP_CALL_MAX}
 </span>
 </div>
            {inCall.host === user.uid ? (
 <button
                type="button"
                className="ios-end-all-pill"
                onClick={endForAll}
                aria-label="End group call for everyone"
                title="എല്ലാവർക്കും അവസാനിപ്പിക്കൂ"
              >
                End all
 </button>
            ) : (
 <span className="ios-top-spacer" aria-hidden="true" />
            )}
 </header>

 <div className="ios-gcall-body">
 <div className="ios-gcall-grid" data-count={Math.min(totalTiles, 6)}>
 <div className="gcall-tile ios-gcall-tile local">
 <video
                  ref={el => {
                    localVideoRef.current = el;
                    if (el && localRef.current && el.srcObject !== localRef.current) {
                      el.srcObject = localRef.current;
                      el.play().catch(() => {});
                    }
                  }}
                  autoPlay
                  playsInline
                  muted
                  style={!camOff ? { transform: "scaleX(-1)" } : { display: "none" }}
                />
                {camOff && (
 <div className="gcall-avatar" aria-hidden="true">{(myName || "R").slice(0, 1).toUpperCase()}</div>
                )}
 <span className="ios-gcall-badge">
                  {muted && <MicOff size={12} aria-hidden="true" />}
 <span>You</span>
 </span>
 </div>
              {joined.filter(uid => uid !== user.uid).map(uid => (
 <RemoteVideo key={uid} stream={peers[uid]} name={nameOf(uid)} video={inCall.video} speaker={speaker} />
              ))}
              {joined.length <= 1 && (
 <div className="gcall-tile ios-gcall-tile ios-gcall-waiting">
 <div className="gcall-avatar ios-waiting-avatar" aria-hidden="true"><Users size={26} /></div>
 <span className="ios-gcall-badge"><span>Waiting for others…</span></span>
 </div>
              )}
 </div>
 </div>

 <footer className="ios-call-bottom">
 <div className="ios-call-dock" role="toolbar" aria-label="Group call actions">
 <button
                type="button"
                className={`ios-dock-btn${!speaker ? " is-active" : ""}`}
                aria-pressed={speaker}
                aria-label={speaker ? "Speaker on, tap to turn off" : "Speaker off, tap to turn on"}
                title={speaker ? "Speaker ON" : "Speaker OFF"}
                onClick={toggleSpeaker}
              >
 <span className="ios-dock-circle">
                  {speaker ? <Volume2 size={22} aria-hidden="true" /> : <Headphones size={22} aria-hidden="true" />}
 </span>
 <span className="ios-dock-label">{speaker ? "Audio" : "Quiet"}</span>
 </button>

              {(
 <button
                  type="button"
                  className={`ios-dock-btn${camOff ? " is-active" : ""}`}
                  aria-pressed={camOff}
                  aria-label={camOff ? "Video on — switch to video / Video ON ചെയ്യൂ" : "Video off — back to voice"}
                  title={camOff ? "Video ON ചെയ്യൂ" : "Voice ആക്കൂ"}
                  onClick={() => void toggleGroupVideo()}
                >
 <span className="ios-dock-circle">
                    {camOff ? <VideoOff size={22} aria-hidden="true" /> : <Video size={22} aria-hidden="true" />}
 </span>
 <span className="ios-dock-label">{camOff ? "Video" : "Cam"}</span>
 </button>
              )}

 <button
                type="button"
                className={`ios-dock-btn${muted ? " is-active" : ""}`}
                aria-pressed={muted}
                aria-label={muted ? "Unmute" : "Mute"}
                title={muted ? "Unmute" : "Mute"}
                onClick={() => {
                  const t = localRef.current?.getAudioTracks()[0];
                  if (t) { t.enabled = !t.enabled; setMuted(!t.enabled); }
                }}
              >
 <span className="ios-dock-circle">
                  {muted ? <MicOff size={22} aria-hidden="true" /> : <Mic size={22} aria-hidden="true" />}
 </span>
 <span className="ios-dock-label">{muted ? "Muted" : "Mute"}</span>
 </button>

              {inCall.video && (
 <button type="button" className="ios-dock-btn" aria-label="Picture in picture, smallest" title="PiP · ചെറുത്"
                  onClick={async () => { const v = document.querySelector<HTMLVideoElement>(".gcall-screen .gcall-tile:not(.local) video") || document.querySelector<HTMLVideoElement>(".gcall-screen .gcall-tile video"); const ok = await enterSmallestPip(v); if (!ok) setMini(true); }}>
 <span className="ios-dock-circle"><PictureInPicture2 size={21} aria-hidden="true" /></span>
 <span className="ios-dock-label">PiP</span>
 </button>
              )}
 <button
                type="button"
                className="ios-dock-btn"
                aria-label="Minimize group call"
                title="Minimize"
                onClick={() => setMini(true)}
              >
 <span className="ios-dock-circle">
 <Minimize2 size={21} aria-hidden="true" />
 </span>
 <span className="ios-dock-label">Chat</span>
 </button>

 <button
                type="button"
                className="ios-dock-btn ios-dock-end"
                aria-label="Leave group call"
                title="Leave / വിടൂ"
                onClick={() => leave(true)}
              >
 <span className="ios-dock-circle">
 <PhoneOff size={23} aria-hidden="true" />
 </span>
 <span className="ios-dock-label">Leave</span>
 </button>
 </div>
 </footer>
 </div>
      )}
      {inCall && mini && <div role="dialog" aria-label="Group call" className="call-screen gcall-screen gcall-mini"
        style={miniPos ? { left: miniPos.x, top: miniPos.y, right: "auto", bottom: "auto" } : undefined}
        onPointerDown={e => { if ((e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest(".gcall-mini-main")) return; const el = e.currentTarget; const r = el.getBoundingClientRect(); const dx = e.clientX - r.left; const dy = e.clientY - r.top; let moved = false; const mv = (ev: PointerEvent) => { moved = true; setMiniPos({ x: Math.min(Math.max(6, ev.clientX - dx), window.innerWidth - r.width - 6), y: Math.min(Math.max(6, ev.clientY - dy), window.innerHeight - r.height - 6) }); }; const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); if (moved) suppressClickRef.current = Date.now(); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); }}>
 <div className="call-inner" style={{ pointerEvents: "auto" }}>
 <button type="button" className="profile-btn gcall-mini-main" style={{ fontWeight: 900 }} onClick={() => { if (Date.now() - suppressClickRef.current < 350) return; setMini(false); }}>{inCall.title} · {mm}:{ss} — tap to open, chat while calling</button>
 <span style={{ color: "var(--muted)" }}>{inCall.video && !camOff ? "Group video" : "Group voice"} · {joined.length}/{GROUP_CALL_MAX} people · {mm}:{ss}</span>
 <div className="gcall-mini-tiles">{joined.filter(uid => uid !== user.uid).map(uid => <RemoteVideo key={uid} stream={peers[uid]} name={nameOf(uid)} video={inCall.video} speaker={speaker} />)}</div>
 <div className="call-controls">
 <button className="send-btn call-ctl" aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"} onClick={() => { const t = localRef.current?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; setMuted(!t.enabled); } }}>{muted ? <MicOff size={24} /> : <Mic size={24} />}<span>{muted ? "Unmute" : "Mute"}</span></button>
 <button className="send-btn call-ctl" aria-label={camOff ? "Video on" : "Video off"} title={camOff ? "Video ON ചെയ്യൂ" : "Voice ആക്കൂ"} onClick={() => void toggleGroupVideo()}>{camOff ? <VideoOff size={24} /> : <Video size={24} />}<span>{camOff ? "Video" : "Cam off"}</span></button>
 <button className="send-btn call-ctl" aria-label={speaker ? "Speaker on, tap to turn off" : "Speaker off, tap to turn on"} title={speaker ? "Speaker ON" : "Speaker OFF"} onClick={toggleSpeaker}>{speaker ? <Volume2 size={24} /> : <Headphones size={24} />}<span>{speaker ? "Speaker" : "Earpiece"}</span></button>
 <button className="send-btn call-end" aria-label="Leave group call" title="Leave / വിടൂ" onClick={() => leave(true)}><PhoneOff size={24} /></button>
 </div>
 </div>
 </div>}
 </>
  );
}
