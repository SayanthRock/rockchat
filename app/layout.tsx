import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./ios-theme.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import UpdateBanner from "../components/UpdateBanner";
import InstallBanner from "../components/InstallBanner";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister";
import GoogleAnalytics from "../components/GoogleAnalytics";
import RockDialogHost from "../components/RockDialog";
import { APP_VERSION } from "../lib/version";
import { APP_DESCRIPTION, APP_NAME, APP_TITLE } from "../lib/brand";
import { THEME_INIT_SCRIPT } from "../lib/themes";

const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const metadata: Metadata = {
  metadataBase: productionHost ? new URL(`https://${productionHost}`) : undefined,
  applicationName: APP_NAME,
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  icons: {
    icon: [
      { url: "/icons/192", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/180", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: APP_NAME,
    statusBarStyle: "black-translucent",
    startupImage: [
      { url: "/screenshots/startup", media: "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3)" },
      { url: "/screenshots/startup", media: "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3)" },
      { url: "/screenshots/startup", media: "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3)" },
      { url: "/screenshots/startup", media: "(device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3)" },
    ],
  },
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
  formatDetection: { telephone: false, email: false, address: false },
  other: { "rockchat-version": APP_VERSION, "mobile-web-app-capable": "yes" }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f2f2f7" }, { media: "(prefers-color-scheme: dark)", color: "#070b14" }]
};

// Register before React hydration so install/offline (and PWABuilder
// detection) do not wait for the full app bundle. An existing push
// registration (firebase-messaging-sw.js?config) is kept untouched.
const SW_EARLY = "if('serviceWorker' in navigator){navigator.serviceWorker.getRegistration('/').then(function(r){var s=r&&((r.active&&r.active.scriptURL)||(r.installing&&r.installing.scriptURL)||(r.waiting&&r.waiting.scriptURL)||'');if(!r||(s&&s.indexOf('/sw.js')<0&&s.indexOf('firebase-messaging-sw')<0)){return navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});}}).catch(function(){});}";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: SW_EARLY }} />
        {children}
        <RockDialogHost />
        <ServiceWorkerRegister />
        <InstallBanner />
        <UpdateBanner />
        <Analytics />
        <SpeedInsights />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
