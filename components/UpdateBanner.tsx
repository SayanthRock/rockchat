"use client";
import { useCallback, useEffect, useState } from "react";
import { APP_VERSION } from "../lib/version";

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

async function fetchBuild(): Promise<string> {
  const r = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) return "";
  const d = await r.json();
  return String(d.build || "");
}

/** Settings only: version + build + update check. No floating pill. */
export function SettingsVersion() {
  const [build, setBuild] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "latest" | "update" | "error">("idle");
  const check = useCallback(async () => {
    setState("checking");
    try {
      const current = await fetchBuild();
      if (!current || current === "dev") { setState("error"); return; }
      setBuild(current);
      let seen = "";
      try { seen = localStorage.getItem("rockchat-build") || ""; } catch {}
      if (!seen) { try { localStorage.setItem("rockchat-build", current); } catch {} setState("latest"); return; }
      setState(seen !== current ? "update" : "latest");
    } catch { setState("error"); }
  }, []);
  useEffect(() => { check(); }, [check]);
  return (
    <div className="rock-version-card">
      <div className="rock-version-icon" aria-hidden="true">R</div>
      <div className="rock-version-copy">
        <strong>ROCK CHAT v{APP_VERSION}</strong>
        <span>{build ? `Build ${build.slice(0, 7)} · ` : ""}{state === "checking" ? "Checking for updates…" : state === "update" ? "New update available" : state === "latest" ? "Latest version ✅" : state === "error" ? "Could not check, try again" : "Version info"}</span>
      </div>
      {state === "update" && build
        ? <button type="button" className="rock-update-btn" onClick={() => hardReload(build)}>Update</button>
        : <button type="button" className="rock-version-check" disabled={state === "checking"} onClick={check}>{state === "checking" ? "Checking…" : "Update check"}</button>}
    </div>
  );
}

export default function UpdateBanner() {
  const [update, setUpdate] = useState("");
  const [later, setLater] = useState(false);
  const check = useCallback(async () => {
    try {
      const current = await fetchBuild();
      if (!current || current === "dev") return;
      let seen = "";
      try { seen = localStorage.getItem("rockchat-build") || ""; } catch {}
      if (!seen) { try { localStorage.setItem("rockchat-build", current); } catch {} return; }
      if (seen !== current) setUpdate(current);
    } catch {}
  }, []);
  useEffect(() => {
    check();
    const id = setInterval(check, 60000);
    const onVis = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [check]);
  if (!update || later) return null;
  return (
    <div role="alert" className="rock-update-banner">
      <div className="rock-update-icon" aria-hidden="true">⬆️</div>
      <div className="rock-update-copy">
        <strong>New update available</strong>
        <span>A new ROCK CHAT version is ready. Update to get it.</span>
      </div>
      <div className="rock-update-actions">
        <button type="button" className="rock-update-btn" onClick={() => hardReload(update)}>Update</button>
        <button type="button" className="rock-update-later" onClick={() => setLater(true)}>Later</button>
      </div>
    </div>
  );
}
