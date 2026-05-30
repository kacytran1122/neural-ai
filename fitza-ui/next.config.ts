import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["10.72.5.188"],
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
