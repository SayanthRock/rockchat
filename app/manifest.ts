import type { MetadataRoute } from "next";
import { APP_BACKGROUND_COLOR, APP_DESCRIPTION, APP_NAME, APP_THEME_COLOR } from "../lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: APP_DESCRIPTION,
    lang: "en",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone", "minimal-ui"],
    orientation: "any",
    background_color: APP_BACKGROUND_COLOR,
    theme_color: APP_THEME_COLOR,
    categories: ["social", "communication"],
    prefer_related_applications: false,
    related_applications: [
      { platform: "play", id: "com.sayanthrock.rockchat" },
    ],
    scope_extensions: [
      { type: "origin", origin: "https://rockchat-app.vercel.app" },
      { type: "origin", origin: "https://rockchat-sigma.vercel.app" },
      { type: "origin", origin: "https://rockchatapp.vercel.app" },
    ],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    screenshots: [
      { src: "/screenshots/chat", sizes: "720x1280", type: "image/png", form_factor: "narrow", label: "ROCK CHAT chats" },
      { src: "/screenshots/ai", sizes: "720x1280", type: "image/png", form_factor: "narrow", label: "ROCK AI" },
      { src: "/screenshots/wide", sizes: "1280x720", type: "image/png", form_factor: "wide", label: "ROCK CHAT on desktop" },
    ],
    shortcuts: [
      { name: "Chats", short_name: "Chats", description: "Open your chats", url: "/?panel=chats", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "ROCK AI", short_name: "AI", description: "Ask ROCK AI", url: "/?panel=ai", icons: [{ src: "/rock-ai.svg", sizes: "512x512", type: "image/svg+xml" }] },
      { name: "Calls", short_name: "Calls", description: "Voice and video calls", url: "/?panel=calls", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Contacts", short_name: "Contacts", description: "People, groups and channels", url: "/?panel=contacts", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Feed", short_name: "Feed", description: "Posts and reels", url: "/?panel=feed", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Settings", short_name: "Settings", description: "Profile, theme and privacy", url: "/?panel=settings", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
    ],
    share_target: {
      action: "/share",
      method: "GET",
      params: { title: "title", text: "text", url: "url" },
    },
  } as MetadataRoute.Manifest;
}
