import { ImageResponse } from "next/og";

// Same logo everywhere: the /icon.svg design as PNG.
// Chrome needs 192/512 PNG icons for PWA install (SVG alone is not enough).
export const runtime = "edge";

export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size } = await ctx.params;
  const maskable = size === "maskable";
  const px = maskable ? 512 : Math.min(512, Math.max(48, parseInt(size, 10) || 192));
  const pad = maskable ? px * 0.12 : 0;
  const inner = px - pad * 2;
  const bubbleW = inner * 0.78;
  const bubbleH = inner * 0.58;
  return new ImageResponse(
    (
      <div
        style={{
          width: px,
          height: px,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg,#00c853 0%,#00bfa5 55%,#2979ff 100%)",
          borderRadius: maskable ? 0 : inner * 0.28,
        }}
      >
        <div
          style={{
            position: "relative",
            width: bubbleW,
            height: bubbleH,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#ffffff",
            borderRadius: bubbleH * 0.28,
          }}
        >
          <div style={{ fontSize: bubbleH * 0.72, fontWeight: 900, color: "#00897b", lineHeight: 1 }}>R</div>
          <div
            style={{
              position: "absolute",
              right: -bubbleW * 0.06,
              top: -bubbleH * 0.16,
              width: bubbleH * 0.3,
              height: bubbleH * 0.3,
              borderRadius: "50%",
              background: "#00e676",
              border: `${Math.max(2, px * 0.012)}px solid #ffffff`,
            }}
          />
        </div>
      </div>
    ),
    { width: px, height: px, headers: { "Cache-Control": "public, max-age=86400, immutable" } }
  );
}
