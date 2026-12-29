// Server-only Google Gemini helper. GEMINI_API_KEY stays in server env
// (Vercel); it is never sent to the browser or included in responses.
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];

export class GeminiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function geminiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function geminiConfigured(): boolean {
  return Boolean(geminiKey());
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
  const key = geminiKey();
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
