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

/** Settings-ൽ മാത്രം: version + build + update check. Floating pill ഇല്ല. */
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
        <span>{build ? `Build ${build.slice(0, 7)} · ` : ""}{state === "checking" ? "Update check ചെയ്യുന്നു…" : state === "update" ? "പുതിയ update വന്നിട്ടുണ്ട്" : state === "latest" ? "ഏറ്റവും പുതിയ version ആണ് ✅" : state === "error" ? "Check ചെയ്യാൻ പറ്റിയില്ല, വീണ്ടും നോക്കൂ" : "Version വിവരം"}</span>
      </div>
      {state === "update" && build
        ? <button type="button" className="rock-update-btn" onClick={() => hardReload(build)}>Update ചെയ്യൂ</button>
        : <button type="button" className="rock-version-check" disabled={state === "checking"} onClick={check}>{state === "checking" ? "നോക്കുന്നു…" : "Update check"}</button>}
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
        <strong>പുതിയ update വന്നിട്ടുണ്ട്</strong>
        <span>ROCK CHAT പുതിയ version തയ്യാറാണ്. Update ചെയ്താൽ പുതിയത് കിട്ടും.</span>
      </div>
      <div className="rock-update-actions">
        <button type="button" className="rock-update-btn" onClick={() => hardReload(update)}>Update ചെയ്യൂ</button>
        <button type="button" className="rock-update-later" onClick={() => setLater(true)}>പിന്നീട്</button>
      </div>
    </div>
  );
}
