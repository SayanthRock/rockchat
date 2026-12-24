import { ImageResponse } from "next/og";

// PWA install screenshots (manifest): branded app preview PNG.
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const wide = name === "wide";
  const startup = name === "startup";
  const ai = name === "ai";
  const W = startup ? 1290 : wide ? 1280 : 720;
  const H = startup ? 2796 : wide ? 720 : 1280;
  const title = ai ? "ROCK AI" : "ROCK CHAT";
  const sub = ai ? "Chat · Image · Voice — free" : "Chat, call, story — free, for everyone";
  const rows = ai
    ? ["Ask anything", "Malayalam · English · Hindi", "Image generation", "Natural voice"]
    : ["Chats & groups", "Voice & video calls", "Stories & feed", "End-to-end encrypted DMs"];
  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", justifyContent: "center", padding: wide ? 80 : 64, background: "linear-gradient(150deg,#06281c 0%,#0b0e14 55%,#0a1e3f 100%)", color: "#fff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div style={{ width: 120, height: 120, borderRadius: 34, background: "linear-gradient(135deg,#00c853,#00bfa5 55%,#2979ff)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 64, fontWeight: 900 }}>R</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: wide ? 72 : 64, fontWeight: 900 }}>{title}</div>
            <div style={{ fontSize: 30, opacity: 0.85 }}>{sub}</div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22, marginTop: 64 }}>
          {rows.map((r) => (
            <div key={r} style={{ display: "flex", alignItems: "center", gap: 18, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 28, padding: "26px 32px", fontSize: 34, fontWeight: 700 }}>
              <div style={{ width: 18, height: 18, borderRadius: 9, background: "#00e676" }} />
              {r}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 56, fontSize: 28, opacity: 0.75 }}>Connect Beyond Limits · Made by Sayanth Rock</div>
      </div>
    ),
    { width: W, height: H }
  );
}
