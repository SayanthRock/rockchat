import { NextResponse } from "next/server";
import { aiChat, AiError, rateLimit, requireUser, type ChatTurn } from "../../../lib/ai-server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "chat", 20);
    const body = (await req.json().catch(() => ({}))) as { messages?: ChatTurn[]; prompt?: string; language?: string; model?: string };
    const turns: ChatTurn[] = Array.isArray(body.messages)
      ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
          .slice(-20).map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }))
      : body.prompt ? [{ role: "user", text: String(body.prompt).slice(0, 4000) }] : [];
    if (!turns.length || turns[turns.length - 1].role !== "user") {
      return NextResponse.json({ error: "Write a message for ROCK AI first." }, { status: 400 });
    }
    const result = await aiChat(turns, typeof body.language === "string" ? body.language.slice(0, 60) : undefined, typeof body.model === "string" ? body.model.slice(0, 120) : undefined);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "ROCK AI failed. Try again." }, { status: 500 });
  }
}
