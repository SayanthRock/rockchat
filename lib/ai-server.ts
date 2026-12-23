// ROCK AI server helpers. API keys live ONLY in server env (Vercel), never
// in the client bundle, never in chat, never committed.
//
// Free AI providers wired here (checked 2026-12-21; free tiers change often):
//  Keyed free tiers: Gemini, Groq, OpenRouter (:free), Cloudflare Workers AI,
//    SambaNova, Cohere (trial key), NVIDIA NIM (prototyping), Z.AI GLM Flash.
//  No-key: OVHcloud AI Endpoints (2 RPM/IP/model), Pollinations Classic
//    (~1 req/45s/IP, legacy), LLM7.io (small unpublished allowance,
//    third-party gateway — prompts pass through it).
//  Paid fallback only: OpenAI; Gemini/OpenAI image; Veo video.
// Not wired because no longer genuinely free (Dec 2026): Mistral free API,
//  Hugging Face Inference free credits, GitHub Models (retired 2026-07-30),
//  Cerebras (card-gated $5/30-day trial). See docs/AI.md.
export const SYSTEM_PROMPT =
  "You are ROCK AI, the assistant inside ROCK CHAT, for users worldwide. If asked who you are, clearly say you are ROCK AI in ROCK CHAT. If asked who made ROCK CHAT or ROCK AI, clearly say Sayanth Rock made it. Never claim the underlying AI model was trained by Sayanth Rock or ROCK CHAT. Detect the language of the user's latest message and reply in that same language and script — any world language (Malayalam, Hindi, Tamil, Telugu, Kannada, Bengali, Urdu, Arabic, Spanish, French, German, Portuguese, Russian, Chinese, Japanese, Korean, and every other), including transliteration (e.g. Manglish, Hinglish) and mixed-language messages: mirror the user's mix. If a reply language is specified below, use it. Translate when asked. Write like a real person chatting: simple, clear, natural short messages that are easy to understand. Never use emojis. Never use markdown symbols such as **, __, #, backticks or star bullets; write plain text only, with simple line breaks or numbered steps when needed.";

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
  return new AiError(503, "ROCK AI setup needed: add a FREE key in Vercel Environment Variables, then redeploy — GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID, SAMBANOVA_API_KEY, COHERE_API_KEY, NVIDIA_API_KEY or ZAI_API_KEY. OPENAI_API_KEY also works (paid). Never send the key in chat.");
}

// Never show raw provider errors (quota JSON, model-not-found, permission
// walls) to users — map them to a short Malayalam+English explanation.
export function friendlyAiError(msg: string, kind: "chat" | "image" | "video" = "chat"): string {
  if (/quota|resource_exhausted|rate|429|402|limit.*0|free tier/i.test(msg))
    return kind === "image"
      ? "ചിത്രം ഉണ്ടാക്കാൻ പറ്റിയില്ല. Free image limit കഴിഞ്ഞിരിക്കാം — 1 minute കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Image free limit reached, try again in a minute."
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

const env = (name: string) => (process.env[name] || "").trim();
const cloudflareReady = () => Boolean(env("CLOUDFLARE_API_TOKEN") && env("CLOUDFLARE_ACCOUNT_ID"));

export function aiProviderStatus() {
  // Booleans only — key values never leave the server.
  return {
    chat: true, // no-key OVHcloud/Pollinations/LLM7 fallbacks; keyed free tiers are faster upgrades
    image: true, // Pollinations free fallback needs no key; Cloudflare/Gemini/OpenAI are upgrades
    video: Boolean(env("GEMINI_API_KEY")),
    providers: {
      gemini: Boolean(env("GEMINI_API_KEY")),
      groq: Boolean(env("GROQ_API_KEY")),
      openrouter: Boolean(env("OPENROUTER_API_KEY")),
      cloudflare: cloudflareReady(),
      sambanova: Boolean(env("SAMBANOVA_API_KEY")),
      cohere: Boolean(env("COHERE_API_KEY")),
      nvidia: Boolean(env("NVIDIA_API_KEY")),
      zai: Boolean(env("ZAI_API_KEY")),
      ovh: true, // anonymous, 2 RPM per IP per model
      pollinations: true, // anonymous Classic API, ~1 req/45s per IP
      llm7: true, // anonymous small allowance; optional LLM7_API_KEY raises it
      openai: Boolean(env("OPENAI_API_KEY")),
    },
    freeChat: true,
  };
}

// Allowlisted chat models per provider. The client picker sends
// "provider:model"; anything not listed here is ignored (auto chain),
// so a client can never make the server call an arbitrary paid model.
export const CHAT_MODELS: Record<string, string[]> = {
  gemini: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  openrouter: ["openrouter/free", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-lightning:free"],
  cloudflare: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-20b"],
  sambanova: ["gpt-oss-120b", "gemma-4-31B-it"],
  cohere: ["command-a-plus-05-2026", "command-a-03-2025"],
  nvidia: ["nvidia/nemotron-3.5-lightning-30b-a3b", "minimaxai/minimax-m3.1-flash", "z-ai/glm-5.3-flash"],
  zai: ["glm-4.7-flash", "glm-4.5-flash"],
  ovh: ["gpt-oss-120b", "gpt-oss-20b", "Meta-Llama-3_3-70B-Instruct"],
  pollinations: ["openai-fast"],
  llm7: ["gpt-oss:20b", "default"],
};
export const IMAGE_MODELS: Record<string, string[]> = {
  cloudflare: ["@cf/black-forest-labs/flux-1-schnell"],
  pollinations: ["sana"],
  gemini: ["gemini-3.1-flash-lite-image"],
  openai: ["gpt-image-1"],
};

function pick(selection: string | undefined, catalog: Record<string, string[]>): { provider: string; model: string } | null {
  const [provider, ...rest] = String(selection || "").split(":");
  const model = rest.join(":");
  return catalog[provider]?.includes(model) ? { provider, model } : null;
}

export type ChatTurn = { role: "user" | "assistant"; text: string };

const PROVIDER_TIMEOUT_MS = 12_000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchJson(url: string, init: RequestInit): Promise<{ res: Response; data: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function openAiCompatibleChat(url: string, key: string, model: string, turns: ChatTurn[], extraHeaders: Record<string, string> = {}, language?: string): Promise<string> {
  const { res, data } = await fetchJson(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...extraHeaders },
    body: JSON.stringify({ model, messages: [{ role: "system", content: systemPrompt(language) }, ...turns.map((t) => ({ role: t.role, content: t.text }))] }),
  });
  if (!res.ok) throw new Error(data?.error?.message || data?.message || `Provider error ${res.status}`);
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Provider returned an empty reply.");
  return text;
}

type ChatProvider = { id: string; ready: boolean; run: (model: string) => Promise<string> };

function chatProviders(turns: ChatTurn[], language?: string): ChatProvider[] {
  return [
    {
      id: "gemini", ready: Boolean(env("GEMINI_API_KEY")),
      run: async (model) => {
        const { res, data } = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt(language) }] },
            contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
          }),
        });
        if (!res.ok) throw new Error(data?.error?.message || `Gemini error ${res.status}`);
        const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("").trim();
        if (!text) throw new Error("Gemini returned an empty reply.");
        return text;
      },
    },
    { id: "groq", ready: Boolean(env("GROQ_API_KEY")), run: (m) => openAiCompatibleChat("https://api.groq.com/openai/v1/chat/completions", env("GROQ_API_KEY"), m, turns, {}, language) },
    { id: "openrouter", ready: Boolean(env("OPENROUTER_API_KEY")), run: (m) => openAiCompatibleChat("https://openrouter.ai/api/v1/chat/completions", env("OPENROUTER_API_KEY"), m, turns, { "x-title": "ROCK CHAT" }, language) },
    {
      id: "cloudflare", ready: cloudflareReady(),
      run: (m) => openAiCompatibleChat(`https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/v1/chat/completions`, env("CLOUDFLARE_API_TOKEN"), m, turns, {}, language),
    },
    { id: "zai", ready: Boolean(env("ZAI_API_KEY")), run: (m) => openAiCompatibleChat("https://api.z.ai/api/paas/v4/chat/completions", env("ZAI_API_KEY"), m, turns, {}, language) },
    { id: "sambanova", ready: Boolean(env("SAMBANOVA_API_KEY")), run: (m) => openAiCompatibleChat("https://api.sambanova.ai/v1/chat/completions", env("SAMBANOVA_API_KEY"), m, turns, {}, language) },
    { id: "cohere", ready: Boolean(env("COHERE_API_KEY")), run: (m) => openAiCompatibleChat("https://api.cohere.com/compatibility/v1/chat/completions", env("COHERE_API_KEY"), m, turns, {}, language) },
    { id: "nvidia", ready: Boolean(env("NVIDIA_API_KEY")), run: (m) => openAiCompatibleChat("https://integrate.api.nvidia.com/v1/chat/completions", env("NVIDIA_API_KEY"), m, turns, {}, language) },
    // No-key fallbacks (prompts go to that provider; tight per-IP limits).
    { id: "ovh", ready: true, run: (m) => openAiCompatibleChat("https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions", env("OVH_API_KEY"), m, turns, {}, language) },
    { id: "pollinations", ready: true, run: (m) => openAiCompatibleChat("https://text.pollinations.ai/openai", env("POLLINATIONS_API_KEY"), m, turns, {}, language) },
    { id: "llm7", ready: true, run: (m) => openAiCompatibleChat("https://api.llm7.io/v1/chat/completions", env("LLM7_API_KEY"), m, turns, {}, language) },
  ];
}

const ENV_MODEL: Record<string, string> = {
  gemini: "GEMINI_MODEL", groq: "GROQ_MODEL", openrouter: "OPENROUTER_MODEL",
  cloudflare: "CLOUDFLARE_MODEL", sambanova: "SAMBANOVA_MODEL", cohere: "COHERE_MODEL",
  nvidia: "NVIDIA_MODEL", zai: "ZAI_MODEL", ovh: "OVH_MODEL",
  pollinations: "POLLINATIONS_MODEL", llm7: "LLM7_MODEL",
};

export async function aiChat(turns: ChatTurn[], language?: string, selection?: string): Promise<{ text: string; provider: string; model: string }> {
  const chosen = pick(selection, CHAT_MODELS);
  const providers = chatProviders(turns, language).filter((p) => p.ready);
  // Chosen model first, then the rest of the free chain as fallback.
  const ordered = chosen
    ? [...providers.filter((p) => p.id === chosen.provider), ...providers.filter((p) => p.id !== chosen.provider)]
    : providers;
  let lastError: Error | null = null;
  const deadline = Date.now() + 42_000;
  for (const p of ordered) {
    if (Date.now() > deadline) break;
    const model = chosen && p.id === chosen.provider ? chosen.model : env(ENV_MODEL[p.id]) || CHAT_MODELS[p.id][0];
    try {
      const text = await p.run(model);
      return { text, provider: p.id, model };
    } catch (e) { lastError = e instanceof Error ? e : new Error(`${p.id} failed`); }
  }
  // Paid fallback last, only if the owner configured it.
  if (env("OPENAI_API_KEY")) {
    const model = env("OPENAI_MODEL") || "gpt-5-mini";
    const text = await openAiCompatibleChat("https://api.openai.com/v1/chat/completions", env("OPENAI_API_KEY"), model, turns, {}, language)
      .catch((e) => { throw new AiError(502, friendlyAiError(e instanceof Error ? e.message : "", "chat")); });
    return { text, provider: "openai", model };
  }
  const msg = lastError?.message || "ROCK AI provider failed.";
  if (/quota|rate|429|402|limit/i.test(msg)) throw new AiError(429, "Free AI limit reached for now. Wait a little and try again, or add another free key (Groq/OpenRouter/Cloudflare) in Vercel.");
  throw new AiError(502, friendlyAiError(msg, "chat"));
}

export async function aiImage(prompt: string, selection?: string): Promise<{ dataUrl: string; provider: string; model: string }> {
  const chosen = pick(selection, IMAGE_MODELS);
  let lastError: Error | null = null;
  const attempts: { id: string; ready: boolean; run: (model: string) => Promise<string> }[] = [
    {
      // Cloudflare Workers AI FLUX.1 schnell — 10,000 free Neurons/day
      // shared with chat; roughly 57–170 images/day depending on size/steps.
      id: "cloudflare", ready: cloudflareReady(),
      run: async (model) => {
        const { res, data } = await fetchJson(`https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/run/${model}`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env("CLOUDFLARE_API_TOKEN")}` },
          body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }),
        });
        if (!res.ok || !data?.result?.image) throw new Error(data?.errors?.[0]?.message || `Cloudflare image error ${res.status} quota`);
        return `data:image/png;base64,${data.result.image}`;
      },
    },
    {
      id: "gemini", ready: Boolean(env("GEMINI_API_KEY")),
      run: async (model) => {
        const { res, data } = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"] } }),
        });
        if (!res.ok) throw new Error(data?.error?.message || `Gemini image error ${res.status}`);
        const part = data?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data?: string; mimeType?: string } }) => p.inlineData?.data);
        if (!part) throw new Error("Gemini returned no image. Try a different prompt.");
        return `data:${part.inlineData.mimeType || "image/png"};base64,${part.inlineData.data}`;
      },
    },
    {
      id: "openai", ready: Boolean(env("OPENAI_API_KEY")),
      run: async (model) => {
        const { res, data } = await fetchJson("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env("OPENAI_API_KEY")}` },
          body: JSON.stringify({ model, prompt, size: "1024x1024" }),
        });
        if (!res.ok) throw new Error(data?.error?.message || `OpenAI image error ${res.status}`);
        const b64 = data?.data?.[0]?.b64_json;
        if (!b64) throw new Error("OpenAI returned no image.");
        return `data:image/png;base64,${b64}`;
      },
    },
    {
      // Real free fallback: Pollinations Classic image API (no key/signup,
      // Sana model, ≤768×768, small logo, ~1 image/45s per IP).
      id: "pollinations", ready: true,
      run: async () => {
        const seed = Math.floor(Math.random() * 1_000_000);
        const res = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 500))}?width=1024&height=1024&seed=${seed}&nologo=true`, {
          headers: { accept: "image/*" }, signal: AbortSignal.timeout(45_000),
        });
        const type = res.headers.get("content-type") || "";
        if (!res.ok || !type.startsWith("image/")) throw new Error(`Pollinations ${res.status} quota`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) throw new Error("Pollinations returned no image quota");
        return `data:${type};base64,${buf.toString("base64")}`;
      },
    },
  ];
  const ready = attempts.filter((a) => a.ready);
  // Free-first: Auto must NOT try paid Gemini/OpenAI first (quota error +
  // timeout used to eat the whole request before the free fallback ran,
  // so image creation looked broken). Paid providers run only when the
  // user explicitly picks them; free Pollinations/Cloudflare always run.
  const freeOrder = ["pollinations", "cloudflare"];
  const ordered = chosen
    ? [...ready.filter((a) => a.id === chosen.provider), ...ready.filter((a) => freeOrder.includes(a.id) && a.id !== chosen.provider)]
    : freeOrder.map((id) => ready.find((a) => a.id === id)).filter((a): a is typeof ready[number] => Boolean(a));
  for (const a of ordered) {
    const model = chosen && a.id === chosen.provider ? chosen.model
      : a.id === "gemini" ? env("GEMINI_IMAGE_MODEL") || IMAGE_MODELS.gemini[0]
      : a.id === "openai" ? env("OPENAI_IMAGE_MODEL") || IMAGE_MODELS.openai[0]
      : IMAGE_MODELS[a.id][0];
    try {
      return { dataUrl: await a.run(model), provider: a.id, model };
    } catch (e) { lastError = e instanceof Error ? e : new Error(`${a.id} image failed`); }
  }
  throw new AiError(429, friendlyAiError(lastError?.message || "", "image"));
}
