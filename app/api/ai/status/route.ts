import { NextResponse } from "next/server";
import { aiProviderStatus, AiError, requireUser } from "../../../../lib/ai-server";
import { geminiReady } from "../../../../lib/gemini";

export const runtime = "nodejs";

// Safe status for the UI: which AI modes are configured (booleans only, no keys).
export async function GET(req: Request) {
  try {
    await requireUser(req);
    const status = aiProviderStatus();
    const gemini = await geminiReady();
    return NextResponse.json({ ...status, providers: { ...status.providers, gemini } });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Could not check ROCK AI status." }, { status: 500 });
  }
}
