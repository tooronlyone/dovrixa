import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dovrixa — Team & AI Workspace by D-HAG",
    short_name: "Dovrixa",
    description:
      "A secure collaborative workspace connecting your organization, team members, and role-based AI leaders with MCP.",
    id: "/",
    start_url: "/login",
    display: "standalone",
    background_color: "#0b0f17",
    theme_color: "#4f46e5",
    icons: [
      { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
