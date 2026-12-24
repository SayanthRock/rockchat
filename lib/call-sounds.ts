// Zero-dependency Web Audio call sound engine for ROCK CHAT.
// Generates warm, iOS-style call tones offline with no external audio files:
//   - Incoming ringtone (melodic bell/marimba loop)
//   - Outgoing calling / ringback tone (soft dual-tone pulse)
//   - Network ping (connected / reconnecting warning / recovered)
//   - Call end / cut tone (descending 3-note hang-up chime)

type AudioCtxCtor = typeof AudioContext;

let sfxCtx: AudioContext | null = null;
let loopCtx: AudioContext | null = null;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let loopKind: "ringtone" | "calling" | null = null;
const lastPingAt: Record<string, number> = {};

function getAudioCtor(): AudioCtxCtor | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: AudioCtxCtor }).webkitAudioContext ||
    null
  );
}

function getSfxContext(): AudioContext | null {
  const Ctor = getAudioCtor();
  if (!Ctor) return null;
  if (!sfxCtx || sfxCtx.state === "closed") {
    try {
      sfxCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sfxCtx.state !== "running") {
    sfxCtx.resume().catch(() => {});
  }
  return sfxCtx;
}

/** Call on user gestures and visibilitychange so iOS Safari unlocks/recovers audio (handles "interrupted" state). */
export function unlockCallAudio(): void {
  const ctx = getSfxContext();
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
  if (loopCtx && loopCtx.state !== "closed" && loopCtx.state !== "running") {
    loopCtx.resume().catch(() => {});
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  type: OscillatorType = "sine",
  filterFreq = 2600
): void {
  const t0 = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(filterFreq, t0);

  // Soft attack + smooth exponential tail prevents clicks/pops.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + Math.min(0.025, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  osc.connect(filter).connect(gain).connect(ctx.destination);
  osc.onended = () => {
    try { osc.disconnect(); filter.disconnect(); gain.disconnect(); } catch { /* already disconnected */ }
  };
  osc.start(t0);
  osc.stop(t0 + duration + 0.03);
}

function triggerRingtonePhrase(ctx: AudioContext): void {
  // Warm marimba/bell motif (F5 - A5 - C6 - A5 - G5 - F5)
  const notes: Array<[number, number, number]> = [
    [698.46, 0.0, 0.24],
    [880.0, 0.14, 0.24],
    [1046.5, 0.28, 0.34],
    [880.0, 0.56, 0.2],
    [783.99, 0.72, 0.22],
    [698.46, 0.9, 0.42],
  ];
  for (const [freq, at, dur] of notes) {
    playTone(ctx, freq, at, dur, 0.075, "triangle", 2200);
    playTone(ctx, freq * 2, at, dur * 0.65, 0.022, "sine", 3200);
  }
  try {
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([260, 140, 260]);
  } catch {
    /* vibration unavailable */
  }
}

function triggerCallingPulse(ctx: AudioContext): void {
  // Soft North-American / universal style dual-tone ringback (440 + 480 Hz)
  const dur = 1.35;
  const t0 = ctx.currentTime;
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1400, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(0.048, t0 + 0.06);
  gain.gain.setValueAtTime(0.048, t0 + dur - 0.12);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  o1.type = "sine";
  o2.type = "sine";
  o1.frequency.setValueAtTime(440, t0);
  o2.frequency.setValueAtTime(480, t0);

  o1.connect(filter);
  o2.connect(filter);
  filter.connect(gain).connect(ctx.destination);

  o1.onended = () => {
    try { o1.disconnect(); o2.disconnect(); filter.disconnect(); gain.disconnect(); } catch { /* already disconnected */ }
  };
  o1.start(t0);
  o2.start(t0);
  o1.stop(t0 + dur + 0.04);
  o2.stop(t0 + dur + 0.04);
}

export function stopCallLoop(): void {
  const hadLoop = Boolean(loopTimer || loopCtx || loopKind);
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  loopKind = null;
  if (loopCtx) {
    const ctx = loopCtx;
    loopCtx = null;
    ctx.close().catch(() => {});
  }
  try {
    if (hadLoop && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(0);
  } catch {
    /* ignore */
  }
}

export function startRingtone(): void {
  if (loopKind === "ringtone" && loopCtx && loopCtx.state !== "closed") return;
  stopCallLoop();
  const Ctor = getAudioCtor();
  if (!Ctor) return;
  try {
    const ctx = new Ctor();
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    loopCtx = ctx;
    loopKind = "ringtone";
    triggerRingtonePhrase(ctx);
    loopTimer = setInterval(() => {
      if (loopCtx !== ctx || ctx.state === "closed") return;
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      triggerRingtonePhrase(ctx);
    }, 2800);
  } catch {
    stopCallLoop();
  }
}

export function startCallingTone(): void {
  if (loopKind === "calling" && loopCtx && loopCtx.state !== "closed") return;
  stopCallLoop();
  const Ctor = getAudioCtor();
  if (!Ctor) return;
  try {
    const ctx = new Ctor();
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    loopCtx = ctx;
    loopKind = "calling";
    triggerCallingPulse(ctx);
    loopTimer = setInterval(() => {
      if (loopCtx !== ctx || ctx.state === "closed") return;
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      triggerCallingPulse(ctx);
    }, 3600);
  } catch {
    stopCallLoop();
  }
}

export type NetworkPingKind = "connected" | "warning" | "recovered";

/**
 * Plays a crisp network status ping:
 *   - "connected": bright rising 2-note chime when call links up
 *   - "warning": muted double ping when network drops / reconnecting
 *   - "recovered": light single ping when connection stabilizes again
 */
export function playNetworkPing(kind: NetworkPingKind = "connected"): void {
  const now = Date.now();
  const cooldown = kind === "warning" ? 3000 : 800;
  if (now - (lastPingAt[kind] || 0) < cooldown) return;
  lastPingAt[kind] = now;

  const ctx = getSfxContext();
  if (!ctx) return;
  try {
    if (kind === "connected") {
      playTone(ctx, 659.25, 0.0, 0.16, 0.075, "sine", 2800); // E5
      playTone(ctx, 987.77, 0.1, 0.28, 0.065, "sine", 3200); // B5
    } else if (kind === "warning") {
      playTone(ctx, 440.0, 0.0, 0.15, 0.065, "triangle", 1600); // A4
      playTone(ctx, 349.23, 0.17, 0.22, 0.06, "triangle", 1400); // F4
    } else {
      playTone(ctx, 783.99, 0.0, 0.22, 0.065, "sine", 3000); // G5
    }
  } catch {
    /* ignore audio errors */
  }
}

/**
 * Plays a smooth descending 3-tone hang-up chime when you cut, decline,
 * or the other person ends the call. Uses the shared SFX context so it
 * finishes cleanly even while WebRTC teardown runs immediately.
 */
export function playEndCallSound(): void {
  const now = Date.now();
  if (now - (lastPingAt.end || 0) < 400) return;
  lastPingAt.end = now;

  const ctx = getSfxContext();
  if (!ctx) return;
  try {
    playTone(ctx, 659.25, 0.0, 0.15, 0.07, "sine", 2000); // E5
    playTone(ctx, 523.25, 0.11, 0.17, 0.065, "sine", 1800); // C5
    playTone(ctx, 392.0, 0.23, 0.3, 0.06, "sine", 1600); // G4
  } catch {
    /* ignore audio errors */
  }
}
