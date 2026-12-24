// Shared in-call speaker/earpiece handling for 1-1 and group calls.
// Browsers/WebViews differ: some can route to a named output with
// setSinkId, many phones cannot. In that case volume is the honest
// fallback, and a future native APK bridge can do real routing.
type SinkElement = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
type NativeAudioBridge = { setSpeakerphoneOn?: (on: boolean) => void; setSpeaker?: (on: boolean) => void };

export function nativeSpeakerBridge(on: boolean): boolean {
  try {
    const bridge = (window as unknown as { RockAndroid?: NativeAudioBridge }).RockAndroid;
    if (bridge?.setSpeakerphoneOn) { bridge.setSpeakerphoneOn(on); return true; }
    if (bridge?.setSpeaker) { bridge.setSpeaker(on); return true; }
  } catch { /* bridge unavailable */ }
  return false;
}

export async function applySpeakerToMedia(
  elements: Iterable<HTMLMediaElement>,
  speakerOn: boolean,
  volume: number,
): Promise<boolean> {
  const list = Array.from(elements);
  const targetVolume = speakerOn ? Math.max(volume, 0.9) : Math.min(volume, 0.3);
  let routed = nativeSpeakerBridge(speakerOn);
  let pick: MediaDeviceInfo | undefined;
  try {
    if (navigator.mediaDevices?.enumerateDevices) {
      const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audiooutput");
      pick = speakerOn
        ? outs.find(d => /speaker/i.test(d.label))
        : outs.find(d => /earpiece|receiver/i.test(d.label));
    }
  } catch { /* labels/routing unavailable */ }
  for (const el of list) {
    el.muted = false;
    el.volume = targetVolume;
    el.play().catch(() => {});
    const sink = el as SinkElement;
    if (pick && sink.setSinkId) {
      try { await sink.setSinkId(pick.deviceId); routed = true; } catch { /* keep volume fallback */ }
    }
  }
  return routed;
}
