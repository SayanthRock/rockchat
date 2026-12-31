// Shared voice/video call quality engine for 1-1 (app/page.tsx) and
// group mesh calls (components/GroupCall.tsx).
//
// Design goals, in order:
//  1. A call that connects and stays connected beats a pretty call that
//     drops — audio is always protected first, video degrades first.
//  2. On a good network use the camera fully (1080p30 capture, up to
//     ~4 Mbps 1-1 direct); on a poor network step down fast and step
//     back up slowly (hysteresis, so quality does not flap).
//  3. Relayed (TURN) traffic is capped lower than direct traffic so the
//     free TURN quota in docs/TURN.md lasts; direct calls cost no quota.
//
// The pure helpers (constraints, SDP tuning, ladder decisions) are unit
// tested in tests/call-quality.test.mjs. Everything browser-specific is
// feature-detected and best-effort: an old WebView must still get a call.

export type CallKind = "one" | "group";

// ---------------------------------------------------------------- capture

/** Mic constraints: full voice processing, mono 48 kHz Opus-friendly. */
export function audioConstraints(): MediaTrackConstraints {
  return {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    // Non-standard but honoured by Chrome/Android WebView; ignored elsewhere.
    ...({ latency: { ideal: 0.01 } } as MediaTrackConstraints),
  };
}

/**
 * Camera constraint ladder, best first. `min` values are deliberately
 * absent: a hard minimum makes getUserMedia reject outright on weak
 * cameras instead of returning the best mode the camera has.
 */
export function videoConstraintLadder(
  facing: "user" | "environment",
  kind: CallKind,
): MediaTrackConstraints[] {
  // Group mesh sends one copy per peer, so capture 720p there; 1-1 can
  // afford 1080p capture and let the encoder scale down when needed.
  const top = kind === "group" ? { w: 1280, h: 720 } : { w: 1920, h: 1080 };
  const mk = (w: number, h: number, fps: number): MediaTrackConstraints => ({
    facingMode: { ideal: facing },
    width: { ideal: w },
    height: { ideal: h },
    frameRate: { ideal: fps, max: 30 },
    aspectRatio: { ideal: 16 / 9 },
    ...({ resizeMode: "crop-and-scale" } as MediaTrackConstraints),
  });
  return [mk(top.w, top.h, 30), mk(1280, 720, 30), mk(854, 480, 30), mk(640, 360, 24), { facingMode: { ideal: facing } }];
}

/**
 * getUserMedia with the constraint ladder: only constraint/readability
 * failures fall through to the next rung; permission errors surface
 * immediately (retrying those just re-prompts).
 */
export async function getMediaWithFallback(
  audio: boolean,
  facing: "user" | "environment" | null,
  kind: CallKind,
): Promise<MediaStream> {
  if (!facing) return navigator.mediaDevices.getUserMedia({ audio: audio ? audioConstraints() : false });
  let lastError: unknown = null;
  for (const video of videoConstraintLadder(facing, kind)) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: audio ? audioConstraints() : false, video });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (/NotAllowed|Permission|Security/i.test(name)) throw e;
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("camera unavailable");
}

// ------------------------------------------------------------------- SDP

function setFmtpParams(line: string, params: Record<string, string>): string {
  const m = /^a=fmtp:(\S+)\s*(.*)$/.exec(line);
  if (!m) return line;
  const existing = new Map<string, string>();
  for (const part of m[2].split(";")) {
    const p = part.trim();
    if (!p) continue;
    const eq = p.indexOf("=");
    if (eq > 0) existing.set(p.slice(0, eq).trim().toLowerCase(), p.slice(eq + 1).trim());
    else existing.set(p.toLowerCase(), "");
  }
  for (const [k, v] of Object.entries(params)) existing.set(k.toLowerCase(), v);
  const body = [...existing.entries()].map(([k, v]) => (v === "" ? k : `${k}=${v}`)).join(";");
  return `a=fmtp:${m[1]} ${body}`;
}

/**
 * Tune Opus + video fmtp in a local offer/answer SDP.
 * Opus: in-band FEC on (packet-loss recovery), DTX off (no clipped word
 * starts), mono, and a generous maxaveragebitrate ceiling — the sender
 * parameters still govern the actual rate, this only stops the SDP from
 * being the bottleneck. Video: raise the Google start/min bitrate hints
 * so 720p/1080p ramps up in ~1s instead of crawling from 100 kbps.
 */
export function tuneSdp(sdp: string, kind: CallKind): string {
  if (!sdp) return sdp;
  const opusBitrate = kind === "group" ? "64000" : "96000";
  const lines = sdp.split(/\r\n|\n/);
  const opusPayloads = new Set<string>();
  const videoPayloads = new Set<string>();
  for (const line of lines) {
    const rtp = /^a=rtpmap:(\d+)\s+([^/\s]+)/i.exec(line);
    if (!rtp) continue;
    if (/^opus$/i.test(rtp[2])) opusPayloads.add(rtp[1]);
    if (/^(vp8|vp9|h264|av1)$/i.test(rtp[2])) videoPayloads.add(rtp[1]);
  }
  return lines
    .map((line) => {
      const fmtp = /^a=fmtp:(\d+)\s/.exec(line);
      if (!fmtp) return line;
      if (opusPayloads.has(fmtp[1])) {
        return setFmtpParams(line, {
          minptime: "10",
          useinbandfec: "1",
          usedtx: "0",
          stereo: "0",
          "sprop-stereo": "0",
          maxaveragebitrate: opusBitrate,
        });
      }
      if (videoPayloads.has(fmtp[1])) {
        return setFmtpParams(line, {
          "x-google-start-bitrate": kind === "group" ? "600" : "1200",
          "x-google-min-bitrate": "150",
          "x-google-max-bitrate": kind === "group" ? "1200" : "4000",
        });
      }
      return line;
    })
    .join("\r\n");
}

/** createOffer/createAnswer result with tuned SDP, ready to setLocal. */
export function tunedDescription(desc: RTCSessionDescriptionInit, kind: CallKind): RTCSessionDescriptionInit {
  return desc.sdp ? { type: desc.type, sdp: tuneSdp(desc.sdp, kind) } : desc;
}

// ------------------------------------------------------- adaptive ladder

export type QualitySample = {
  /** Fraction of packets lost on the outbound path, 0..1 (remote-inbound-rtp). */
  lossRatio: number;
  jitterMs: number;
  rttMs: number;
  /** candidate-pair availableOutgoingBitrate, bits/s; 0 = unknown. */
  availableBitrate: number;
  /** True when the nominated pair is a TURN relay (quota-capped). */
  relay: boolean;
};

export type QualityState = { step: number; goodStreak: number };

/** Video bitrate ladder (bits/s), worst to best, for a 1-1 direct call. */
export const VIDEO_LADDER = [120_000, 250_000, 450_000, 800_000, 1_400_000, 2_200_000, 3_200_000, 4_200_000];

/**
 * Highest ladder step allowed right now. Relay and group-mesh calls are
 * capped lower: relay bytes burn free TURN quota, and a mesh sender
 * uploads one copy per peer so the per-peer budget shrinks with peers.
 */
export function maxStep(kind: CallKind, relay: boolean, peerCount: number): number {
  if (kind === "group") {
    // ~2.4 Mbps total video uplink budget shared across peers.
    const perPeer = Math.floor(2_400_000 / Math.max(1, peerCount));
    let step = 0;
    VIDEO_LADDER.forEach((bps, i) => { if (bps <= Math.max(250_000, perPeer)) step = i; });
    return relay ? Math.min(step, 3) : step;
  }
  return relay ? 5 : VIDEO_LADDER.length - 1; // relay 1-1 <= 2.2 Mbps
}

export function initialQualityState(kind: CallKind): QualityState {
  // Start mid-ladder: fast ramp on good networks, no initial freeze on bad.
  return { step: kind === "group" ? 3 : 4, goodStreak: 0 };
}

/**
 * One ladder decision from one stats sample (~every 2 s).
 * Downgrade immediately and hard on loss/jitter/starvation; upgrade one
 * step only after several consecutive clean samples.
 */
export function nextQualityState(
  state: QualityState,
  sample: QualitySample,
  kind: CallKind,
  peerCount: number,
): QualityState {
  const cap = maxStep(kind, sample.relay, peerCount);
  let step = Math.min(state.step, cap);
  const current = VIDEO_LADDER[step];
  const starved = sample.availableBitrate > 0 && sample.availableBitrate < current * 0.85;
  const bad = sample.lossRatio > 0.08 || sample.jitterMs > 90 || sample.rttMs > 450;
  const poor = sample.lossRatio > 0.03 || sample.jitterMs > 50 || sample.rttMs > 300;
  if (bad || starved) {
    // Jump straight to a rate the path can carry when we know it.
    if (sample.availableBitrate > 0) {
      let fit = 0;
      VIDEO_LADDER.forEach((bps, i) => { if (bps <= sample.availableBitrate * 0.9) fit = i; });
      step = Math.min(step - 1, fit);
    } else {
      step -= bad ? 2 : 1;
    }
    return { step: Math.max(0, step), goodStreak: 0 };
  }
  if (poor) return { step: Math.max(0, step - 1), goodStreak: 0 };
  const headroom = sample.availableBitrate === 0 || sample.availableBitrate > current * 1.35;
  const goodStreak = headroom ? state.goodStreak + 1 : 0;
  if (goodStreak >= 3 && step < cap) return { step: step + 1, goodStreak: 0 };
  return { step, goodStreak };
}

/** Sender encoding for a ladder step: bitrate + fps + resolution scale. */
export function encodingForStep(step: number): { maxBitrate: number; maxFramerate: number; scaleResolutionDownBy: number } {
  const table = [
    { maxFramerate: 15, scaleResolutionDownBy: 6 },
    { maxFramerate: 15, scaleResolutionDownBy: 4 },
    { maxFramerate: 24, scaleResolutionDownBy: 3 },
    { maxFramerate: 24, scaleResolutionDownBy: 2 },
    { maxFramerate: 30, scaleResolutionDownBy: 1.5 },
    { maxFramerate: 30, scaleResolutionDownBy: 1 },
    { maxFramerate: 30, scaleResolutionDownBy: 1 },
    { maxFramerate: 30, scaleResolutionDownBy: 1 },
  ];
  const row = table[Math.max(0, Math.min(table.length - 1, step))];
  return { maxBitrate: VIDEO_LADDER[Math.max(0, Math.min(VIDEO_LADDER.length - 1, step))], ...row };
}

/** Audio target: protect intelligibility; only trim under real loss. */
export function audioBitrate(kind: CallKind, lossRatio: number): number {
  if (lossRatio > 0.1) return 24_000;
  if (lossRatio > 0.04) return 40_000;
  return kind === "group" ? 64_000 : 96_000;
}

// ------------------------------------------------------------ runtime glue

type StatLike = Record<string, unknown> & { type?: string; id?: string };

async function sampleQuality(pc: RTCPeerConnection, prev: Map<string, { lost: number; received: number }>): Promise<QualitySample> {
  const stats = await pc.getStats();
  let lossRatio = 0;
  let dLostTotal = 0;
  let dSentTotal = 0;
  let jitterMs = 0;
  let rttMs = 0;
  let availableBitrate = 0;
  let relay = false;
  const localCandidates = new Map<string, StatLike>();
  stats.forEach((r) => {
    const s = r as unknown as StatLike;
    if (s.type === "local-candidate" && s.id) localCandidates.set(s.id, s);
  });
  stats.forEach((r) => {
    const s = r as unknown as StatLike;
    if (s.type === "remote-inbound-rtp") {
      const lost = Number(s.packetsLost || 0);
      const key = String(s.id || s.ssrc || "remote");
      const before = prev.get(key);
      // packetsLost is cumulative and can go down (duplicates); use deltas.
      const dLost = before ? Math.max(0, lost - before.lost) : 0;
      prev.set(key, { lost, received: 0 });
      if (before) dLostTotal += dLost;
      if (typeof s.jitter === "number") jitterMs = Math.max(jitterMs, s.jitter * 1000);
      if (typeof s.roundTripTime === "number") rttMs = Math.max(rttMs, s.roundTripTime * 1000);
    }
    if (s.type === "outbound-rtp" && typeof s.packetsSent === "number") {
      const key = `out:${String(s.id || s.ssrc || "out")}`;
      const before = prev.get(key);
      if (before) dSentTotal += Math.max(0, s.packetsSent - before.received);
      prev.set(key, { lost: 0, received: s.packetsSent });
    }
    if (s.type === "candidate-pair" && (s.nominated || s.state === "succeeded")) {
      if (typeof s.availableOutgoingBitrate === "number") availableBitrate = Math.max(availableBitrate, s.availableOutgoingBitrate);
      if (typeof s.currentRoundTripTime === "number") rttMs = Math.max(rttMs, s.currentRoundTripTime * 1000);
      const local = typeof s.localCandidateId === "string" ? localCandidates.get(s.localCandidateId) : undefined;
      if (local?.candidateType === "relay") relay = true;
    }
  });
  if (dSentTotal > 20) lossRatio = Math.min(1, dLostTotal / Math.max(1, dSentTotal));
  return { lossRatio, jitterMs, rttMs, availableBitrate, relay };
}

function applyStep(pc: RTCPeerConnection, kind: CallKind, state: QualityState, sample: QualitySample) {
  const enc = encodingForStep(state.step);
  pc.getSenders().forEach((sender) => {
    const trackKind = sender.track?.kind;
    if (trackKind !== "audio" && trackKind !== "video") return;
    try {
      const params = sender.getParameters();
      const encodings = params.encodings?.length ? params.encodings : [{}];
      if (trackKind === "audio") {
        params.encodings = encodings.map((e) => ({ ...e, maxBitrate: audioBitrate(kind, sample.lossRatio) }));
        (params as RTCRtpSendParameters & { priority?: string }).priority = "high";
      } else {
        const screen = sender.track?.contentHint === "detail";
        params.degradationPreference = screen ? "maintain-resolution" : state.step <= 2 ? "maintain-framerate" : "balanced";
        params.encodings = encodings.map((e) => ({
          ...e,
          maxBitrate: Math.max(30_000, Math.floor((screen ? Math.max(enc.maxBitrate, 1_500_000) : enc.maxBitrate) / encodings.length)),
          maxFramerate: screen ? 30 : enc.maxFramerate,
          scaleResolutionDownBy: screen ? 1 : enc.scaleResolutionDownBy,
          priority: "medium",
          networkPriority: "medium",
          // Temporal scalability lets the receiver/relay drop frames
          // instead of freezing under loss; ignored where unsupported.
          ...(screen ? {} : { scalabilityMode: "L1T2" }),
        } as RTCRtpEncodingParameters));
      }
      sender.setParameters(params).catch(() => {});
    } catch { /* older browser: defaults still call */ }
  });
}

/**
 * Start the adaptive controller for one peer connection. Returns a stop
 * function. `peerCount` lets group mesh shrink per-peer budget as people
 * join. Safe to call before tracks exist; it re-reads senders each tick.
 */
export function startAdaptiveQuality(
  pc: RTCPeerConnection,
  kind: CallKind,
  peerCount: () => number = () => 1,
): () => void {
  let state = initialQualityState(kind);
  let stopped = false;
  const prev = new Map<string, { lost: number; received: number }>();
  const neutral: QualitySample = { lossRatio: 0, jitterMs: 0, rttMs: 0, availableBitrate: 0, relay: false };
  applyStep(pc, kind, state, neutral);
  const iv = setInterval(() => {
    if (stopped || pc.connectionState === "closed") return;
    void sampleQuality(pc, prev)
      .then((sample) => {
        if (stopped) return;
        state = nextQualityState(state, sample, kind, Math.max(1, peerCount()));
        applyStep(pc, kind, state, sample);
      })
      .catch(() => {});
  }, 2000);
  return () => { stopped = true; clearInterval(iv); };
}

/** Low-latency playout hints on a receiver (feature-detected). */
export function tuneReceiver(receiver: RTCRtpReceiver | undefined) {
  if (!receiver) return;
  try {
    const r = receiver as RTCRtpReceiver & { jitterBufferTarget?: number | null; playoutDelayHint?: number | null };
    if ("jitterBufferTarget" in r) r.jitterBufferTarget = 60;
    if ("playoutDelayHint" in r) r.playoutDelayHint = 0.06;
  } catch { /* hints only */ }
}

/**
 * Keep the screen awake during a call (video especially) and re-acquire
 * after the tab/app returns to foreground. Returns a release function.
 */
export function holdWakeLock(): () => void {
  type WakeLockSentinelLike = { release: () => Promise<void>; addEventListener?: (t: string, cb: () => void) => void };
  const nav = typeof navigator !== "undefined"
    ? (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<WakeLockSentinelLike> } })
    : null;
  if (!nav?.wakeLock) return () => {};
  let sentinel: WakeLockSentinelLike | null = null;
  let stopped = false;
  const acquire = () => {
    if (stopped || sentinel || (typeof document !== "undefined" && document.hidden)) return;
    nav.wakeLock!.request("screen")
      .then((s) => {
        if (stopped) { void s.release().catch(() => {}); return; }
        sentinel = s;
        s.addEventListener?.("release", () => { sentinel = null; });
      })
      .catch(() => {});
  };
  const onVis = () => { if (!document.hidden) acquire(); };
  acquire();
  document.addEventListener("visibilitychange", onVis);
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVis);
    void sentinel?.release().catch(() => {});
    sentinel = null;
  };
}
