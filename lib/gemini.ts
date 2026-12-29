// Server-only Google Gemini helper. GEMINI_API_KEY stays in server env
// (Vercel); it is never sent to the browser or included in responses.
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];

export class GeminiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Deployed env values are pasted by hand, so drop wrapping quotes, a
// "Bearer " prefix, BOMs and stray whitespace/newlines. A value with inner
// spaces or markup is not an API key and would only make requests fail, so
// treat it as not configured (free fallbacks keep working).
function cleanKey(raw: string | undefined): string {
  let value = (raw || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/^Bearer\s+/i, "").trim();
  if (value.length < 8 || /\s/.test(value) || !/^[A-Za-z0-9._-]+$/.test(value)) return "";
  if (/^(?:your[-_ ]*)?(?:api[-_ ]*)?key$|^(?:placeholder|changeme|replace[-_]?me|todo)$|^x+$/i.test(value)) return "";
  return value;
}

export function geminiApiKey(): string {
  return (
    cleanKey(process.env.GEMINI_API_KEY) ||
    cleanKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY) ||
    cleanKey(process.env.GOOGLE_AI_API_KEY)
  );
}

export function geminiConfigured(): boolean {
  return Boolean(geminiApiKey());
}

const KEY_CHECK_TTL_MS = 5 * 60_000;
let keyCheck: { key: string; ok: boolean; at: number } | null = null;

// Only a key Google actually accepts should make Gemini show up as ready in
// the deployed app. Rejected/revoked keys (and keys with the Generative
// Language API disabled) return false; quota, 5xx and network trouble keep
// the key usable so a busy provider never hides it.
async function verifyKey(key: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_ROOT}?pageSize=1`, {
      headers: { "x-goog-api-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) return true;
    if (res.status === 400 || res.status === 401 || res.status === 403) return false;
    return true;
  } catch {
    return true;
  }
}

export async function geminiReady(): Promise<boolean> {
  const key = geminiApiKey();
  if (!key) return false;
  const now = Date.now();
  if (keyCheck && keyCheck.key === key && now - keyCheck.at < KEY_CHECK_TTL_MS) return keyCheck.ok;
  const ok = await verifyKey(key);
  keyCheck = { key, ok, at: now };
  return ok;
}

// GEMINI_MODEL overrides the first choice; the rest are fallbacks for when a
// model name is retired on Google's side.
export function geminiModels(): string[] {
  const override = (process.env.GEMINI_MODEL || "").trim();
  return Array.from(new Set([override, ...DEFAULT_MODELS].filter(Boolean)));
}

export type GeminiTurn = { role: "user" | "model"; text: string };

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
};

export async function geminiGenerate(opts: {
  system?: string;
  turns: GeminiTurn[];
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string }> {
  const key = geminiApiKey();
  if (!key) throw new GeminiError(503, "GEMINI_API_KEY is not configured.");
  const candidates = Array.from(new Set([opts.model, ...geminiModels()].filter((m): m is string => Boolean(m && m.trim()))));
  let lastError: GeminiError | null = null;

  for (const model of candidates) {
    try {
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
      const res = await fetch(`${API_ROOT}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
          contents: opts.turns.map((t) => ({ role: t.role === "model" ? "model" : "user", parts: [{ text: t.text }] })),
          generationConfig: {
            temperature: opts.temperature ?? 0.7,
            maxOutputTokens: opts.maxOutputTokens ?? 600,
            ...(opts.jsonSchema ? { responseMimeType: "application/json", responseSchema: opts.jsonSchema } : {}),
          },
        }),
        signal: opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout,
      });
      const data = (await res.json().catch(() => ({}))) as GeminiResponse;
      if (!res.ok) {
        const msg = data?.error?.message || `Gemini error ${res.status}`;
        // A retired/unknown model name is the only failure worth retrying on
        // another model; auth, quota and permission errors are the same for all.
        if (res.status === 404 || /is not found|not supported|invalid model|not available/i.test(msg)) {
          lastError = new GeminiError(res.status, msg);
          continue;
        }
        throw new GeminiError(res.status, msg);
      }
      const text = (data.candidates?.[0]?.content?.parts || [])
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("")
        .trim();
      if (!text) {
        const blocked = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason;
        throw new GeminiError(502, blocked ? `Gemini returned no text (${blocked}).` : "Gemini returned an empty reply.");
      }
      return { text, model };
    } catch (e) {
      if (e instanceof GeminiError) {
        lastError = e;
        if (e.status === 404) continue;
        throw e;
      }
      const timedOut = e instanceof Error && /abort|timeout/i.test(e.message);
      lastError = new GeminiError(504, timedOut ? "Gemini timed out." : "Gemini request failed.");
      throw lastError;
    }
  }
  throw lastError || new GeminiError(502, "Gemini failed.");
}
