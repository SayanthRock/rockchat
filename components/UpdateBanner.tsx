"use client";
import { useCallback, useEffect, useState } from "react";
import { APP_VERSION } from "../lib/version";
import { ArrowUpCircle } from "lucide-react";

async function hardReload(build: string) {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  try { localStorage.setItem("rockchat-build", build); } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set("v", build.slice(0, 8));
  window.location.replace(url.toString());
}

type VersionInfo = { build: string; version: string };

async function fetchVersion(): Promise<VersionInfo> {
  const r = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) return { build: "", version: "" };
  const d = await r.json();
  return { build: String(d.build || ""), version: String(d.version || "") };
}

function seenBuild(): string {
  try { return localStorage.getItem("rockchat-build") || ""; } catch { return ""; }
}

/**
 * An update exists when the deployed version differs from the version
 * bundled in this (possibly cached) page, or when the deployed build
 * differs from the build this browser last loaded. Checking the version
 * too means a stale cached page still learns the new version number
 * instead of showing a blank/old one.
 */
function isUpdate(info: VersionInfo): boolean {
  if (!info.build || info.build === "dev") return false;
  if (info.version && info.version !== APP_VERSION) return true;
  const seen = seenBuild();
  return !!seen && seen !== info.build;
}

/** Settings-ൽ മാത്രം: version + build + update check. Floating pill ഇല്ല. */
export function SettingsVersion() {
  const [info, setInfo] = useState<VersionInfo>({ build: "", version: "" });
  const [state, setState] = useState<"idle" | "checking" | "latest" | "update" | "error">("idle");
  const check = useCallback(async () => {
    setState("checking");
    try {
      const current = await fetchVersion();
      if (!current.build || current.build === "dev") { setState("error"); return; }
      setInfo(current);
      if (!seenBuild()) { try { localStorage.setItem("rockchat-build", current.build); } catch {} }
      setState(isUpdate(current) ? "update" : "latest");
    } catch { setState("error"); }
  }, []);
  useEffect(() => { check(); }, [check]);
  // Show the deployed (server) version, not only the version bundled in a
  // possibly cached page. The bundled version is named when it is older.
  const shownVersion = info.version || APP_VERSION;
  const bundledOlder = !!info.version && info.version !== APP_VERSION;
  return (
 <div className="rock-version-card">
 <div className="rock-version-icon" aria-hidden="true">R</div>
 <div className="rock-version-copy">
 <strong>ROCK CHAT v{shownVersion}</strong>
 <span>{info.build ? `Build ${info.build.slice(0, 7)} · ` : ""}{state === "checking" ? "Update check ചെയ്യുന്നു…" : state === "update" ? `പുതിയ update വന്നിട്ടുണ്ട്${bundledOlder ? ` (ഈ page-ൽ v${APP_VERSION})` : ""}` : state === "latest" ? "ഏറ്റവും പുതിയ version ആണ് " : state === "error" ? "Check ചെയ്യാൻ പറ്റിയില്ല, വീണ്ടും നോക്കൂ" : "Version വിവരം"}</span>
 </div>
      {state === "update" && info.build
        ? <button type="button" className="rock-update-btn" onClick={() => hardReload(info.build)}>Update ചെയ്യൂ</button>
        : <button type="button" className="rock-version-check" disabled={state === "checking"} onClick={check}>{state === "checking" ? "നോക്കുന്നു…" : "Update check"}</button>}
 </div>
  );
}

export default function UpdateBanner() {
  const [update, setUpdate] = useState<VersionInfo>({ build: "", version: "" });
  const [later, setLater] = useState(false);
  const check = useCallback(async () => {
    try {
      const current = await fetchVersion();
      if (!current.build || current.build === "dev") return;
      if (!seenBuild()) { try { localStorage.setItem("rockchat-build", current.build); } catch {} }
      if (isUpdate(current)) setUpdate(current);
    } catch {}
  }, []);
  useEffect(() => {
    check();
    const id = setInterval(check, 60000);
    const onVis = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [check]);
  if (!update.build || later) return null;
  return (
 <div role="alert" className="rock-update-banner">
 <div className="rock-update-icon" aria-hidden="true"><ArrowUpCircle size={22} /></div>
 <div className="rock-update-copy">
 <strong>പുതിയ update വന്നിട്ടുണ്ട്{update.version ? ` · v${update.version}` : ""}</strong>
 <span>ROCK CHAT{update.version ? ` v${update.version}` : " പുതിയ version"} തയ്യാറാണ്. Update ചെയ്താൽ പുതിയത് കിട്ടും.</span>
 </div>
 <div className="rock-update-actions">
 <button type="button" className="rock-update-btn" onClick={() => hardReload(update.build)}>Update ചെയ്യൂ</button>
 <button type="button" className="rock-update-later" onClick={() => setLater(true)}>പിന്നീട്</button>
 </div>
 </div>
  );
}
