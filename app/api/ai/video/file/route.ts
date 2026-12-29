import { NextResponse } from "next/server";
import { AiError, rateLimit, requireUser, setupError } from "../../../../../lib/ai-server";
import { geminiApiKey } from "../../../../../lib/gemini";

// Streams a finished Veo file through our server so the API key never reaches the browser.
export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "video-file", 10);
    const key = geminiApiKey();
    if (!key) throw setupError();
    const rawUri = new URL(req.url).searchParams.get("uri") || "";
    let uri: URL;
    try { uri = new URL(rawUri); } catch { return NextResponse.json({ error: "Invalid video file." }, { status: 400 }); }
    // Only a generated-file download may be proxied. The old check accepted
    // any /v1beta/ path, so any signed-in user could read e.g. the file or
    // model list under the owner's server key — an open GET proxy.
    const fileDownload =
      /^\/v1beta\/files\/[A-Za-z0-9._-]+:download$/.test(uri.pathname) ||
      /^\/download\/v1beta\/files\/[A-Za-z0-9._-]+(:download)?$/.test(uri.pathname);
    if (
      uri.protocol !== "https:" ||
      uri.hostname !== "generativelanguage.googleapis.com" ||
      uri.username || uri.password ||
      !fileDownload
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
