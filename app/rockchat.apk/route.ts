import { APK_BASE64 } from "@/lib/apk-base64";

// Serves the downloadable Android app at /rockchat.apk (see lib/apk-base64.ts).
export const runtime = "nodejs";

let cached: Buffer | null = null;
function apkBytes(): Buffer {
  if (!cached) cached = Buffer.from(APK_BASE64, "base64");
  return cached;
}

const headers = () => ({
  "content-type": "application/vnd.android.package-archive",
  "content-length": String(apkBytes().length),
  "content-disposition": 'attachment; filename="rockchat.apk"',
  "cache-control": "public, max-age=86400",
});

export function GET() {
  return new Response(new Uint8Array(apkBytes()), { headers: headers() });
}

export function HEAD() {
  return new Response(null, { headers: headers() });
}
