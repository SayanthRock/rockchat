import { createSign } from "crypto";
import { NextResponse } from "next/server";
import { AiError, requireUser } from "../../../../lib/ai-server";

export const runtime = "nodejs";

// Google Analytics realtime sync for Admin only. Free GA Data API.
// Setup (owner, one time, no card): create a Google Cloud service account,
// enable Google Analytics Data API, add its email as Viewer on GA property
// 571892028, then set in Vercel env ONLY (never chat/code):
// GA_PROPERTY_ID, GA_SERVICE_ACCOUNT_EMAIL, GA_SERVICE_ACCOUNT_PRIVATE_KEY.
// Without those env values this returns an honest setup message, no fake data.
const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

async function requireAdmin(req: Request) {
  const uid = await requireUser(req);
  const token = (req.headers.get("authorization") || "").slice(7);
  // Admin is admins/{uid} doc OR admin:true custom claim (firestore.rules
  // isAdmin() and the admin page both accept either). This route only
  // checked the doc, so a claim-only admin got 403 here. requireUser has
  // just verified this exact token with Google (accounts:lookup), so
  // reading its claim payload is safe; uid and expiry must still match.
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString()) as { user_id?: string; sub?: string; admin?: unknown; exp?: number };
    if (payload.admin === true && (payload.user_id === uid || payload.sub === uid)
        && typeof payload.exp === "number" && payload.exp > Date.now() / 1000) return;
  } catch { /* fall through to the admins doc check */ }
  const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!project) throw new AiError(503, "Firebase project setup missing on server.");
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8_000),
  });
  if (!r.ok) throw new AiError(403, "Admin only.");
}

// The admin page refreshes every 30s; minting a fresh Google OAuth token
// on every refresh burns quota for nothing. Cache until near expiry.
let cachedGaToken: { email: string; token: string; exp: number } | null = null;

async function gaToken(email: string, key: string) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedGaToken && cachedGaToken.email === email && cachedGaToken.exp - 60 > now) return cachedGaToken.token;
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: email, scope: "https://www.googleapis.com/auth/analytics.readonly",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }))}`;
  const signer = createSign("RSA-SHA256"); signer.update(unsigned);
  const jwt = `${unsigned}.${b64url(signer.sign(key.replace(/\\n/g, "\n")))}`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = await r.json().catch(() => ({})) as { access_token?: string };
  if (!r.ok || !j.access_token) throw new AiError(502, "Google Analytics login failed. Check Vercel env key and property Viewer access.");
  cachedGaToken = { email, token: j.access_token, exp: now + 3500 };
  return j.access_token;
}

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const property = (process.env.GA_PROPERTY_ID || "").trim();
    const email = (process.env.GA_SERVICE_ACCOUNT_EMAIL || "").trim();
    const key = (process.env.GA_SERVICE_ACCOUNT_PRIVATE_KEY || "").trim();
    if (!property || !email || !key) {
      return NextResponse.json({ setupNeeded: true, error: "GA sync setup ബാക്കിയാണ്: service account email-ന് GA property Viewer access കൊടുത്ത് GA_PROPERTY_ID, GA_SERVICE_ACCOUNT_EMAIL, GA_SERVICE_ACCOUNT_PRIVATE_KEY എന്നിവ Vercel env-ൽ മാത്രം ഇടൂ. Key chat-ൽ അയക്കരുത്." }, { status: 503 });
    }
    const token = await gaToken(email, key);
    const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(property)}:runRealtimeReport`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
        metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "eventCount" }],
      }), signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
    const j = await r.json().catch(() => ({})) as { rows?: { metricValues?: { value?: string }[] }[]; error?: { message?: string } };
    if (!r.ok) throw new AiError(502, `Google Analytics data കിട്ടിയില്ല: ${j.error?.message || r.status}`);
    const v = j.rows?.[0]?.metricValues?.map(m => Number(m.value || 0)) || [0, 0, 0];
    return NextResponse.json({ activeUsers30m: v[0] || 0, views30m: v[1] || 0, events30m: v[2] || 0, updatedAt: new Date().toISOString() });
  } catch (e) {
    if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Google Analytics sync failed." }, { status: 500 });
  }
}
