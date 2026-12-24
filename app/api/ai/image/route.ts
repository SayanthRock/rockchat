import { NextResponse } from "next/server";
import { aiImage, AiError, rateLimit, requireUser } from "../../../../lib/ai-server";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const uid = await requireUser(req);
    rateLimit(uid, "image", 5);
    const raw = await req.json().catch(() => ({}));
    const body = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as { prompt?: unknown; model?: string };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 2000) : "";
    if (!prompt) return NextResponse.json({ error: "Describe the image first." }, { status: 400 });
    const result = await aiImage(prompt, typeof body.model === "string" ? body.model.slice(0, 120) : undefined);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "ROCK AI image failed. Try again." }, { status: 500 });
  }
}
