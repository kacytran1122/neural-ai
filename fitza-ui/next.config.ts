import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost", "127.0.0.1", "10.72.5.188"],
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
