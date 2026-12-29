import { NextResponse } from "next/server";
import { AiError, friendlyAiError, rateLimit, requireUser, setupError } from "../../../../lib/ai-server";
import { geminiApiKey } from "../../../../lib/gemini";

// ROCK AI video via Google Veo (Gemini API). This is a paid/limited feature:
// without GEMINI_API_KEY (or without Veo access on that key) it returns an
// honest setup error instead of a fake video.
export const runtime = "nodejs";
export const maxDuration = 60;

function videoModel() {
  const configured = process.env.GEMINI_VIDEO_MODEL || "";
  return /^[A-Za-z0-9._-]+$/.test(configured) ? configured : "veo-3.1-fast-generate-001"; // stable ID; -preview IDs were retired
}

function safeOperation(value: string): string | null {
  // Only a Veo job name (models/<model>/operations/<id>) may be polled.
  // The old check accepted any path segments, so a signed-in user could
  // GET arbitrary Gemini API paths under the owner's server key.
  if (!/^models\/[A-Za-z0-9._-]+\/operations\/[A-Za-z0-9._-]+$/.test(value)) return null;
  return value.split("/").map(encodeURIComponent).join("/");
}

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "video", 2);
    const key = geminiApiKey();
    if (!key) throw setupError();
    const raw = await req.json().catch(() => ({}));
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as { prompt?: unknown; aspectRatio?: string };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 2000) : "";
    if (!prompt) return NextResponse.json({ error: "Describe the video first." }, { status: 400 });
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${videoModel()}:predictLongRunning`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { aspectRatio: body.aspectRatio === "9:16" ? "9:16" : "16:9" },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: friendlyAiError(data?.error?.message || `Veo ${res.status} permission`, "video") },
        { status: 502 },
      );
    }
    if (!data?.name) return NextResponse.json({ error: "Video provider returned no job. Try again." }, { status: 502 });
    return NextResponse.json({ operation: data.name, status: "processing" });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "ROCK AI video failed. Try again." }, { status: 500 });
  }
}

// Poll a video job: GET /api/ai/video?operation=<name from POST>
export async function GET(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "video-poll", 30);
    const key = geminiApiKey();
    if (!key) throw setupError();
    const operation = safeOperation(new URL(req.url).searchParams.get("operation") || "");
    if (!operation) return NextResponse.json({ error: "Invalid video job." }, { status: 400 });
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${operation}`, {
      headers: { "x-goog-api-key": key },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return NextResponse.json({ error: friendlyAiError(data?.error?.message || "video check failed", "video") }, { status: 502 });
    if (!data?.done) return NextResponse.json({ status: "processing" });
    const uri =
      data?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ||
      data?.response?.generatedVideos?.[0]?.video?.uri || "";
    if (!uri) return NextResponse.json({ error: friendlyAiError(data?.error?.message || "video no file", "video") }, { status: 502 });
    // The provider URI needs the API key, so hand back our own proxy URL.
    return NextResponse.json({ status: "done", videoUrl: `/api/ai/video/file?uri=${encodeURIComponent(uri)}` });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "ROCK AI video check failed." }, { status: 500 });
  }
}
