import type { NextConfig } from "next";
const swHeaders = [
  { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
  { key: "Service-Worker-Allowed", value: "/" },
  { key: "Content-Type", value: "application/javascript; charset=utf-8" },
];
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), display-capture=(self)" },
];
const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  experimental: {
    // Tree-shake the icon set and Firebase entry points harder so the
    // first chat screen ships less JavaScript.
    optimizePackageImports: ["lucide-react", "firebase/auth", "firebase/firestore", "firebase/storage"],
  },
  // Dev-only: the v0 preview panel proxies the dev server from a *.v0.build
  // hostname (e.g. <chat>-<hash>.v0.build). Ignored by production builds.
  allowedDevOrigins: ["**.v0.build"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/", headers: [{ key: "Cache-Control", value: "no-store, max-age=0, must-revalidate" }] },
      { source: "/admin-control", headers: [{ key: "Cache-Control", value: "no-store, max-age=0, must-revalidate" }] },
      { source: "/api/version", headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }] },
      { source: "/sw.js", headers: swHeaders },
      { source: "/firebase-messaging-sw.js", headers: swHeaders },
    ];
  }
};
export default nextConfig;
