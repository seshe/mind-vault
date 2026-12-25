import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  experimental: {
    // Request bodies pass through src/proxy.ts, which cuts them at 10 MB by
    // default. Backup imports can be larger.
    proxyClientMaxBodySize: "100mb",
  },
  serverExternalPackages: [
    "@prisma/adapter-better-sqlite3",
    "better-sqlite3",
  ],
};

export default nextConfig;
