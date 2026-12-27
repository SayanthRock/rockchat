import { NextResponse } from "next/server";
import { AiError, rateLimit, requireUser } from "../../../../lib/ai-server";
import { cleanAiText } from "../../../../lib/ai-text";

export const runtime = "nodejs";
export const maxDuration = 60;

// Spoken-reply fallback for browsers/WebViews without speechSynthesis
// (many Android in-app browsers, including the rockchat Android shell).
// The client posts the reply text; we return MP3 audio the browser can
// play with a plain <audio> element. Free, no key, no user setup.
// Text is chunked at sentence/word boundaries (upstream limit ~200
// chars per request) and the MP3 frames are concatenated in order.
const MAX_CHARS = 1200;
const CHUNK_CHARS = 180;

function chunkText(text: string): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > CHUNK_CHARS) {
    const window = rest.slice(0, CHUNK_CHARS);
    let cut = Math.max(
      window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "),
      window.lastIndexOf("। "), window.lastIndexOf(", "), window.lastIndexOf(" "),
    );
    if (cut < 40) cut = CHUNK_CHARS;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean).slice(0, 8);
}

async function fetchChunk(text: string, lang: string): Promise<Buffer> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" },
  });
  if (!res.ok) throw new Error(`tts ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error("tts empty");
  return buf;
}

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "tts", 30);
    const body = (await req.json().catch(() => ({}))) as { text?: unknown; lang?: unknown };
    const text = cleanAiText(String(body.text || "")).slice(0, MAX_CHARS);
    if (!text) {
      return NextResponse.json({ error: "Nothing to speak." }, { status: 400 });
    }
    // Language: BCP-47-ish ("ml-IN", "en", ...); upstream wants the
    // primary subtag, with a few regional exceptions kept whole.
    const rawLang = String(body.lang || "ml-IN").trim();
    const lang = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(rawLang)
      ? (/^(zh|pt|en)-(CN|TW|BR|GB|AU)$/i.test(rawLang) ? rawLang : rawLang.slice(0, 2).toLowerCase())
      : "ml";
    const parts: Buffer[] = [];
    for (const chunk of chunkText(text)) {
      parts.push(await fetchChunk(chunk, lang));
    }
    const audio = Buffer.concat(parts);
    return new NextResponse(new Uint8Array(audio), {
      headers: {
        "content-type": "audio/mpeg",
        "content-length": String(audio.length),
        "cache-control": "private, max-age=3600",
      },
    });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json(
      { error: "Voice reply ഇപ്പോൾ work ചെയ്യുന്നില്ല — കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Voice reply is busy right now, please try again." },
      { status: 502 },
    );
  }
}
