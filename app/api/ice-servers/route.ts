import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Free TURN relay for ROCK CHAT calls — server-only credentials.
//
// Order: Cloudflare/Google STUN (direct) -> ExpressTURN free 1 TB/month
// (primary) -> Metered Open Relay free 20 GB/month (fallback, port 443).
// Credentials live ONLY in Vercel server env (names in .env.example /
// docs/TURN.md), never in code, chat, or NEXT_PUBLIC_* variables.
// No card is ever added: if a provider asks for a card at signup, skip it —
// quota ending must stop the relay, never create a bill.
//
// Hard caps enforced here before credentials are handed out:
//   ExpressTURN 800 GB/month, Metered 15 GB/month, 2 GB/user/day
//   (override with TURN_*_CAP_GB env), plus the owner kill switch
//   appConfig/public.turnEnabled in Admin Control.
// Usage counters are written by clients from getStats() relay bytes into
// Firestore (turnUsage/{month}, turnUserUsage/{day}_{uid}); this route
// reads them with the caller's own Firebase token. If usage cannot be
// read (rules not published yet) relay stays OFF and calls use STUN
// direct only — fail closed for money, never fail the call screen.

const STUN = {
  urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302"],
};
const GB = 1024 * 1024 * 1024;
const LIMIT_MESSAGE =
  "ഈ മാസത്തെ free relay limit കഴിഞ്ഞു — direct call മാത്രം try ചെയ്യും, ചില network-ൽ connect ആകാതിരിക്കാം. / Free relay limit reached — trying a direct call only.";
const OFF_MESSAGE =
  "Call relay owner OFF ചെയ്തിരിക്കുന്നു — direct call മാത്രം try ചെയ്യും. / Call relay is OFF — trying a direct call only.";
const RULES_MESSAGE =
  "Call relay setup പൂർത്തിയായിട്ടില്ല (Firestore rules publish വേണം) — direct call മാത്രം try ചെയ്യും. / Relay setup incomplete — trying a direct call only.";

function capGb(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function turnServer(urlsEnv: string, userEnv: string, credEnv: string) {
  const urls = (process.env[urlsEnv] || "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => /^turns?:[^?\s]+/.test(u))
    .slice(0, 8);
  const username = process.env[userEnv] || "";
  const credential = process.env[credEnv] || "";
  if (!urls.length || !username || !credential) return null;
  return { urls, username, credential };
}

const buckets = new Map<string, number[]>();
function rateLimited(uid: string): boolean {
  const now = Date.now();
  const hits = (buckets.get(uid) || []).filter((t) => now - t < 60_000);
  if (hits.length >= 30) return true;
  hits.push(now);
  buckets.set(uid, hits);
  return false;
}

async function requireUid(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization") || "";
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!idToken || !apiKey) return null;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
      method: "POST",
      signal: AbortSignal.timeout(8_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: { localId?: string }[] };
    return data.users?.[0]?.localId || null;
  } catch {
    return null;
  }
}

type Fields = Record<string, { booleanValue?: boolean; integerValue?: string; doubleValue?: number; stringValue?: string }>;

// Read one Firestore doc with the caller's token. Returns null fields for a
// missing doc, and throws on a real read failure (rules not published).
async function readDoc(path: string, idToken: string): Promise<Fields> {
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!project) throw new Error("no project");
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${path}`,
    { headers: { Authorization: `Bearer ${idToken}` }, signal: AbortSignal.timeout(8_000), cache: "no-store" },
  );
  if (res.status === 404) return {};
  if (!res.ok) throw new Error(`firestore ${res.status}`);
  const data = (await res.json()) as { fields?: Fields };
  return data.fields || {};
}

function num(fields: Fields, key: string): number {
  const f = fields[key];
  if (!f) return 0;
  if (f.integerValue !== undefined) return Number(f.integerValue) || 0;
  if (f.doubleValue !== undefined) return f.doubleValue || 0;
  return 0;
}

export async function GET(req: Request) {
  const uid = await requireUid(req);
  if (!uid) return NextResponse.json({ error: "Sign in to use ROCK CHAT calls." }, { status: 401 });
  if (rateLimited(uid)) return NextResponse.json({ error: "Too many call setup requests. Wait a minute." }, { status: 429 });

  const express = turnServer("EXPRESSTURN_URLS", "EXPRESSTURN_USERNAME", "EXPRESSTURN_CREDENTIAL");
  const metered = turnServer("METERED_TURN_URLS", "METERED_TURN_USERNAME", "METERED_TURN_CREDENTIAL");
  const relayConfigured = !!(express || metered);
  const caps = {
    expressGb: capGb("TURN_EXPRESS_CAP_GB", 800),
    meteredGb: capGb("TURN_METERED_CAP_GB", 15),
    userDayGb: capGb("TURN_USER_DAY_CAP_GB", 2),
  };
  const base = {
    relayConfigured,
    providers: { expressTurn: !!express, metered: !!metered },
    caps,
  };
  const stunOnly = (message: string, turnEnabled = false) =>
    NextResponse.json(
      { ...base, turnEnabled, iceServers: [STUN], message },
      { headers: { "Cache-Control": "no-store" } },
    );

  if (!relayConfigured) return stunOnly("", false);

  const idToken = (req.headers.get("authorization") || "").slice(7);
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const day = `${month}-${String(now.getUTCDate()).padStart(2, "0")}`;
  let config: Fields, usage: Fields, userUsage: Fields;
  try {
    [config, usage, userUsage] = await Promise.all([
      readDoc("appConfig/public", idToken),
      readDoc(`turnUsage/${month}`, idToken),
      readDoc(`turnUserUsage/${day}_${uid}`, idToken),
    ]);
  } catch {
    return stunOnly(RULES_MESSAGE, false);
  }

  if (config.turnEnabled?.booleanValue === false) return stunOnly(OFF_MESSAGE, false);

  const expressBytes = num(usage, "expressBytes");
  const meteredBytes = num(usage, "meteredBytes");
  const userBytes = num(userUsage, "totalBytes");
  const usageGb = {
    express: Math.round((expressBytes / GB) * 1000) / 1000,
    metered: Math.round((meteredBytes / GB) * 1000) / 1000,
    userToday: Math.round((userBytes / GB) * 1000) / 1000,
  };
  if (userBytes >= caps.userDayGb * GB) return stunOnly(LIMIT_MESSAGE, false);

  const servers: unknown[] = [STUN];
  if (express && expressBytes < caps.expressGb * GB) servers.push(express);
  if (metered && meteredBytes < caps.meteredGb * GB) servers.push(metered);
  if (servers.length === 1) return stunOnly(LIMIT_MESSAGE, false);

  return NextResponse.json(
    { ...base, turnEnabled: true, iceServers: servers, usageGb },
    { headers: { "Cache-Control": "no-store" } },
  );
}
