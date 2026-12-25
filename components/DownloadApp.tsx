"use client";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// "Download App" inside the website: direct APK download when an APK is
// actually deployed (NEXT_PUBLIC_APK_URL, or /rockchat.apk in public/),
// otherwise the PWA install prompt, otherwise short install steps.
// Never links an APK that does not exist.
export default function DownloadApp({ compact = false }: { compact?: boolean }) {
  const [apkUrl, setApkUrl] = useState<string>("");
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [standalone, setStandalone] = useState(false);

  useEffect(() => {
    setStandalone(window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
    const envUrl = (process.env.NEXT_PUBLIC_APK_URL || "").trim();
    if (envUrl) setApkUrl(envUrl);
    else {
      // Only offer the APK button if the file is really deployed.
      fetch("/rockchat.apk", { method: "HEAD" })
        .then((r) => { if (r.ok && !(r.headers.get("content-type") || "").includes("text/html")) setApkUrl("/rockchat.apk"); })
        .catch(() => {});
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setPromptEvent(e as InstallPromptEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  async function installPwa() {
    if (promptEvent) {
      try { await promptEvent.prompt(); await promptEvent.userChoice; setPromptEvent(null); return; } catch { /* fall through to steps */ }
    }
    setShowSteps((v) => !v);
  }

  if (standalone && compact) return null;
  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "center", width: "100%" }}>
      {apkUrl && (
        <a href={apkUrl} download="rockchat.apk" className="send-btn"
          style={{ width: "100%", maxWidth: 360, minHeight: 52, display: "grid", placeItems: "center", textDecoration: "none", fontWeight: 900, fontSize: 16, borderRadius: 16 }}>
          ⬇️ Download App · APK download ചെയ്യൂ
        </a>
      )}
      {!standalone && (
        <button type="button" className={apkUrl ? "profile-btn profile-btn-wide" : "send-btn"} onClick={installPwa}
          style={apkUrl ? { maxWidth: 360 } : { width: "100%", maxWidth: 360, minHeight: 52, fontWeight: 900, fontSize: 16, borderRadius: 16 }}>
          📲 App install ചെയ്യൂ · Install App
        </button>
      )}
      {standalone && <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>✅ App ആയി install ചെയ്തിട്ടുണ്ട് / Already installed as an app.</p>}
      {apkUrl && <p style={{ color: "var(--muted)", margin: 0, fontSize: 12.5, lineHeight: 1.6 }}>APK download ചെയ്ത് open ചെയ്യൂ. Phone ചോദിച്ചാൽ “Install anyway / Allow” തൊടൂ. / Download the APK, open it, and allow install if your phone asks.</p>}
      {showSteps && (
        <div role="status" style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.7, textAlign: "left", maxWidth: 360 }}>
          <strong style={{ color: "var(--text)" }}>App install ചെയ്യാൻ / To install:</strong><br />
          📱 Android Chrome: മുകളിൽ ⋮ menu → <b>Install app</b> അല്ലെങ്കിൽ <b>Add to Home screen</b> തൊടൂ.<br />
          🍎 iPhone Safari: <b>Share</b> button → <b>Add to Home Screen</b> തൊടൂ.<br />
          എന്നിട്ട് home screen-ൽ നിന്ന് ROCK CHAT app തുറക്കൂ.
        </div>
      )}
    </div>
  );
}
