import { NextResponse } from "next/server";
import { AiError, requireUser, setupError } from "../../../../../lib/ai-server";

// Streams a finished Veo file through our server so the API key never reaches the browser.
export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: Request) {
  try {
    await requireUser(req);
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw setupError();
    const rawUri = new URL(req.url).searchParams.get("uri") || "";
    let uri: URL;
    try { uri = new URL(rawUri); } catch { return NextResponse.json({ error: "Invalid video file." }, { status: 400 }); }
    if (
      uri.protocol !== "https:" ||
      uri.hostname !== "generativelanguage.googleapis.com" ||
      uri.username || uri.password ||
      !(uri.pathname.startsWith("/v1beta/") || uri.pathname.startsWith("/download/"))
    ) {
      return NextResponse.json({ error: "Invalid video file." }, { status: 400 });
    }
    const res = await fetch(uri, { headers: { "x-goog-api-key": key }, redirect: "follow" });
    if (!res.ok || !res.body) return NextResponse.json({ error: "Video file is no longer available." }, { status: 502 });
    return new NextResponse(res.body, {
      headers: {
        "content-type": res.headers.get("content-type") || "video/mp4",
        "cache-control": "private, max-age=3600",
        ...(res.headers.get("content-length") ? { "content-length": res.headers.get("content-length")! } : {}),
        "accept-ranges": "none",
      },
    });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Video download failed." }, { status: 500 });
  }
}
