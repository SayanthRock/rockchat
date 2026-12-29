"use client";
import { trackEvent } from "@/lib/analytics";
import { useEffect, useState } from "react";
import { CheckCircle2, Download, MoreVertical, Share, Smartphone } from "lucide-react";
import { APK_VERSION } from "@/lib/version";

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
    <div className="download-app-box">
      {apkUrl && (
        <a href={apkUrl} download="rockchat.apk" onClick={() => trackEvent("download_apk", "apk")} className="profile-btn profile-btn-primary download-app-btn">
          <Download size={18} aria-hidden="true" />
          <span>Download App v{APK_VERSION} · APK download ചെയ്യൂ</span>
        </a>
      )}
      {!standalone && (
        <button
          type="button"
          className={apkUrl ? "profile-btn download-app-btn" : "profile-btn profile-btn-primary download-app-btn"}
          onClick={() => { trackEvent("install_app_click", "pwa"); void installPwa(); }}
        >
          <Smartphone size={18} aria-hidden="true" />
          <span>App install ചെയ്യൂ · Install App</span>
        </button>
      )}
      {standalone && (
        <p className="download-app-note">
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>App ആയി install ചെയ്തിട്ടുണ്ട് / Already installed as an app.</span>
        </p>
      )}
      {apkUrl && (
        <p className="download-app-sub">
          APK v{APK_VERSION} download ചെയ്ത് open ചെയ്യൂ. Phone ചോദിച്ചാൽ “Install anyway / Allow” തൊടൂ. പഴയ app update ആകുന്നില്ലെങ്കിൽ അത് uninstall ചെയ്ത് പുതിയത് install ചെയ്യൂ, വീണ്ടും Google login ചെയ്യണം. / Download APK v{APK_VERSION}, open it, and allow install if your phone asks. If the old app will not update, uninstall it first, then install this one and sign in with Google again.
        </p>
      )}
      {showSteps && (
        <div role="status" className="download-app-steps">
          <strong>App install ചെയ്യാൻ / To install:</strong>
          <span>
            Android Chrome: മുകളിൽ <MoreVertical size={13} aria-hidden="true" /> menu → <b>Install app</b> അല്ലെങ്കിൽ <b>Add to Home screen</b> തൊടൂ.
          </span>
          <span>
            iPhone Safari: <b>Share</b> <Share size={13} aria-hidden="true" /> button → <b>Add to Home Screen</b> തൊടൂ.
          </span>
          <span>എന്നിട്ട് home screen-ൽ നിന്ന് ROCK CHAT app തുറക്കൂ.</span>
        </div>
      )}
    </div>
  );
}
