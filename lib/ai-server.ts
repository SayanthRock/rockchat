// ROCK AI server helpers. API keys live ONLY in server env (Vercel), never in the client bundle.
export const SYSTEM_PROMPT =
  "You are ROCK AI, the assistant inside ROCK CHAT. Reply in the user's language: Malayalam if they write Malayalam (script or Manglish), otherwise English. Be helpful, clear and concise. Never claim you were trained by ROCK CHAT.";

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

export function aiProviderStatus() {
  // Booleans only — key values never leave the server.
  return {
    chat: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY),
    image: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
    video: Boolean(process.env.GEMINI_API_KEY),
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
    },
    freeChat: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY),
  };
}

async function openAiCompatibleChat(url: string, key: string, model: string, turns: ChatTurn[], extraHeaders: Record<string,string> = {}): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...extraHeaders },
    body: JSON.stringify({ model, messages: [{ role: "system", content: SYSTEM_PROMPT }, ...turns.map((t) => ({ role: t.role, content: t.text }))] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Provider error ${res.status}`);
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Provider returned an empty reply.");
  return text;
}

export type ChatTurn = { role: "user" | "assistant"; text: string };

export async function aiChat(turns: ChatTurn[]): Promise<{ text: string; provider: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey && !process.env.GROQ_API_KEY && !process.env.OPENROUTER_API_KEY) throw setupError();
  let lastError: Error | null = null;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": geminiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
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
      const text = await openAiCompatibleChat("https://api.groq.com/openai/v1/chat/completions", groqKey, process.env.GROQ_MODEL || "llama-3.3-70b-versatile", turns);
      return { text, provider: "groq" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("Groq failed"); }
  }
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  if (openrouterKey) {
    try {
      const text = await openAiCompatibleChat("https://openrouter.ai/api/v1/chat/completions", openrouterKey, process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free", turns, { "x-title": "ROCK CHAT" });
      return { text, provider: "openrouter" };
    } catch (e) { lastError = e instanceof Error ? e : new Error("OpenRouter failed"); }
  }
  if (openaiKey) {
    const model = process.env.OPENAI_MODEL || "gpt-5-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...turns.map((t) => ({ role: t.role, content: t.text }))],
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
  throw new AiError(502, msg);
}

export async function aiImage(prompt: string): Promise<{ dataUrl: string; provider: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) throw setupError();
  let lastError: Error | null = null;
  if (geminiKey) {
    try {
      const model = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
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
    if (!res.ok) throw new AiError(502, data?.error?.message || `OpenAI image error ${res.status}`);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new AiError(502, "OpenAI returned no image.");
    return { dataUrl: `data:image/png;base64,${b64}`, provider: "openai" };
  }
  throw new AiError(502, lastError?.message || "ROCK AI image provider failed.");
}
