import { NextResponse } from "next/server";
import { AiError, rateLimit, requireUser } from "../../../../lib/ai-server";

export const runtime = "nodejs";
export const maxDuration = 60;

// One-tap voice typing fallback for browsers without SpeechRecognition
// (many realme / in-app browsers). The client records a short clip and
// posts it here; no user setup, no key, no model picker.
//
// Provider chain (all free; live-tested 2026-12-25 with Malayalam +
// English clips):
//  1. AharAPI Whisper large-v3-turbo — no key, no signup, ~1s warm.
//  2. OVHcloud AI Endpoints whisper-large-v3-turbo — anonymous
//     (2 req/min/IP/model); can queue, so a short timeout.
//  3. Groq Whisper — only if the owner set GROQ_API_KEY in Vercel env.
// Audio is forwarded for transcription only and never stored here.
const MAX_BYTES = 8 * 1024 * 1024; // ~2-3 min of opus/webm, plenty for a message

type Provider = { id: string; url: string; model: string; key?: string; timeoutMs: number };

function providers(): Provider[] {
  const list: Provider[] = [
    { id: "ahar", url: "https://api.aharbot.qzz.io/v1/audio/transcriptions", model: "whisper-large-v3-turbo", timeoutMs: 25_000 },
    { id: "ovh", url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/audio/transcriptions", model: "whisper-large-v3-turbo", timeoutMs: 20_000 },
  ];
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey) {
    list.push({ id: "groq", url: "https://api.groq.com/openai/v1/audio/transcriptions", model: "whisper-large-v3-turbo", key: groqKey, timeoutMs: 25_000 });
  }
  return list;
}

async function transcribeWith(p: Provider, file: File, language: string): Promise<string> {
  const form = new FormData();
  form.append("file", file, file.name || "voice.webm");
  form.append("model", p.model);
  if (language) form.append("language", language);
  const res = await fetch(p.url, {
    method: "POST",
    signal: AbortSignal.timeout(p.timeoutMs),
    headers: p.key ? { authorization: `Bearer ${p.key}` } : undefined,
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { text?: unknown };
  if (!res.ok || typeof data.text !== "string" || !data.text.trim()) {
    throw new Error(`${p.id} ${res.status}`);
  }
  return data.text.trim().slice(0, 4000);
}

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "transcribe", 20);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "ഒന്നും കേട്ടില്ല — വീണ്ടും സംസാരിക്കൂ / Nothing heard, please speak again." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Voice വളരെ നീളം കൂടുതലാണ് — ചെറുതായി സംസാരിക്കൂ / Voice clip too long, keep it short." }, { status: 413 });
    }
    // Whisper language hint: two-letter code only ("ml", "en", ...).
    const rawLang = String(form?.get("language") || "").trim().toLowerCase();
    const language = /^[a-z]{2}$/.test(rawLang) ? rawLang : "";
    let lastError = "";
    for (const p of providers()) {
      try {
        const text = await transcribeWith(p, file, language);
        return NextResponse.json({ text, provider: p.id });
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    void lastError;
    return NextResponse.json(
      { error: "🎤 Voice ഇപ്പോൾ work ചെയ്യുന്നില്ല — കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ, അല്ലെങ്കിൽ type ചെയ്യൂ. / Voice is busy right now, try again in a minute or type instead." },
      { status: 502 },
    );
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "🎤 Voice failed — വീണ്ടും try ചെയ്യൂ / please try again." }, { status: 500 });
  }
}
