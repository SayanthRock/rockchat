import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ROCK CHAT — Connect Beyond Limits",
  description: "A premium communication experience by ROCK CHAT."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}