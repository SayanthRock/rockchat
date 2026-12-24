import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import UpdateBanner from "../components/UpdateBanner";
import InstallBanner from "../components/InstallBanner";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister";
import { APP_VERSION } from "../lib/version";
import { APP_DESCRIPTION, APP_NAME, APP_TITLE } from "../lib/brand";

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  icons: {
    icon: [
      { url: "/icons/192", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/192", sizes: "192x192", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "black-translucent" },
  openGraph: {
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    siteName: APP_NAME,
    type: "website",
    images: [{ url: "/icons/512", width: 512, height: 512, alt: APP_NAME }],
  },
  twitter: {
    card: "summary",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    images: ["/icons/512"],
  },
  formatDetection: { telephone: false },
  other: { "rockchat-version": APP_VERSION, "mobile-web-app-capable": "yes" }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#eef2f9" }, { media: "(prefers-color-scheme: dark)", color: "#0b0e14" }]
};

// Register before React hydration so install/offline (and PWABuilder
// detection) do not wait for the full app bundle. An existing push
// registration (firebase-messaging-sw.js?config) is kept untouched.
const SW_EARLY = "if('serviceWorker' in navigator){navigator.serviceWorker.getRegistration('/').then(function(r){var s=r&&((r.active&&r.active.scriptURL)||(r.installing&&r.installing.scriptURL)||(r.waiting&&r.waiting.scriptURL)||'');if(!r||(s.indexOf('/sw.js')<0&&s.indexOf('firebase-messaging-sw')<0)){return navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});}}).catch(function(){});}";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><script dangerouslySetInnerHTML={{ __html: SW_EARLY }} />{children}<ServiceWorkerRegister /><InstallBanner /><UpdateBanner /><Analytics /><SpeedInsights /></body></html>;
}
