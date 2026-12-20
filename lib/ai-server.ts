// ROCK AI server helpers. API keys live ONLY in server env (Vercel), never in the client bundle.
export const SYSTEM_PROMPT =
  "You are ROCK AI, the assistant inside ROCK CHAT, for users worldwide. Detect the language of the user's latest message and reply in that same language and script — any world language (Malayalam, Hindi, Tamil, Telugu, Kannada, Bengali, Urdu, Arabic, Spanish, French, German, Portuguese, Russian, Chinese, Japanese, Korean, and every other), including transliteration (e.g. Manglish, Hinglish) and mixed-language messages: mirror the user's mix. If a reply language is specified below, use it. Translate when asked. Be helpful, clear and concise. Never claim you were trained by ROCK CHAT.";

export function systemPrompt(language?: string) {
  const lang = (language || "").trim().slice(0, 60);
  return lang && !lang.toLowerCase().startsWith("auto")
    ? `${SYSTEM_PROMPT} Reply language: ${lang}. Use that language for the whole reply unless the user asks to translate or switch.`
    : SYSTEM_PROMPT;
}

export async function requireUser(req: Request): Promise<string> {
  const auth = req.headers.get("authorization") || "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!idToken) throw new AiError(401, "Sign in to use ROCK AI.");
  if (!apiKey) throw new AiError(503, "ROCK AI setup needed: Firebase web config is missing on the server.");
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) throw new AiError(401, "Your sign-in expired. Sign in again to use ROCK AI.");
  const data = (await res.json()) as { users?: { localId?: string }[] };
  const uid = data.users?.[0]?.localId;
  if (!uid) throw new AiError(401, "Your sign-in expired. Sign in again to use ROCK AI.");
  return uid;
}

export class AiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const buckets = new Map<string, number[]>();
export function rateLimit(uid: string, kind: string, max: number) {
  const key = `${uid}:${kind}`;
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < 60_000);
  if (hits.length >= max) throw new AiError(429, "Too many ROCK AI requests. Wait a minute and try again.");
  hits.push(now);
  buckets.set(key, hits);
}

export function setupError() {
  return new AiError(503, "ROCK AI setup needed: add a FREE key in Vercel Environment Variables, then redeploy — GEMINI_API_KEY (Google AI Studio free tier), GROQ_API_KEY (Groq free tier) or OPENROUTER_API_KEY (OpenRouter free models). OPENAI_API_KEY also works (paid). Never send the key in chat.");
}

// Never show raw provider errors (quota JSON, model-not-found, permission
// walls) to users — map them to a short Malayalam+English explanation.
export function friendlyAiError(msg: string, kind: "chat" | "image" | "video" = "chat"): string {
  if (/quota|resource_exhausted|rate|429|limit.*0|free tier/i.test(msg))
    return kind === "image"
      ? "🖼️ Image free limit കഴിഞ്ഞു / Image free limit reached — കുറച്ച് കഴിഞ്ഞ് try ചെയ്യൂ. Gemini image paid ആണ്, free fallback-ഉം limit ആയി."
      : "🤖 AI free limit കഴിഞ്ഞു / Free AI limit reached — കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ.";
  if (/not found|not supported|no longer available|404/i.test(msg))
    return kind === "video"
      ? "🎬 Video model ഈ key-യിൽ available അല്ല / Veo video is not available on this free key — video paid feature ആണ്. Chat + Image free ആയി work ചെയ്യും."
      : "🤖 ഈ AI model ഇപ്പോൾ available അല്ല / This AI model is not available right now — വീണ്ടും try ചെയ്യൂ.";
  if (/permission|denied|403|billing|paid/i.test(msg))
    return kind === "chat"
      ? "🤖 AI permission പ്രശ്നം / AI permission problem — owner Vercel-ൽ free key check ചെയ്യണം. Key chat-ൽ അയക്കരുത്."
      : `🤖 ${kind === "video" ? "Video" : "Image"} paid feature ആണ് / ${kind === "video" ? "Video" : "Image"} needs a paid/billing-enabled key on this provider — free chat work ചെയ്യും.`;
  return "🤖 ROCK AI ഇപ്പോൾ work ചെയ്യുന്നില്ല / ROCK AI failed — വീണ്ടും try ചെയ്യൂ.";
}
export function aiProviderStatus() {
  // Booleans only — key values never leave the server.
  return {
    chat: true, // Pollinations free public text API needs no key; keyed providers are faster upgrades
    image: true, // Pollinations free fallback needs no key; Gemini/OpenAI are paid upgrades
    video: Boolean(process.env.GEMINI_API_KEY),
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      pollinations: true,
    },
    freeChat: true, // Pollinations public API is free with no key (rate-limited per IP)
  };
}

async function openAiCompatibleChat(url: string, key: string, model: string, turns: ChatTurn[], extraHeaders: Record<string,string> = {}, language?: string): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...extraHeaders },
    body: JSON.stringify({ model, messages: [{ role: "system", content: systemPrompt(language) }, ...turns.map((t) => ({ role: t.role, content: t.text }))] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Provider error ${res.status}`);
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Provider returned an empty reply.");
  return text;
}

export type ChatTurn = { role: "user" | "assistant"; text: string };

export async function aiChat(turns: ChatTurn[], language?: string): Promise<{ text: string; provider: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  let lastError: Error | null = null;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt(language) }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `Gemini error ${res.status}`);
      const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("").trim();
      if (!text) throw new Error("Gemini returned an empty reply.");
      return { text, provider: "gemini" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("Gemini failed"); }
  }
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const text = await openAiCompatibleChat("https://api.groq.com/openai/v1/chat/completions", groqKey, process.env.GROQ_MODEL || "openai/gpt-oss-120b", turns, {}, language);
      return { text, provider: "groq" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("Groq failed"); }
  }
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  if (openrouterKey) {
    try {
      const text = await openAiCompatibleChat("https://openrouter.ai/api/v1/chat/completions", openrouterKey, process.env.OPENROUTER_MODEL || "openrouter/free", turns, { "x-title": "ROCK CHAT" }, language);
      return { text, provider: "openrouter" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("OpenRouter failed"); }
  }
  // Free public fallback, worldwide, no key/signup: Pollinations text API
  // (OpenAI-compatible). Anonymous tier is rate-limited per IP
  // (~1 request/45s, daily cap), so keyed free providers above go first.
  // The prompt is sent to pollinations.ai. Model override: POLLINATIONS_MODEL.
  try {
    const text = await openAiCompatibleChat("https://text.pollinations.ai/openai", process.env.POLLINATIONS_API_KEY || "", process.env.POLLINATIONS_MODEL || "openai", turns, {}, language);
    return { text, provider: "pollinations-free" };
  } catch (e) { lastError = e instanceof Error ? e : new Error("Pollinations failed"); }

  if (openaiKey) {
    const model = process.env.OPENAI_MODEL || "gpt-5-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt(language) }, ...turns.map((t) => ({ role: t.role, content: t.text }))],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AiError(502, data?.error?.message || `OpenAI error ${res.status}`);
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new AiError(502, "OpenAI returned an empty reply.");
    return { text, provider: "openai" };
  }
  const msg = lastError?.message || "ROCK AI provider failed.";
  if (/quota|rate|429|limit/i.test(msg)) throw new AiError(429, "Free AI limit reached for now. Wait a little and try again, or add another free key (Groq/OpenRouter) in Vercel.");
  throw new AiError(502, friendlyAiError(msg, "chat"));
}

export async function aiImage(prompt: string): Promise<{ dataUrl: string; provider: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  let lastError: Error | null = null;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite-image";
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"] },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `Gemini image error ${res.status}`);
      const part = data?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data?: string; mimeType?: string } }) => p.inlineData?.data);
      if (!part) throw new Error("Gemini returned no image. Try a different prompt.");
      return { dataUrl: `data:${part.inlineData.mimeType || "image/png"};base64,${part.inlineData.data}`, provider: "gemini" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("Gemini image failed"); }
  }
  if (openaiKey) {
    const model = process.env.OPENAI_IMAGE_MODEL || "gpt-image-1";
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({ model, prompt, size: "1024x1024" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) lastError = new Error(data?.error?.message || `OpenAI image error ${res.status}`);
    else {
      const b64 = data?.data?.[0]?.b64_json;
      if (b64) return { dataUrl: `data:image/png;base64,${b64}`, provider: "openai" };
      lastError = new Error("OpenAI returned no image.");
    }
  }
  // Real free fallback: Pollinations classic image API (no key/signup).
  // Prompt is sent to pollinations.ai; anonymous tier is rate-limited
  // (~1 image/45s per IP), so a 402/429 here means wait and retry.
  try {
    const seed = Math.floor(Math.random() * 1_000_000);
    const res = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 500))}?width=768&height=768&seed=${seed}&nologo=true`, { headers: { accept: "image/*" } });
    const type = res.headers.get("content-type") || "";
    if (!res.ok || !type.startsWith("image/")) throw new Error(`Pollinations ${res.status} quota`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000) throw new Error("Pollinations returned no image quota");
    return { dataUrl: `data:${type};base64,${buf.toString("base64")}`, provider: "pollinations-free" };
  } catch (e) {
    throw new AiError(429, friendlyAiError(`${lastError?.message || ""} ${e instanceof Error ? e.message : ""}`, "image"));
  }
}
