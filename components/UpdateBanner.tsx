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

export default function UpdateBanner() {
  const [update, setUpdate] = useState<string>("");
  const [build, setBuild] = useState<string>("");
  const check = useCallback(async () => {
    try {
      const r = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      const current = String(d.build || "");
      if (!current || current === "dev") return;
      setBuild(current);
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
  return (
    <>
      <button type="button" aria-label="ROCK CHAT version, update check ചെയ്യൂ"
        onClick={() => (update ? hardReload(update) : check())}
        style={{ position: "fixed", left: 10, bottom: "calc(env(safe-area-inset-bottom, 0px) + 86px)", zIndex: 9998, minHeight: 32, padding: "6px 10px", borderRadius: 999, border: "1px solid rgba(255,255,255,.35)", background: "rgba(10,20,30,.72)", color: "#fff", fontSize: 12, backdropFilter: "blur(10px)" }}>
        v{APP_VERSION}{build ? ` · ${build.slice(0, 7)}` : ""}
      </button>
      {update && (
        <div role="alert" style={{ position: "fixed", left: 12, right: 12, bottom: "calc(env(safe-area-inset-bottom, 0px) + 126px)", zIndex: 9999, padding: 14, borderRadius: 20, background: "#06281d", color: "#fff", boxShadow: "0 12px 40px rgba(0,0,0,.35)", display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ fontSize: 15 }}>പുതിയ update വന്നിട്ടുണ്ട്</strong>
          <button type="button" onClick={() => hardReload(update)} style={{ minHeight: 44, padding: "10px 16px", borderRadius: 999, border: 0, background: "#00c853", color: "#fff", fontWeight: 700 }}>Update ചെയ്യൂ</button>
        </div>
      )}
    </>
  );
}
