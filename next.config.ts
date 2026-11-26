import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { NEXT_PUBLIC_CHAT_BUILD: process.env.NEXT_PUBLIC_CHAT_BUILD || new Date().toISOString() },
};

export default nextConfig;
