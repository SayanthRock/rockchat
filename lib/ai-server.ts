import { cleanAiText } from "./ai-text";
import { geminiConfigured, geminiGenerate } from "./gemini";

// ROCK AI server helpers. API keys live ONLY in server env (Vercel), never
// in the client bundle, never in chat, never committed.
//
// Free AI providers wired here (live-tested 2026-12-23; free tiers change often):
//  No-key, verified working in Malayalam+English+hi/ta/te/kn:
//    Kilo Gateway kilo-auto/small (served Gemma 4 26B, ~1.5s, best multilingual),
//    Free.ai Qwen3-30B (~1-3s), Kilo Nemotron 3 Nano Omni,
//    AI Horde Gemma 4 E4B (volunteer queue, slow), flm auto (slow).
//  No-key, legitimate but per-IP rate-limited in tests: OVHcloud anonymous
//    (2 RPM/IP/model), Pollinations Classic (100 replies/day/IP).
//  Keyed free tiers if the owner adds a key in Vercel env: Groq, OpenRouter
//    (:free), Cloudflare Workers AI, SambaNova, Cohere trial, NVIDIA, Z.AI.
//  Gemini (Google AI Studio free tier) is wired through lib/gemini.ts when
//    GEMINI_API_KEY is set in server env, and also powers AI Compose
//    (/api/ai/compose). LLM7 removed (allowance exhausted, token needed).
//  No paid route is wired.
//  Prompts pass through these third-party free gateways. See docs/AI.md.
export const SYSTEM_PROMPT =
  "You are ROCK AI, the assistant inside ROCK CHAT, for users worldwide. If asked who you are, clearly say you are ROCK AI in ROCK CHAT. If asked who made ROCK CHAT or ROCK AI, clearly say Sayanth Rock made it. Never claim the underlying AI model was trained by Sayanth Rock or ROCK CHAT. Detect the language of the user's latest message and reply in that same language and script — any world language (Malayalam, Hindi, Tamil, Telugu, Kannada, Bengali, Urdu, Arabic, Spanish, French, German, Portuguese, Russian, Chinese, Japanese, Korean, and every other), including transliteration (e.g. Manglish, Hinglish) and mixed-language messages: mirror the user's mix. If a reply language is specified below, use it. Translate when asked. Write like a real person chatting: simple, clear, natural short messages that are easy to understand. Never use emojis, emoticons or decorative symbols. Never use markdown symbols such as **, __, #, backticks or star bullets; write plain text only, with simple line breaks or numbered steps when needed.";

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
    method: "POST", signal: AbortSignal.timeout(8_000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) throw new AiError(401, "Your sign-in expired. Sign in again to use ROCK AI.");
  const data = (await res.json()) as { users?: { localId?: string }[] };
  const uid = data.users?.[0]?.localId;
  if (!uid) throw new AiError(401, "Your sign-in expired. Sign in again to use ROCK AI.");
  // Banned accounts are locked out of Firestore by rules (signedIn()
  // excludes bannedUsers), but these API routes only checked the token, so
  // a banned user kept full ROCK AI / music / voice access and could keep
  // burning the shared free quota. Rules let a user read their own
  // bannedUsers doc, so check it with the caller's token: 200 = banned,
  // 404 = not banned. Any other failure keeps the old behaviour (allow)
  // rather than breaking ROCK AI for everyone on a transient read error.
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (project) {
    try {
      const ban = await fetch(
        `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/bannedUsers/${encodeURIComponent(uid)}`,
        { headers: { Authorization: `Bearer ${idToken}` }, signal: AbortSignal.timeout(8_000), cache: "no-store" },
      );
      if (ban.ok) throw new AiError(403, "This account is banned from ROCK CHAT.");
    } catch (e) {
      if (e instanceof AiError) throw e;
    }
  }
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
  return new AiError(503, "ROCK AI setup needed on the server. Free no-key routes are used by default; no key is required.");
}

// Never show raw provider errors (quota JSON, model-not-found, permission
// walls) to users — map them to a short Malayalam+English explanation.
export function friendlyAiError(msg: string, kind: "chat" | "image" | "video" = "chat"): string {
  if (/quota|resource_exhausted|rate|429|402|limit.*0|free tier/i.test(msg))
    return kind === "image"
      ? "ചിത്രം ഉണ്ടാക്കാൻ പറ്റിയില്ല. Free image limit കഴിഞ്ഞിരിക്കാം — 1 minute കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Image free limit reached, try again in a minute."
      : "AI free limit കഴിഞ്ഞു / Free AI limit reached — കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ.";
  if (/not found|not supported|no longer available|404/i.test(msg))
    return kind === "video"
      ? "Video model ഈ key-യിൽ available അല്ല / Veo video is not available on this free key — video paid feature ആണ്. Chat + Image free ആയി work ചെയ്യും."
      : "ഈ AI model ഇപ്പോൾ available അല്ല / This AI model is not available right now — വീണ്ടും try ചെയ്യൂ.";
  if (/permission|denied|403|billing|paid/i.test(msg))
    return kind === "chat"
      ? "AI permission പ്രശ്നം / AI permission problem — owner Vercel-ൽ free key check ചെയ്യണം. Key chat-ൽ അയക്കരുത്."
      : `${kind === "video" ? "Video" : "Image"} paid feature ആണ് / ${kind === "video" ? "Video" : "Image"} needs a paid/billing-enabled key on this provider — free chat work ചെയ്യും.`;
  return "ROCK AI ഇപ്പോൾ work ചെയ്യുന്നില്ല / ROCK AI failed — വീണ്ടും try ചെയ്യൂ.";
}

const env = (name: string) => (process.env[name] || "").trim();
const cloudflareReady = () => Boolean(env("CLOUDFLARE_API_TOKEN") && env("CLOUDFLARE_ACCOUNT_ID"));

export function aiProviderStatus() {
  // Booleans only — key values never leave the server.
  return {
    chat: true, // verified no-key Kilo/Free.ai routes + OVH/Pollinations/AI Horde/flm fallbacks
    image: true, // Pollinations free fallback needs no key; Cloudflare is an upgrade
    video: false, // AI Video removed; no paid video route
    providers: {
      kilo: true, // anonymous free models, per-IP limits
      freeai: true, // anonymous Qwen, per-IP limits
      ovh: true, // anonymous, 2 RPM per IP per model
      pollinations: true, // anonymous Classic API, 100 replies/day per IP
      aihorde: true, // anonymous volunteer workers, slow queue
      flm: true, // anonymous, slow
      gemini: geminiConfigured(), // keyed: GEMINI_API_KEY (server env only)
      groq: Boolean(env("GROQ_API_KEY")),
      openrouter: Boolean(env("OPENROUTER_API_KEY")),
      cloudflare: cloudflareReady(),
      sambanova: Boolean(env("SAMBANOVA_API_KEY")),
      cohere: Boolean(env("COHERE_API_KEY")),
      nvidia: Boolean(env("NVIDIA_API_KEY")),
      zai: Boolean(env("ZAI_API_KEY")),
    },
    freeChat: true,
  };
}

// Allowlisted chat models per provider. The client picker sends
// "provider:model"; anything not listed here is ignored (auto chain),
// so a client can never make the server call an arbitrary paid model.
export const CHAT_MODELS: Record<string, string[]> = {
  kilo: ["kilo-auto/small", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"],
  freeai: ["qwen3-8b"],
  ovh: ["Qwen3.5-9B", "gemma-4-26b-a4b", "gpt-oss-120b", "Meta-Llama-3_3-70B-Instruct"],
  pollinations: ["openai-fast"],
  aihorde: ["koboldcpp/gemma-4-E4B-it"],
  flm: ["auto"],
  gemini: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  openrouter: ["openrouter/free", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-lightning:free"],
  cloudflare: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-20b"],
  sambanova: ["gpt-oss-120b", "gemma-4-31B-it"],
  cohere: ["command-a-plus-05-2026", "command-a-03-2025"],
  nvidia: ["nvidia/nemotron-3.5-lightning-30b-a3b", "minimaxai/minimax-m3.1-flash", "z-ai/glm-5.3-flash"],
  zai: ["glm-4.7-flash", "glm-4.5-flash"],
};
export const IMAGE_MODELS: Record<string, string[]> = {
  pollinations: ["sana"],
  cloudflare: ["@cf/black-forest-labs/flux-1-schnell"],
};
function pick(selection: string | undefined, catalog: Record<string, string[]>): { provider: string; model: string } | null {
  const [provider, ...rest] = String(selection || "").split(":");
  const model = rest.join(":");
  return catalog[provider]?.includes(model) ? { provider, model } : null;
}

export type ChatTurn = { role: "user" | "assistant"; text: string };

const PROVIDER_TIMEOUT_MS = 12_000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchJson(url: string, init: RequestInit, timeoutMs = PROVIDER_TIMEOUT_MS, signal?: AbortSignal): Promise<{ res: Response; data: any }> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, { ...init, signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

export function cleanAiReply(text: string): string {
  return cleanAiText(text);
}

async function openAiCompatibleChat(url: string, key: string, model: string, turns: ChatTurn[], extraHeaders: Record<string, string> = {}, language?: string, timeoutMs = PROVIDER_TIMEOUT_MS, signal?: AbortSignal): Promise<string> {
  const { res, data } = await fetchJson(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}), ...extraHeaders },
    body: JSON.stringify({ model, max_tokens: 700, messages: [{ role: "system", content: systemPrompt(language) }, ...turns.map((t) => ({ role: t.role, content: t.text }))] }),
  }, timeoutMs, signal);
  if (!res.ok) throw new Error(data?.error?.message || data?.message || `Provider error ${res.status}`);
  const text = cleanAiReply(data?.choices?.[0]?.message?.content || "");
  if (!text) throw new Error("Provider returned an empty reply.");
  return text;
}

type ChatProvider = { id: string; ready: boolean; run: (model: string, signal?: AbortSignal) => Promise<string> };

function chatProviders(turns: ChatTurn[], language?: string): ChatProvider[] {
  // Order = live-tested quality/speed on 2026-12-23. No-key routes first so
  // ROCK AI works with no key at all; keyed free tiers only if configured.
  return [
    { id: "kilo", ready: true, run: (m, signal) => openAiCompatibleChat("https://api.kilo.ai/api/gateway/chat/completions", env("KILO_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "freeai", ready: true, run: (m, signal) => openAiCompatibleChat("https://api.free.ai/v1/chat/completions", env("FREEAI_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "ovh", ready: true, run: (m, signal) => openAiCompatibleChat("https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions", env("OVH_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "pollinations", ready: true, run: (m, signal) => openAiCompatibleChat("https://text.pollinations.ai/openai", env("POLLINATIONS_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    {
      id: "gemini", ready: geminiConfigured(),
      run: async (m, signal) => {
        const { text } = await geminiGenerate({
          system: systemPrompt(language),
          turns: turns.map((t) => ({ role: t.role === "assistant" ? "model" as const : "user" as const, text: t.text })),
          model: m, maxOutputTokens: 800, timeoutMs: PROVIDER_TIMEOUT_MS, signal,
        });
        const cleaned = cleanAiReply(text);
        if (!cleaned) throw new Error("Gemini returned an empty reply.");
        return cleaned;
      },
    },
    { id: "groq", ready: Boolean(env("GROQ_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://api.groq.com/openai/v1/chat/completions", env("GROQ_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "openrouter", ready: Boolean(env("OPENROUTER_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://openrouter.ai/api/v1/chat/completions", env("OPENROUTER_API_KEY"), m, turns, { "x-title": "ROCK CHAT" }, language, PROVIDER_TIMEOUT_MS, signal) },
    {
      id: "cloudflare", ready: cloudflareReady(),
      run: (m, signal) => openAiCompatibleChat(`https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/v1/chat/completions`, env("CLOUDFLARE_API_TOKEN"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal),
    },
    { id: "zai", ready: Boolean(env("ZAI_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://api.z.ai/api/paas/v4/chat/completions", env("ZAI_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "sambanova", ready: Boolean(env("SAMBANOVA_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://api.sambanova.ai/v1/chat/completions", env("SAMBANOVA_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "cohere", ready: Boolean(env("COHERE_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://api.cohere.com/compatibility/v1/chat/completions", env("COHERE_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    { id: "nvidia", ready: Boolean(env("NVIDIA_API_KEY")), run: (m, signal) => openAiCompatibleChat("https://integrate.api.nvidia.com/v1/chat/completions", env("NVIDIA_API_KEY"), m, turns, {}, language, PROVIDER_TIMEOUT_MS, signal) },
    // Slow anonymous fallbacks last (volunteer queue / slow gateway).
    { id: "aihorde", ready: true, run: (m, signal) => openAiCompatibleChat("https://oai.aihorde.net/v1/chat/completions", env("AIHORDE_API_KEY") || "0000000000", m, turns, {}, language, 45_000, signal) },
    { id: "flm", ready: true, run: (m, signal) => openAiCompatibleChat("https://flm.stonech.at/v1/chat/completions", "", m, turns, {}, language, 45_000, signal) },
  ];
}

const ENV_MODEL: Record<string, string> = {
  kilo: "KILO_MODEL", freeai: "FREEAI_MODEL", ovh: "OVH_MODEL",
  pollinations: "POLLINATIONS_MODEL", aihorde: "AIHORDE_MODEL", flm: "FLM_MODEL",
  gemini: "GEMINI_MODEL",
  groq: "GROQ_MODEL", openrouter: "OPENROUTER_MODEL",
  cloudflare: "CLOUDFLARE_MODEL", sambanova: "SAMBANOVA_MODEL", cohere: "COHERE_MODEL",
  nvidia: "NVIDIA_MODEL", zai: "ZAI_MODEL",
};

export async function aiChat(turns: ChatTurn[], language?: string, selection?: string): Promise<{ text: string; provider: string; model: string }> {
  const chosen = pick(selection, CHAT_MODELS);
  const providers = chatProviders(turns, language).filter((p) => p.ready);
  const byId = new Map(providers.map((p) => [p.id, p]));
  type Attempt = { provider: ChatProvider; model: string };
  const attempt = (id: string, model?: string): Attempt | null => {
    const provider = byId.get(id);
    return provider ? { provider, model: model || env(ENV_MODEL[id]) || CHAT_MODELS[id][0] } : null;
  };
  // Race the fast free routes together: first real reply wins and the rest
  // are aborted. The old one-by-one chain could pass Vercel's 60s limit
  // (a live /api/ai timeout was recorded 2026-12-23), so the whole chat
  // now finishes or fails clearly well inside it. Slow volunteer routes
  // (AI Horde/flm) run only when the user picks them in the picker.
  const groups: Attempt[][] = [];
  if (chosen) {
    const first = attempt(chosen.provider, chosen.model);
    if (first) groups.push([first]);
  }
  const race1 = [attempt("kilo", "kilo-auto/small"), attempt("freeai"), attempt("ovh", "gpt-oss-120b")].filter(Boolean) as Attempt[];
  const race2 = [attempt("kilo", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"), attempt("ovh", "Qwen3.5-9B"), attempt("ovh", "gemma-4-26b-a4b")].filter(Boolean) as Attempt[];
  const keyed = providers.filter((p) => !["kilo", "freeai", "ovh", "pollinations", "aihorde", "flm"].includes(p.id))
    .map((p) => attempt(p.id)).filter(Boolean) as Attempt[];
  groups.push(race1, race2, keyed);
  let lastError: Error | null = null;
  const deadline = Date.now() + 28_000;
  for (const group of groups) {
    const todo = group.filter((a) => !(chosen && a.provider.id === chosen.provider && a.model === chosen.model && group !== groups[0]));
    if (!todo.length || Date.now() > deadline) continue;
    const controllers = todo.map(() => new AbortController());
    try {
      const result = await Promise.any(todo.map(async (a, i) => {
        try {
          const text = await a.provider.run(a.model, controllers[i].signal);
          if (!text) throw new Error("Provider returned an empty reply.");
          return { text, provider: a.provider.id, model: a.model };
        } catch (e) {
          if (!controllers[i].signal.aborted) lastError = e instanceof Error ? e : new Error(`${a.provider.id} failed`);
          throw e;
        }
      }));
      controllers.forEach((c) => c.abort());
      return result;
    } catch { controllers.forEach((c) => c.abort()); }
  }
  const msg = (lastError as Error | null)?.message || "ROCK AI provider failed.";
  if (/quota|rate|429|402|limit/i.test(msg)) throw new AiError(429, "Free AI limit ഇപ്പോൾ കഴിഞ്ഞു. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Free AI limit reached for now, try again in a little while.");
  throw new AiError(502, friendlyAiError(msg, "chat"));
}

export async function aiImage(prompt: string, selection?: string): Promise<{ dataUrl: string; provider: string; model: string }> {
  const chosen = pick(selection, IMAGE_MODELS);
  let lastError: Error | null = null;
  const attempts: { id: string; ready: boolean; run: (model: string, signal: AbortSignal) => Promise<string> }[] = [
    {
      // Cloudflare Workers AI FLUX.1 schnell — 10,000 free Neurons/day
      // shared with chat; roughly 57–170 images/day depending on size/steps.
      id: "cloudflare", ready: cloudflareReady(),
      run: async (model, signal) => {
        const { res, data } = await fetchJson(`https://api.cloudflare.com/client/v4/accounts/${env("CLOUDFLARE_ACCOUNT_ID")}/ai/run/${model}`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env("CLOUDFLARE_API_TOKEN")}` },
          body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }),
        }, 30_000, signal);
        if (!res.ok || !data?.result?.image) throw new Error(data?.errors?.[0]?.message || `Cloudflare image error ${res.status} quota`);
        return `data:image/png;base64,${data.result.image}`;
      },
    },
    {
      // Real free fallback: Pollinations Classic image API (no key/signup,
      // Sana model, 640×640 (faster than 768, live-tested ~4s), ~1 image/45s per IP).
      id: "pollinations", ready: true,
      run: async (_model, signal) => {
        const seed = Math.floor(Math.random() * 1_000_000);
        const res = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 500))}?model=sana&width=640&height=640&seed=${seed}&nologo=true`, {
          headers: { accept: "image/*" }, signal,
        });
        const type = res.headers.get("content-type") || "";
        if (!res.ok || !type.startsWith("image/")) {
          const body = await res.text().catch(() => "");
          const retry = body.match(/Retry after (\d+)s/i)?.[1];
          throw new Error(retry ? `Pollinations ${res.status} quota retry-${retry}` : `Pollinations ${res.status} quota`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) throw new Error("Pollinations returned no image quota");
        return `data:${type};base64,${buf.toString("base64")}`;
      },
    },
  ];
  const ready = attempts.filter((a) => a.ready);
  // Free Pollinations/Cloudflare only; no paid image route.
  const freeOrder = ["pollinations", "cloudflare"];
  const ordered = chosen
    ? [...ready.filter((a) => a.id === chosen.provider), ...ready.filter((a) => freeOrder.includes(a.id) && a.id !== chosen.provider)]
    : freeOrder.map((id) => ready.find((a) => a.id === id)).filter((a): a is typeof ready[number] => Boolean(a));
  // Current provider first (Pollinations in Auto). The second free route
  // (Cloudflare Workers AI, only when its Vercel env vars are set) runs
  // ONLY if the first is slow, rate-limited or fails — never as a race,
  // so the free Cloudflare allowance is not spent on every image.
  // If Cloudflare env is absent it is simply skipped (ready=false above).
  const errors: Error[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const model = chosen && a.id === chosen.provider ? chosen.model : IMAGE_MODELS[a.id][0];
    // Primary gets a slow threshold; the fallback gets the remaining time.
    const timeoutMs = i === 0 && ordered.length > 1 ? 20_000 : 30_000;
    try {
      const dataUrl = await a.run(model, AbortSignal.timeout(timeoutMs));
      return { dataUrl, provider: a.id, model };
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(`${a.id} image failed`);
      errors.push(lastError);
      // fall through to the next free route, if any
    }
  }
  const retrySec = errors.map((e) => Number(e.message.match(/retry-(\d+)/)?.[1] || 0)).sort((x, y) => y - x)[0];
  if (retrySec) throw new AiError(429, `Free image service ഇപ്പോൾ busy ആണ് — ${retrySec} seconds കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Free image service is busy, please wait ${retrySec} seconds and try again.`);
  throw new AiError(429, "ചിത്രം ഉണ്ടാക്കാൻ പറ്റിയില്ല. Free image service ഇപ്പോൾ busy ആണ് — 1 minute കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Could not create the image. The free image service is busy, please wait a minute and try again.");
}
