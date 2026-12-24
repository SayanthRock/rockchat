import { NextResponse } from "next/server";
import { AiError, rateLimit, requireUser } from "../../../../../lib/ai-server";

export const runtime = "nodejs";
export const maxDuration = 30;

// Free in-app voice reply audio. Android WebView has no speechSynthesis, so
// the app plays this MP3 inside ROCK CHAT itself (no browser switch, no key).
// Signed-in users only, short chunks only, rate limited.
export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "tts", 60);
    const body = (await req.json().catch(() => ({}))) as { text?: string; lang?: string };
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 180) : "";
    const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "ml-IN";
    if (!text) return NextResponse.json({ error: "Nothing to speak." }, { status: 400 });
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(15_000),
      headers: { "user-agent": "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36" },
    });
    if (!res.ok || !res.body) return NextResponse.json({ error: "Voice reply audio unavailable." }, { status: 502 });
    return new NextResponse(res.body, {
      headers: { "content-type": "audio/mpeg", "cache-control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Voice reply audio unavailable." }, { status: 502 });
  }
}
