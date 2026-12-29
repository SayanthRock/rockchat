import { NextResponse } from "next/server";
import { aiChat, AiError, rateLimit, requireUser } from "../../../../lib/ai-server";
import { cleanAiText } from "../../../../lib/ai-text";
import { geminiGenerate, GeminiError } from "../../../../lib/gemini";

export const runtime = "nodejs";
export const maxDuration = 45;

type Action = "replies" | "rewrite" | "summarize";
type ChatMessage = { author: string; text: string };

const MAX_MESSAGES = 15;
const MAX_ITEM_CHARS = 500;

const SYSTEM =
  "You are ROCK AI Compose, a writing helper inside the ROCK CHAT messaging app. Reply in the same language and script as the conversation, including transliteration (for example Manglish or Hinglish) and mixed-language text. Write plain text only: no emojis, no emoticons, no markdown symbols, no heading symbols and no bullet symbols. Always answer with the requested JSON object.";

const ITEMS_SCHEMA = {
  type: "OBJECT",
  properties: { items: { type: "ARRAY", items: { type: "STRING" } } },
  required: ["items"],
};

function asText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function readMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-MAX_MESSAGES)
    .map((m): ChatMessage | null => {
      if (!m || typeof m !== "object" || Array.isArray(m)) return null;
      const rec = m as { author?: unknown; text?: unknown };
      const text = asText(rec.text, 800);
      if (!text) return null;
      return { author: asText(rec.author, 60) || "User", text };
    })
    .filter((m): m is ChatMessage => m !== null);
}

function transcript(messages: ChatMessage[]): string {
  return messages.map((m) => `${m.author}: ${m.text}`).join("\n");
}

function buildPrompt(action: Action, messages: ChatMessage[], draft: string, title: string): string {
  if (action === "replies") {
    return `Recent chat messages${title ? ` in "${title}"` : ""} (oldest first):\n${transcript(messages)}\n\nSuggest 3 short, natural replies that the user (shown as "Me") could send next. Each reply must be one complete message under 120 characters, in the conversation's language and tone. Do not repeat the user's own last message. Return JSON: {"items": ["reply 1", "reply 2", "reply 3"]}`;
  }
  if (action === "rewrite") {
    return `Rewrite the user's draft chat message so it is clear, natural and friendly. Keep the same meaning, language and script. Keep it about the same length and do not add new facts. Return JSON: {"items": ["rewritten message"]}\n\nDraft: ${draft}`;
  }
  return `Summarize this chat conversation in 2 to 4 short sentences: who wants what, what was decided, and anything still pending. Use the conversation's language. Return JSON: {"items": ["summary"]}\n\nConversation (oldest first):\n${transcript(messages)}`;
}

function cleanItems(text: string, max: number): string[] {
  const raw = (text || "").trim();
  if (!raw) return [];
  const tidy = (value: string) => cleanAiText(value.replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, "")).slice(0, MAX_ITEM_CHARS);
  try {
    const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as { items?: unknown };
    const list = Array.isArray(parsed?.items) ? parsed.items : typeof parsed?.items === "string" ? [parsed.items] : [];
    const items = list.map((x) => (typeof x === "string" ? tidy(x) : "")).filter(Boolean).slice(0, max);
    if (items.length) return items;
  } catch {
    // Not JSON — fall through to line parsing for plain-text replies.
  }
  const lines = raw
    .split(/\n+/)
    .map((line) => tidy(line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "")))
    .filter(Boolean);
  // Drop intros like "Here are 3 replies:" that a plain-text model may add.
  const picked = lines.filter((line) => !/[:：]$/.test(line) && !/^(here (are|is)|below are)\b/i.test(line));
  return (picked.length ? picked : lines).slice(0, max);
}

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "compose", 20);

    const raw = await req.json().catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const action = body.action;
    if (action !== "replies" && action !== "rewrite" && action !== "summarize") {
      return NextResponse.json({ error: "Unknown AI action." }, { status: 400 });
    }
    const messages = readMessages(body.messages);
    const draft = asText(body.draft, 2000);
    const title = asText(body.chatTitle, 80).replace(/[\r\n\t]+/g, " ");

    if (action === "rewrite" && !draft) {
      return NextResponse.json({ error: "Type a message first, then tap Rewrite." }, { status: 400 });
    }
    if (action !== "rewrite" && !messages.length) {
      return NextResponse.json({ error: "No messages in this chat yet." }, { status: 400 });
    }

    const max = action === "replies" ? 3 : 1;
    const prompt = buildPrompt(action, messages, draft, title);
    let items: string[] = [];
    let provider = "gemini";

    try {
      const result = await geminiGenerate({
        system: SYSTEM,
        turns: [{ role: "user", text: prompt }],
        temperature: action === "rewrite" ? 0.5 : 0.7,
        maxOutputTokens: 700,
        jsonSchema: ITEMS_SCHEMA,
        timeoutMs: 20_000,
      });
      items = cleanItems(result.text, max);
    } catch (e) {
      if (!(e instanceof GeminiError)) throw e;
      items = [];
    }

    // Gemini is the primary route. If the key is missing, out of quota or the
    // model is unavailable, use ROCK AI's free no-key chain so the helper
    // keeps working at no cost.
    if (!items.length) {
      const fallback = await aiChat([{ role: "user", text: `${SYSTEM}\n\n${prompt}` }]);
      items = cleanItems(fallback.text, max);
      provider = fallback.provider;
    }
    if (!items.length) {
      return NextResponse.json({ error: "AI returned no suggestion. Try again." }, { status: 502 });
    }
    return NextResponse.json({ action, items, provider });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "AI Compose failed. Try again." }, { status: 500 });
  }
}
