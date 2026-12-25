"use client";
// Client ICE helper for ROCK CHAT calls.
//
// TURN credentials are NEVER in the client bundle or in NEXT_PUBLIC_* env:
// the signed-in client asks /api/ice-servers (server-only env in Vercel)
// and falls back to free STUN direct calls when no relay is configured,
// the owner kill switch is OFF, or a free-usage cap is reached.
import type { User } from "firebase/auth";
import { doc, increment, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "./firebase";

export const STUN_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302"] },
];

export type IceConfig = {
  iceServers: RTCIceServer[];
  relayConfigured: boolean;
  turnEnabled: boolean;
  message?: string;
};

function validServers(raw: unknown): RTCIceServer[] {
  if (!Array.isArray(raw)) return [];
  const out: RTCIceServer[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const s = item as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = [...new Set((Array.isArray(s.urls) ? s.urls : [s.urls])
      .filter((u): u is string => typeof u === "string" && /^(stun|turn|turns):[^\s]+$/.test(u)))]
      .slice(0, 8);
    if (!urls.length) continue;
    const hasTurn = urls.some((u) => /^turns?:/.test(u));
    out.push({
      urls,
      ...(hasTurn && typeof s.username === "string" && s.username ? { username: s.username } : {}),
      ...(hasTurn && typeof s.credential === "string" && s.credential ? { credential: s.credential } : {}),
    });
  }
  return out;
}

// Ask the server for ICE servers. Any failure = STUN-only direct call,
// never a broken call screen.
export async function fetchIceServers(user: User): Promise<IceConfig> {
  // AbortSignal.timeout is missing in older Android WebViews; calling it
  // there threw and silently disabled TURN for every call.
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
  try {
    const token = await user.getIdToken();
    const res = await fetch("/api/ice-servers", {
      headers: { Authorization: `Bearer ${token}` },
      ...(controller ? { signal: controller.signal } : {}),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as
      | { iceServers?: unknown; relayConfigured?: boolean; turnEnabled?: boolean; message?: string }
      | null;
    const servers = validServers(data?.iceServers);
    if (res.ok && servers.length) {
      return {
        iceServers: servers,
        relayConfigured: data?.relayConfigured === true,
        turnEnabled: data?.turnEnabled !== false,
        message: typeof data?.message === "string" ? data.message : undefined,
      };
    }
    return { iceServers: STUN_SERVERS, relayConfigured: false, turnEnabled: false, message: data?.message || undefined };
  } catch {
    return { iceServers: STUN_SERVERS, relayConfigured: false, turnEnabled: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Free-quota protection: cap what we send so relay GB lasts, while keeping
// 720p looking good on a normal connection.
// Voice <= 64 kbps, 1-1 video <= 2 Mbps, group video <= 700 kbps/person.
export function applyBitrateCaps(pc: RTCPeerConnection, kind: "one" | "group") {
  pc.getSenders().forEach((sender) => {
    const trackKind = sender.track?.kind;
    if (trackKind !== "audio" && trackKind !== "video") return;
    try {
      const params = sender.getParameters();
      if (trackKind === "video") params.degradationPreference = "maintain-framerate";
      const encodings = params.encodings?.length ? params.encodings : [{}];
      const totalCap = trackKind === "audio" ? 64_000 : kind === "group" ? 700_000 : 2_000_000;
      params.encodings = encodings.map((encoding) => ({
        ...encoding,
        // Simulcast has several encodings; cap their combined bitrate.
        maxBitrate: Math.max(8_000, Math.floor(totalCap / encodings.length)),
        ...(trackKind === "video" ? { maxFramerate: 30 } : {}),
      }));
      sender.setParameters(params).catch(() => {});
    } catch { /* older browser: call still works without the cap */ }
  });
}

type CandidateStat = { id: string; type?: string; candidateType?: string; url?: string; address?: string };
type PairStat = { type?: string; nominated?: boolean; state?: string; localCandidateId?: string; bytesSent?: number; bytesReceived?: number };

function hostOf(url: string): string {
  const m = /^(?:turns?|stun):([^:?/]+)/i.exec(url || "");
  return (m?.[1] || "").toLowerCase();
}

// Report relay bytes (getStats candidate-pair) into Firestore counters the
// server route reads for the monthly / per-user caps. Direct (non-relay)
// calls report nothing. Returns a stop function that flushes once more.
export function startRelayStats(pc: RTCPeerConnection, user: User, servers: RTCIceServer[]): () => Promise<void> {
  if (!db || !servers.some((s) => [s.urls].flat().some((u) => /^turns?:/.test(u)))) {
    return async () => {};
  }
  const meteredHosts = new Set<string>();
  const expressHosts = new Set<string>();
  servers.forEach((s, i) => {
    [s.urls].flat().forEach((u) => {
      if (!/^turns?:/.test(u)) return;
      // Server order: STUN, ExpressTURN (primary), Metered (fallback).
      const host = hostOf(u);
      if (/metered/.test(host) || (i >= 2 && !/expressturn/.test(host))) meteredHosts.add(host);
      else expressHosts.add(host);
    });
  });
  let lastExpress = 0;
  let lastMetered = 0;
  let stopped = false;
  let sampling: Promise<void> | null = null;
  let stopPromise: Promise<void> | null = null;

  async function sampleOnce(final = false) {
    try {
      const stats = await pc.getStats();
      const candidates = new Map<string, CandidateStat>();
      const pairs: PairStat[] = [];
      stats.forEach((r) => {
        const s = r as unknown as CandidateStat & PairStat;
        if (s.type === "local-candidate") candidates.set(s.id, s);
        if (s.type === "candidate-pair") pairs.push(s);
      });
      let express = 0;
      let metered = 0;
      for (const pair of pairs) {
        if (!(pair.nominated || pair.state === "succeeded")) continue;
        const local = pair.localCandidateId ? candidates.get(pair.localCandidateId) : undefined;
        if (!local || local.candidateType !== "relay") continue;
        const bytes = (pair.bytesSent || 0) + (pair.bytesReceived || 0);
        const host = hostOf(local.url || "") || (local.address || "").toLowerCase();
        if (meteredHosts.has(host)) metered += bytes;
        else express += bytes; // primary / unknown relay host
      }
      const dExpress = Math.max(0, express - lastExpress);
      const dMetered = Math.max(0, metered - lastMetered);
      lastExpress = Math.max(lastExpress, express);
      lastMetered = Math.max(lastMetered, metered);
      const total = dExpress + dMetered;
      if (!db || total <= 0) return;
      const now = new Date();
      const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
      const day = `${month}-${String(now.getUTCDate()).padStart(2, "0")}`;
      const patch: Record<string, unknown> = {
        totalBytes: increment(total),
        updatedAt: serverTimestamp(),
      };
      // Always send both: rules require all byte fields numeric on create.
      patch.expressBytes = increment(dExpress);
      patch.meteredBytes = increment(dMetered);
      await Promise.all([
        setDoc(doc(db, "turnUsage", month), patch, { merge: true }).catch(() => {}),
        setDoc(doc(db, "turnUserUsage", `${day}_${user.uid}`), { uid: user.uid, day, ...patch }, { merge: true }).catch(() => {}),
      ]);
      void final;
    } catch { /* stats are best-effort; never break the call */ }
  }

  function sample(final = false): Promise<void> {
    // Overlapping samples used the same last-byte counters and could report
    // the same relay bytes twice.
    if (sampling) return sampling;
    sampling = sampleOnce(final).finally(() => { sampling = null; });
    return sampling;
  }

  const iv = setInterval(() => { if (!stopped) void sample(); }, 15_000);
  return () => {
    if (stopPromise) return stopPromise;
    stopped = true;
    clearInterval(iv);
    stopPromise = (async () => {
      if (sampling) await sampling;
      await sample(true);
    })();
    return stopPromise;
  };
}

// Prefer efficient modern codecs (VP9, then H264 for hardware decode on
// Android, then VP8) when the browser supports setCodecPreferences.
// Safe no-op on older browsers; call after addTrack/addTransceiver and
// before createOffer/createAnswer.
export function preferVideoCodecs(pc: RTCPeerConnection) {
  try {
    const caps = typeof RTCRtpReceiver !== "undefined" && RTCRtpReceiver.getCapabilities
      ? RTCRtpReceiver.getCapabilities("video") : null;
    if (!caps?.codecs?.length) return;
    const rank = (mime: string) => /vp9/i.test(mime) ? 0 : /h264/i.test(mime) ? 1 : /vp8/i.test(mime) ? 2 : 3;
    const codecs = [...caps.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
    pc.getTransceivers().forEach((tr) => {
      if (tr.sender.track?.kind === "video" || tr.receiver.track?.kind === "video") {
        try { tr.setCodecPreferences(codecs); } catch { /* keep default order */ }
      }
    });
  } catch { /* codec preference is an optimisation only */ }
}
