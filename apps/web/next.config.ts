import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@bellvault/sdk"],
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
