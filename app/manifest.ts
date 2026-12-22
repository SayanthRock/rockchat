import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ROCK CHAT",
    short_name: "ROCK CHAT",
    description: "Chat, call, story and ROCK AI — free, for everyone.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0e14",
    theme_color: "#ff3d7e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
