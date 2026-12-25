import { NextResponse } from "next/server";
import { AiError, rateLimit, requireUser } from "../../../../lib/ai-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Story music search via Jamendo (Creative Commons / royalty-free catalog).
// Instagram/Malayalam film songs are label-licensed and cannot be used
// legally for free, so ROCK CHAT offers Jamendo tracks (artist credit +
// backlink shown in the story viewer, per Jamendo terms) plus the user's
// own uploaded audio.
//
// Owner setup (one time, free): register at developer.jamendo.com, create
// an app, put its client_id in Vercel env as JAMENDO_CLIENT_ID (server
// only). Until then this route returns configured:false and the picker
// shows setup steps while own-audio upload keeps working.
type Track = { id: string; title: string; artist: string; streamUrl: string; pageUrl: string; duration: number };

export async function GET(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "music", 30);
    const clientId = (process.env.JAMENDO_CLIENT_ID || "").trim();
    if (!clientId) return NextResponse.json({ configured: false, tracks: [] });
    const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 80);
    const params = new URLSearchParams({
      client_id: clientId,
      format: "json",
      limit: "20",
      audioformat: "mp32",
      include: "musicinfo",
      order: "popularity_total",
    });
    if (q) params.set("search", q);
    const res = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params.toString()}`, {
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      results?: { id?: string; name?: string; artist_name?: string; audio?: string; shareurl?: string; duration?: number }[];
    };
    if (!res.ok || !Array.isArray(data.results)) {
      return NextResponse.json({ configured: true, tracks: [], error: "Music search failed — വീണ്ടും try ചെയ്യൂ / try again." }, { status: 502 });
    }
    const tracks: Track[] = data.results
      .filter((t) => t.audio && t.name)
      .map((t) => ({
        id: String(t.id || t.audio),
        title: String(t.name).slice(0, 200),
        artist: String(t.artist_name || "Jamendo artist").slice(0, 200),
        streamUrl: String(t.audio).slice(0, 1000),
        pageUrl: String(t.shareurl || "https://www.jamendo.com").slice(0, 1000),
        duration: Number(t.duration) || 0,
      }));
    return NextResponse.json({ configured: true, tracks });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Music search failed — വീണ്ടും try ചെയ്യൂ / try again." }, { status: 500 });
  }
}
