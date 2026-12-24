import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import UpdateBanner from "../components/UpdateBanner";
import { APP_VERSION } from "../lib/version";

export const metadata: Metadata = {
  title: "ROCK CHAT — Connect Beyond Limits",
  description: "Chat, call, story and ROCK AI — free, for everyone.",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ROCK CHAT", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  other: { "rockchat-version": APP_VERSION }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#eef2f9" }, { media: "(prefers-color-scheme: dark)", color: "#0b0e14" }]
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<UpdateBanner /><Analytics /><SpeedInsights /></body></html>;
}
