import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  env: { NEXT_PUBLIC_CHAT_BUILD: process.env.NEXT_PUBLIC_CHAT_BUILD || new Date().toISOString() },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
        { key: "X-XSS-Protection", value: "1; mode=block" },
      ],
    },
  ],
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
