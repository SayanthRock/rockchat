import { NextResponse } from "next/server";
import { APP_VERSION } from "../../../lib/version";
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json(
    { version: APP_VERSION, build: process.env.VERCEL_GIT_COMMIT_SHA || "dev", time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
